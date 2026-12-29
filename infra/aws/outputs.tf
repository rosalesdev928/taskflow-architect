output "url" {
  value = local.origin
}

output "web_bucket" {
  value = aws_s3_bucket.web.bucket
}

output "distribution_id" {
  value = aws_cloudfront_distribution.main.id
}

output "repositories" {
  value = { for name, repository in aws_ecr_repository.main : name => repository.repository_url }
}

output "run_task" {
  description = "Commands for the one-off tasks."
  value = { for name in ["setup", "migrate"] : name => join(" ", [
    "aws ecs run-task --launch-type FARGATE --cluster ${aws_ecs_cluster.main.name}",
    "--task-definition ${aws_ecs_task_definition.main[name].family}",
    "--network-configuration 'awsvpcConfiguration={subnets=[${join(",", [for subnet in aws_subnet.services : subnet.id])}],securityGroups=[${aws_security_group.component["setup"].id}]}'",
  ]) }
}
