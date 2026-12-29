resource "aws_sns_topic" "alarms" {
  name = "${local.name}-alarms"
}

resource "aws_sns_topic_subscription" "email" {
  count     = var.alarm_email == null ? 0 : 1
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

# The relay only reports a problem in its log, so the log becomes a metric.
resource "aws_cloudwatch_log_metric_filter" "relay_stuck" {
  name           = "${local.name}-relay-stuck"
  log_group_name = aws_cloudwatch_log_group.main["relay"].name
  pattern        = "{ $.msg = \"events kept in the outbox\" }"
  metric_transformation {
    namespace = local.name
    name      = "RelayFailures"
    value     = "1"
  }
}

locals {
  balancer            = { LoadBalancer = aws_lb.api.arn_suffix }
  database_dimensions = { DBInstanceIdentifier = aws_db_instance.main.identifier }

  alarms = {
    dead-letters = {
      description = "Events that could not be processed. Fix the cause and replay the queue."
      namespace   = "AWS/AmazonMQ", metric = "MessageCount", statistic = "Maximum"
      dimensions  = { Broker = aws_mq_broker.main.broker_name, VirtualHost = "/", Queue = "worker.events.dlq" }
      above       = 0, minutes = 1
    }
    relay-stuck = {
      description = "The relay cannot publish events; they wait in the outbox."
      namespace   = local.name, metric = "RelayFailures", statistic = "Sum"
      dimensions  = {}
      above       = 0, minutes = 5
    }
    api-errors = {
      description = "The API is answering with 5xx."
      namespace   = "AWS/ApplicationELB", metric = "HTTPCode_Target_5XX_Count", statistic = "Sum"
      dimensions  = local.balancer
      above       = 10, minutes = 5
    }
    api-down = {
      description = "The balancer has no API to send requests to."
      namespace   = "AWS/ApplicationELB", metric = "HealthyHostCount", statistic = "Maximum"
      dimensions  = merge(local.balancer, { TargetGroup = aws_lb_target_group.api.arn_suffix })
      below       = 1, minutes = 3
    }
    api-slow = {
      description = "The slowest 5% of the requests take over half a second."
      namespace   = "AWS/ApplicationELB", metric = "TargetResponseTime", statistic = "p95"
      dimensions  = local.balancer
      above       = 0.5, minutes = 5
    }
    database-cpu = {
      description = "The database is running out of CPU."
      namespace   = "AWS/RDS", metric = "CPUUtilization", statistic = "Average"
      dimensions  = local.database_dimensions
      above       = 80, minutes = 10
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "main" {
  for_each            = local.alarms
  alarm_name          = "${local.name}-${each.key}"
  alarm_description   = each.value.description
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dimensions
  statistic           = startswith(each.value.statistic, "p") ? null : each.value.statistic
  extended_statistic  = startswith(each.value.statistic, "p") ? each.value.statistic : null
  comparison_operator = can(each.value.below) ? "LessThanThreshold" : "GreaterThanThreshold"
  threshold           = try(each.value.below, each.value.above)
  period              = 60
  evaluation_periods  = each.value.minutes
  # No measure of healthy instances means that there is none.
  treat_missing_data = can(each.value.below) ? "breaching" : "notBreaching"
  alarm_actions      = [aws_sns_topic.alarms.arn]
  ok_actions         = [aws_sns_topic.alarms.arn]
}
