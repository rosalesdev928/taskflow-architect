resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = [for subnet in aws_subnet.data : subnet.id]
}

resource "aws_db_instance" "main" {
  identifier     = local.name
  engine         = "postgres"
  engine_version = "18.7"
  instance_class = "db.t4g.small"
  multi_az       = var.high_availability

  storage_type          = "gp3"
  allocated_storage     = 20
  max_allocated_storage = 100
  storage_encrypted     = true

  db_name  = "taskflow"
  username = "taskflow_admin"
  # RDS creates and rotates it. Only the one-off setup task can read it.
  manage_master_user_password = true

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.component["postgres"].id]
  publicly_accessible    = false

  backup_retention_period         = 14
  copy_tags_to_snapshot           = true
  deletion_protection             = true
  final_snapshot_identifier       = "${local.name}-final"
  performance_insights_enabled    = true
  enabled_cloudwatch_logs_exports = ["postgresql"]
}

resource "aws_elasticache_subnet_group" "main" {
  name       = local.name
  subnet_ids = [for subnet in aws_subnet.data : subnet.id]
}

# Only holds rate limits: losing it does not lose data.
resource "aws_elasticache_replication_group" "main" {
  replication_group_id       = local.name
  description                = "TaskFlow rate limits"
  engine                     = "valkey"
  engine_version             = "9.0"
  node_type                  = "cache.t4g.micro"
  num_cache_clusters         = var.high_availability ? 2 : 1
  automatic_failover_enabled = var.high_availability
  multi_az_enabled           = var.high_availability

  subnet_group_name          = aws_elasticache_subnet_group.main.name
  security_group_ids         = [aws_security_group.component["redis"].id]
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  auth_token_wo              = ephemeral.aws_secretsmanager_secret_version.redis.secret_string
  auth_token_wo_version      = 1
}

resource "aws_mq_broker" "main" {
  broker_name                = local.name
  engine_type                = "RabbitMQ"
  engine_version             = "4.3"
  host_instance_type         = "mq.m7g.medium"
  deployment_mode            = var.high_availability ? "CLUSTER_MULTI_AZ" : "SINGLE_INSTANCE"
  auto_minor_version_upgrade = true

  publicly_accessible = false
  subnet_ids          = [for zone in local.nat_zones : aws_subnet.data[zone].id]
  security_groups     = [aws_security_group.component["rabbitmq"].id]

  user {
    username = "taskflow"
    password = random_password.rabbitmq.result
  }
  logs {
    general = true
  }
  lifecycle {
    # Changing the deployment mode replaces the broker, and its messages would be lost.
    prevent_destroy = true
  }
}
