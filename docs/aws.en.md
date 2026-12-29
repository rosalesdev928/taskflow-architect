# AWS

[Español](aws.md) · [Index](../README.en.md#documents)

The infrastructure is defined with Terraform in [`infra/aws`](../infra/aws). **It is not deployed**: the code is validated and tested with simulated providers, without an AWS account.

```mermaid
flowchart TB
  user([User])
  subgraph edge["Edge"]
    cf["CloudFront<br/>TLS"]
    s3[("S3<br/>web app")]
  end
  subgraph vpc["VPC · 2 zones"]
    subgraph services["Private subnets"]
      alb["Internal ALB"]
      subgraph ecs["ECS Fargate"]
        api["API"]
        relay["Relay"]
        worker["Worker"]
        jobs["One-off tasks<br/>setup and migrate"]
      end
    end
    subgraph data["Data subnets, without internet"]
      rds[("RDS<br/>PostgreSQL")]
      redis[("ElastiCache<br/>Valkey")]
      mq[["Amazon MQ<br/>RabbitMQ"]]
    end
  end
  subgraph support["Supporting services"]
    sm["Secrets Manager"]
    cw["CloudWatch<br/>logs and alarms"]
    ecr["ECR"]
  end
  user -->|HTTPS| cf
  cf -->|"files"| s3
  cf -->|"/api"| alb --> api
  api -->|TLS| rds
  api -->|TLS| redis
  relay -->|"outbox · TLS"| rds
  relay -->|TLS| mq
  mq -->|TLS| worker
  worker -->|TLS| rds
  jobs -->|TLS| rds
  sm -.-> ecs
  ecr -.-> ecs
  ecs -.-> cw
```

## Decisions

| Decision                      | Reason                                                                                                                                 |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| CloudFront is the only way in | The balancer, the services and the data have no public address.                                                                        |
| ECS Fargate                   | Runs the same images as Docker Compose, with no servers to maintain.                                                                   |
| One role per service          | Each one reads only its own secrets. Containers get no role, because the code does not call AWS.                                       |
| Amazon MQ for RabbitMQ        | The same protocol as in local development. SQS would cost less, but the adapters of the relay and the worker would have to change.     |
| Ephemeral secrets             | Terraform creates them without keeping them in its state. The exception is the RabbitMQ password, because Amazon MQ does not allow it. |
| `high_availability`           | One variable turns on the replicas in another zone for RDS, RabbitMQ, Valkey, NAT and the services. It is off to save money.           |

The security group of each component only accepts the connections of the diagram; they are listed in `network.tf`.

## Deployment

It needs a private bucket for the Terraform state.

```bash
cd infra/aws
terraform init -backend-config="bucket=<state-bucket>" -backend-config="region=us-east-1"
export TF_VAR_image_tag=$(git rev-parse --short HEAD)

# 1. Repositories and images
terraform apply -target=aws_ecr_repository.main
aws ecr get-login-password | docker login --username AWS --password-stdin <account>.dkr.ecr.us-east-1.amazonaws.com
for service in api worker; do
  docker buildx build --platform linux/arm64 --push ../.. -f ../../apps/$service/Dockerfile \
    -t "$(terraform output -json repositories | jq -r .$service):$TF_VAR_image_tag"
done

# 2. Infrastructure
terraform apply

# 3. Only the first time: database roles, tables and restart
eval "$(terraform output -json run_task | jq -r .setup)"
eval "$(terraform output -json run_task | jq -r .migrate)"
for service in api relay worker; do
  aws ecs update-service --cluster taskflow-production --service $service --force-new-deployment
done

# 4. Web app
(cd ../.. && npm ci && npm run build -w @taskflow/web)
bucket="s3://$(terraform output -raw web_bucket)"
aws s3 sync ../../apps/web/dist/assets "$bucket/assets" --cache-control "public,max-age=31536000,immutable"
aws s3 sync ../../apps/web/dist "$bucket" --exclude "assets/*" --cache-control no-cache --delete
aws cloudfront create-invalidation --distribution-id "$(terraform output -raw distribution_id)" --paths /index.html
```

Wait for each task of step 3 to finish before going on. For later versions, migrations go before the new code: publish the image, run `terraform apply -target='aws_ecs_task_definition.main["migrate"]'`, run `migrate`, and finish with `terraform apply`. Every migration must also work with the previous version.

## Alarms

Failed messages, a relay that cannot publish, API errors and slowness, API down, and database CPU. They are sent by email when `alarm_email` is set.

## Known limits

- Turning on `high_availability` in a system that already exists replaces RabbitMQ, and AWS deletes the messages that are waiting. Terraform refuses to do it (`prevent_destroy`): first stop the relay and let the worker empty the queue.
- Between CloudFront and the balancer, traffic uses HTTP inside the private network. Encrypting it needs an own domain.
- There is no WAF; the API limits requests by itself.
- The other accepted findings, with their reasons, are in [`.trivyignore.yaml`](../infra/aws/.trivyignore.yaml).
