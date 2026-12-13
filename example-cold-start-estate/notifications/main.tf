locals {
  name = "qfl-${var.env}"

  # One outbox per channel the customer notices go out on.
  channels = toset(["email", "sms", "push"])
}

resource "aws_sqs_queue" "outbox" {
  for_each = local.channels

  name                       = "${local.name}-notify-${each.key}"
  visibility_timeout_seconds = 60
  sqs_managed_sse_enabled    = true
}

resource "aws_cloudwatch_log_group" "sender" {
  for_each = local.channels

  name              = "/${local.name}/notify/${each.key}"
  retention_in_days = var.log_retention_days
}

resource "aws_ssm_parameter" "daily_limit" {
  for_each = local.channels

  name  = "/${local.name}/notify/${each.key}/daily-limit"
  type  = "String"
  value = tostring(var.daily_send_limit)
}
