# AWS

[English](aws.en.md) · [Índice](../README.md#documentos)

La infraestructura está definida con Terraform en [`infra/aws`](../infra/aws). **No está desplegada**: el código se valida y se prueba con proveedores simulados, sin una cuenta de AWS.

```mermaid
flowchart TB
  user([Usuario])
  subgraph edge["Borde"]
    cf["CloudFront<br/>TLS"]
    s3[("S3<br/>aplicación web")]
  end
  subgraph vpc["VPC · 2 zonas"]
    subgraph services["Subredes privadas"]
      alb["ALB interno"]
      subgraph ecs["ECS Fargate"]
        api["API"]
        relay["Relay"]
        worker["Worker"]
        jobs["Tareas únicas<br/>setup y migrate"]
      end
    end
    subgraph data["Subredes de datos, sin salida a internet"]
      rds[("RDS<br/>PostgreSQL")]
      redis[("ElastiCache<br/>Valkey")]
      mq[["Amazon MQ<br/>RabbitMQ"]]
    end
  end
  subgraph support["Servicios de apoyo"]
    sm["Secrets Manager"]
    cw["CloudWatch<br/>logs y alarmas"]
    ecr["ECR"]
  end
  user -->|HTTPS| cf
  cf -->|"archivos"| s3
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

## Decisiones

| Decisión                       | Motivo                                                                                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CloudFront es la única entrada | El balanceador, los servicios y los datos no tienen dirección pública.                                                                                                |
| ECS Fargate                    | Ejecuta las mismas imágenes que Docker Compose, sin servidores que mantener.                                                                                          |
| Un rol por servicio            | Cada uno solo lee sus propios secretos. Los contenedores no reciben ningún rol, porque el código no llama a AWS.                                                      |
| Amazon MQ para RabbitMQ        | Es el mismo protocolo que en local. SQS costaría menos, pero obligaría a cambiar los adaptadores del relay y del worker.                                              |
| Secretos efímeros              | Terraform los crea sin guardarlos en su estado. La excepción es la contraseña de RabbitMQ, porque Amazon MQ no lo permite.                                            |
| `high_availability`            | Una sola variable activa las réplicas en otra zona de RDS, RabbitMQ, Valkey, NAT y servicios. Está apagada para ahorrar. Conviene elegirla al crear: ver los límites. |

El grupo de seguridad de cada componente solo acepta las conexiones del diagrama; están listadas en `network.tf`.

## Despliegue

Hace falta un bucket privado para el estado de Terraform.

```bash
cd infra/aws
terraform init -backend-config="bucket=<state-bucket>" -backend-config="region=us-east-1"
export TF_VAR_image_tag=$(git rev-parse --short HEAD)

# 1. Repositorios e imágenes
terraform apply -target=aws_ecr_repository.main
aws ecr get-login-password | docker login --username AWS --password-stdin <account>.dkr.ecr.us-east-1.amazonaws.com
for service in api worker; do
  docker buildx build --platform linux/arm64 --push ../.. -f ../../apps/$service/Dockerfile \
    -t "$(terraform output -json repositories | jq -r .$service):$TF_VAR_image_tag"
done

# 2. Infraestructura
terraform apply

# 3. Solo la primera vez: roles de la base de datos, tablas y reinicio
eval "$(terraform output -json run_task | jq -r .setup)"
eval "$(terraform output -json run_task | jq -r .migrate)"
for service in api relay worker; do
  aws ecs update-service --cluster taskflow-production --service $service --force-new-deployment
done

# 4. Aplicación web
(cd ../.. && npm ci && npm run build -w @taskflow/web)
bucket="s3://$(terraform output -raw web_bucket)"
aws s3 sync ../../apps/web/dist/assets "$bucket/assets" --cache-control "public,max-age=31536000,immutable"
aws s3 sync ../../apps/web/dist "$bucket" --exclude "assets/*" --cache-control no-cache --delete
aws cloudfront create-invalidation --distribution-id "$(terraform output -raw distribution_id)" --paths /index.html
```

Espera a que termine cada tarea del paso 3 antes de seguir. En las siguientes versiones, las migraciones van antes que el código nuevo: publica la imagen, ejecuta `terraform apply -target='aws_ecs_task_definition.main["migrate"]'`, corre `migrate` y termina con `terraform apply`. Cada migración debe funcionar también con la versión anterior.

## Alarmas

Mensajes fallidos, relay sin poder publicar, errores y lentitud de la API, API caída y CPU de la base de datos. Avisan por correo si se define `alarm_email`.

## Límites conocidos

- Activar `high_availability` en un sistema ya creado reemplaza RabbitMQ, y AWS borra los mensajes en espera. Terraform se niega a hacerlo (`prevent_destroy`): primero hay que detener el relay y dejar que el worker vacíe la cola.
- Entre CloudFront y el balanceador el tráfico va por HTTP dentro de la red privada. Cifrarlo requiere un dominio propio.
- No hay WAF; la API limita las solicitudes por sí misma.
- El resto de avisos aceptados, con su motivo, está en [`.trivyignore.yaml`](../infra/aws/.trivyignore.yaml).
