locals {
  name = "qfl-${var.env}"

  # Log group key and how long it keeps events, in days.
  log_groups = {
    vpc-flow   = 7
    audit      = 90
    order-flow = 30
  }
}

resource "aws_cloudwatch_log_group" "this" {
  for_each = local.log_groups

  name              = "/${local.name}/${each.key}"
  retention_in_days = each.value
}

resource "aws_flow_log" "vpc" {
  vpc_id                   = data.terraform_remote_state.network.outputs.vpc_id
  traffic_type             = "REJECT"
  log_destination_type     = "cloud-watch-logs"
  log_destination          = aws_cloudwatch_log_group.this["vpc-flow"].arn
  iam_role_arn             = data.terraform_remote_state.identity.outputs.role_arns["flow-logs"]
  max_aggregation_interval = 600

  tags = {
    Name = "${local.name}-vpc-rejects"
  }
}

resource "aws_cloudwatch_log_metric_filter" "rejected_ssh" {
  name           = "${local.name}-rejected-ssh"
  log_group_name = aws_cloudwatch_log_group.this["vpc-flow"].name
  pattern        = "[version, account, eni, source, destination, srcport, destport=22, protocol, packets, bytes, start, end, action=REJECT, status]"

  metric_transformation {
    name      = "RejectedSsh"
    namespace = "Quillfield/Network"
    value     = "1"
  }
}

resource "aws_sns_topic" "alerts" {
  name = "${local.name}-alerts"
}

data "aws_iam_policy_document" "alerts" {
  statement {
    sid       = "FromEventBridge"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.alerts.arn]

    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }
  }
}

resource "aws_sns_topic_policy" "alerts" {
  arn    = aws_sns_topic.alerts.arn
  policy = data.aws_iam_policy_document.alerts.json
}

resource "aws_cloudwatch_event_rule" "health" {
  name        = "${local.name}-health-events"
  description = "Service health notices for this account"

  event_pattern = jsonencode({
    source = ["aws.health"]
  })
}

resource "aws_cloudwatch_event_target" "health_to_alerts" {
  rule      = aws_cloudwatch_event_rule.health.name
  target_id = "alerts"
  arn       = aws_sns_topic.alerts.arn
}

# The team and env tags below repeat what the provider's default_tags set,
# with the same values.
resource "aws_sns_topic" "digest" {
  name = "${local.name}-digest"

  tags = {
    team = "sre"
    env  = var.env
  }
}
