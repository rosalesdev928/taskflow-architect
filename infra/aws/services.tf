resource "aws_ecr_repository" "main" {
  for_each             = toset(["api", "worker"])
  name                 = "${local.name}/${each.key}"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_lifecycle_policy" "main" {
  for_each   = aws_ecr_repository.main
  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last 20 images"
      selection    = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 20 }
      action       = { type = "expire" }
    }]
  })
}

locals {
  origin = "https://${var.domain == null ? aws_cloudfront_distribution.main.domain_name : var.domain.name}"
  # amqps://host:5671
  rabbitmq_host = split(":", trimprefix(aws_mq_broker.main.instances[0].endpoints[0], "amqps://"))[0]

  secrets = { for name, secret in aws_secretsmanager_secret.main : name => secret.arn }
  # The administrator's secret is JSON; the suffix selects one key.
  admin_secret = one(aws_db_instance.main.master_user_secret).secret_arn

  database = {
    POSTGRES_HOST       = aws_db_instance.main.address
    POSTGRES_DB         = aws_db_instance.main.db_name
    PGSSLMODE           = "verify-full"
    PGSSLROOTCERT       = "/etc/ssl/rds.pem" # Python
    NODE_EXTRA_CA_CERTS = "/etc/ssl/rds.pem" # Node.js
  }
  broker = {
    RABBITMQ_HOST = local.rabbitmq_host
    RABBITMQ_PORT = "5671"
    RABBITMQ_TLS  = "true"
    RABBITMQ_USER = "taskflow"
  }
  images     = { for name, repository in aws_ecr_repository.main : name => "${repository.repository_url}:${var.image_tag}" }
  heartbeat  = "[ $(( $(date +%s) - $(stat -c %Y /tmp/alive) )) -lt 60 ]"
  node_flags = ["node", "--enable-source-maps"]

  # Everything a container receives. The keys of `secrets` are also all that its role can read.
  tasks = {
    api = {
      image   = local.images["api"]
      command = concat(local.node_flags, ["dist/main.js"])
      health  = "wget -qO /dev/null http://127.0.0.1:3001/api/v1/health/live"
      environment = merge(local.database, {
        API_PORT        = "3001"
        REDIS_HOST      = aws_elasticache_replication_group.main.primary_endpoint_address
        REDIS_TLS       = "true"
        WEB_ORIGINS     = local.origin
        TRUSTED_PROXIES = "uniquelocal" # The balancer and the CloudFront interfaces.
      })
      secrets = {
        DB_API_PASSWORD = local.secrets["db-api"]
        REDIS_PASSWORD  = local.secrets["redis"]
        JWT_SECRET      = local.secrets["jwt"]
      }
    }
    relay = {
      image       = local.images["api"]
      command     = concat(local.node_flags, ["dist/relay.js"])
      health      = local.heartbeat
      environment = merge(local.database, local.broker, { HEARTBEAT_FILE = "/tmp/alive" })
      secrets = {
        DB_API_PASSWORD   = local.secrets["db-api"]
        RABBITMQ_PASSWORD = local.secrets["rabbitmq"]
      }
    }
    worker = {
      image       = local.images["worker"]
      command     = ["python", "-m", "taskflow_worker"]
      health      = local.heartbeat
      environment = merge(local.database, local.broker, { HEARTBEAT_FILE = "/tmp/alive" })
      secrets = {
        DB_WORKER_PASSWORD = local.secrets["db-worker"]
        RABBITMQ_PASSWORD  = local.secrets["rabbitmq"]
      }
    }
    # One-off tasks. Setup runs once per environment; migrate, before every release.
    migrate = {
      image       = local.images["api"]
      command     = concat(local.node_flags, ["dist/migrate.js"])
      health      = null
      environment = local.database
      secrets     = { DB_MIGRATOR_PASSWORD = local.secrets["db-migrator"] }
    }
    setup = {
      image   = "public.ecr.aws/docker/library/postgres:18.7-alpine"
      command = ["sh", "-c", file("${path.module}/../postgres/init-roles.sh")]
      health  = null
      environment = {
        PGHOST        = aws_db_instance.main.address
        PGSSLMODE     = "require"
        POSTGRES_DB   = aws_db_instance.main.db_name
        POSTGRES_USER = aws_db_instance.main.username
      }
      secrets = {
        PGPASSWORD           = "${local.admin_secret}:password::"
        DB_MIGRATOR_PASSWORD = local.secrets["db-migrator"]
        DB_API_PASSWORD      = local.secrets["db-api"]
        DB_WORKER_PASSWORD   = local.secrets["db-worker"]
      }
    }
  }
  replicas = var.high_availability ? 2 : 1
}

resource "aws_cloudwatch_log_group" "main" {
  for_each          = local.tasks
  name              = "/${local.name}/${each.key}"
  retention_in_days = 30
}

# Used by ECS to start each container. The containers themselves get no role at all:
# the code never calls AWS, so stolen credentials would not exist.
resource "aws_iam_role" "execution" {
  for_each = local.tasks
  name     = "${local.name}-${each.key}-execution"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "execution" {
  for_each = local.tasks
  name     = "start-container"
  role     = aws_iam_role.execution[each.key].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ReadOwnSecrets"
        Effect   = "Allow"
        Action   = "secretsmanager:GetSecretValue"
        Resource = [for value in values(each.value.secrets) : trimsuffix(value, ":password::")]
      },
      {
        Sid      = "WriteOwnLogs"
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.main[each.key].arn}:*"
      },
      {
        Sid      = "PullImages"
        Effect   = "Allow"
        Action   = ["ecr:BatchCheckLayerAvailability", "ecr:GetDownloadUrlForLayer", "ecr:BatchGetImage"]
        Resource = [for repository in aws_ecr_repository.main : repository.arn]
      },
      {
        Sid      = "LogInToRegistry" # AWS does not accept a narrower resource.
        Effect   = "Allow"
        Action   = "ecr:GetAuthorizationToken"
        Resource = "*"
      },
    ]
  })
}

resource "aws_ecs_cluster" "main" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_ecs_task_definition" "main" {
  for_each                 = local.tasks
  family                   = "${local.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution[each.key].arn
  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }
  container_definitions = jsonencode([{
    name                   = each.key
    image                  = each.value.image
    command                = each.value.command
    essential              = true
    readonlyRootFilesystem = true
    linuxParameters = {
      initProcessEnabled = true
      capabilities       = { drop = ["ALL"] }
      tmpfs              = [{ containerPath = "/tmp", size = 64 }]
    }
    environment  = [for name, value in each.value.environment : { name = name, value = value }]
    secrets      = [for name, arn in each.value.secrets : { name = name, valueFrom = arn }]
    portMappings = each.key == "api" ? [{ containerPort = 3001 }] : []
    healthCheck = each.value.health == null ? null : {
      command     = ["CMD-SHELL", each.value.health]
      interval    = 10
      timeout     = 5
      retries     = 3
      startPeriod = 30
    }
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.main[each.key].name
        awslogs-region        = var.region
        awslogs-stream-prefix = each.key
      }
    }
  }])
}

resource "aws_ecs_service" "main" {
  for_each                           = toset(["api", "relay", "worker"])
  name                               = each.key
  cluster                            = aws_ecs_cluster.main.id
  task_definition                    = aws_ecs_task_definition.main[each.key].arn
  launch_type                        = "FARGATE"
  desired_count                      = local.replicas
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = each.key == "api" ? 60 : null

  network_configuration {
    subnets         = [for subnet in aws_subnet.services : subnet.id]
    security_groups = [aws_security_group.component[each.key].id]
  }
  # A release that does not start goes back to the previous one by itself.
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  dynamic "load_balancer" {
    for_each = each.key == "api" ? [aws_lb_target_group.api.arn] : []
    content {
      target_group_arn = load_balancer.value
      container_name   = "api"
      container_port   = 3001
    }
  }
  lifecycle {
    ignore_changes = [desired_count] # Belongs to autoscaling.
  }
  depends_on = [aws_lb_listener.http, aws_iam_role_policy.execution]
}

# Also sets the minimum, so turning on high availability reaches the services that already exist.
resource "aws_appautoscaling_target" "main" {
  for_each           = { api = 6, relay = local.replicas, worker = 4 }
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.main[each.key].name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = local.replicas
  max_capacity       = each.value
}

resource "aws_appautoscaling_policy" "cpu" {
  for_each           = aws_appautoscaling_target.main
  name               = "cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = each.value.service_namespace
  resource_id        = each.value.resource_id
  scalable_dimension = each.value.scalable_dimension
  target_tracking_scaling_policy_configuration {
    target_value = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
