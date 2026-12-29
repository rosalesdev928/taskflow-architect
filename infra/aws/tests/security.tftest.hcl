# Runs without an AWS account: the providers are simulated.
mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = { names = ["zone-a", "zone-b"] }
  }
  mock_ephemeral "aws_secretsmanager_secret_version" {
    defaults = { secret_string = "simulated-password-of-valid-length" }
  }
  mock_resource "aws_mq_broker" {
    defaults = {
      arn       = "arn:aws:mq:us-east-1:123456789012:broker:taskflow:b-1"
      instances = [{ console_url = "", ip_address = "", endpoints = ["amqps://b-1.mq.us-east-1.on.aws:5671"] }]
    }
  }
  mock_resource "aws_db_instance" {
    defaults = {
      address            = "db.internal"
      master_user_secret = [{ secret_arn = "arn:aws:secretsmanager:us-east-1:123456789012:secret:admin", kms_key_id = "", secret_status = "active" }]
    }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/mock" }
  }
  mock_resource "aws_lb" {
    defaults = { arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/mock/1" }
  }
  mock_resource "aws_lb_target_group" {
    defaults = { arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/mock/1" }
  }
  mock_resource "aws_lb_listener" {
    defaults = { arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:listener/app/mock/1/1" }
  }
  mock_resource "aws_sns_topic" {
    defaults = { arn = "arn:aws:sns:us-east-1:123456789012:mock" }
  }
  mock_resource "aws_ecs_task_definition" {
    defaults = { arn = "arn:aws:ecs:us-east-1:123456789012:task-definition/mock:1" }
  }
}

variables {
  image_tag = "abc1234"
}

run "defaults" {
  assert {
    condition     = alltrue([for name, task in local.tasks : length([for key in keys(task.environment) : key if can(regex("PASSWORD|SECRET", key))]) == 0])
    error_message = "Secrets must come from Secrets Manager, never from plain variables."
  }
  assert {
    condition     = [for name, task in local.tasks : name if contains(values(task.secrets), "${local.admin_secret}:password::")] == ["setup"]
    error_message = "Only the setup task may read the administrator's password."
  }
  assert {
    condition     = [for name, task in local.tasks : name if contains(keys(task.secrets), "JWT_SECRET")] == ["api"]
    error_message = "Only the API may read the key that signs tokens."
  }
  assert {
    condition = alltrue([for policy in aws_iam_role_policy.execution : alltrue([
      for statement in jsondecode(policy.policy).Statement :
      statement.Action == "ecr:GetAuthorizationToken" || !contains(flatten([statement.Resource]), "*")
    ])])
    error_message = "Roles must name their resources."
  }
  assert {
    condition     = alltrue([for task in aws_ecs_task_definition.main : task.task_role_arn == null])
    error_message = "The code does not call AWS, so containers must not get a role."
  }
  assert {
    condition     = alltrue([for task in aws_ecs_task_definition.main : jsondecode(task.container_definitions)[0].readonlyRootFilesystem])
    error_message = "Containers must run on a read-only file system."
  }
  assert {
    condition     = !aws_db_instance.main.publicly_accessible && aws_db_instance.main.storage_encrypted && !aws_mq_broker.main.publicly_accessible && aws_lb.api.internal
    error_message = "Only CloudFront may face the internet."
  }
  assert {
    condition     = local.rabbitmq_host == "b-1.mq.us-east-1.on.aws"
    error_message = "The broker's host was not taken from its endpoint."
  }
}

run "high_availability" {
  variables {
    high_availability = true
  }
  assert {
    condition     = aws_db_instance.main.multi_az && aws_mq_broker.main.deployment_mode == "CLUSTER_MULTI_AZ" && length(aws_nat_gateway.main) == 2
    error_message = "Every store and the way out must survive the loss of a zone."
  }
  assert {
    condition     = alltrue([for target in aws_appautoscaling_target.main : target.min_capacity == 2])
    error_message = "Every service needs a second replica."
  }
}

run "rejects_the_latest_tag" {
  command = plan
  variables {
    image_tag = "latest"
  }
  expect_failures = [var.image_tag]
}
