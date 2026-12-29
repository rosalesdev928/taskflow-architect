locals {
  generated_secrets = toset(["db-migrator", "db-api", "db-worker", "jwt", "redis"])
}

# Ephemeral and write-only: Terraform creates the values and never stores them.
ephemeral "random_password" "generated" {
  for_each = local.generated_secrets
  length   = 48
  special  = false
}

resource "aws_secretsmanager_secret" "main" {
  for_each = setunion(local.generated_secrets, ["rabbitmq"])
  name     = "${local.name}/${each.key}"
}

resource "aws_secretsmanager_secret_version" "generated" {
  for_each                 = local.generated_secrets
  secret_id                = aws_secretsmanager_secret.main[each.key].id
  secret_string_wo         = ephemeral.random_password.generated[each.key].result
  secret_string_wo_version = 1
}

# Read back, so Redis always gets the value that was really saved.
ephemeral "aws_secretsmanager_secret_version" "redis" {
  secret_id = aws_secretsmanager_secret_version.generated["redis"].secret_id
}

# Amazon MQ has no write-only password: this one is kept in the state, which is why the
# state bucket must be private and encrypted.
resource "random_password" "rabbitmq" {
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret_version" "rabbitmq" {
  secret_id     = aws_secretsmanager_secret.main["rabbitmq"].id
  secret_string = random_password.rabbitmq.result
}
