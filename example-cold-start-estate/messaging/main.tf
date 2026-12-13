locals {
  name = "qfl-${var.env}"

  queues = {
    order-events    = module.orders_queue
    shipment-events = module.shipments_queue
  }
}

module "orders_queue" {
  source  = "platform.example.com/quillfield/queue/aws"
  version = "1.2.0"

  name = "${local.name}-orders-worker"
}

module "shipments_queue" {
  source  = "platform.example.com/quillfield/queue/aws"
  version = "1.2.0"

  name                       = "${local.name}-shipments-worker"
  visibility_timeout_seconds = 120
}

resource "aws_sns_topic" "this" {
  for_each = toset(["order-events", "shipment-events"])

  name = "${local.name}-${each.key}"
}

resource "aws_sns_topic_subscription" "to_queue" {
  for_each = aws_sns_topic.this

  topic_arn            = each.value.arn
  protocol             = "sqs"
  endpoint             = local.queues[each.key].arn
  raw_message_delivery = true
}

data "aws_iam_policy_document" "queue" {
  for_each = aws_sns_topic.this

  statement {
    sid       = "FromTopic"
    actions   = ["sqs:SendMessage"]
    resources = [local.queues[each.key].arn]

    principals {
      type        = "Service"
      identifiers = ["sns.amazonaws.com"]
    }

    condition {
      test     = "ArnEquals"
      variable = "aws:SourceArn"
      values   = [each.value.arn]
    }
  }

  statement {
    sid       = "FromOrdersHandler"
    actions   = ["sqs:SendMessage"]
    resources = [local.queues[each.key].arn]

    principals {
      type        = "AWS"
      identifiers = [data.terraform_remote_state.identity.outputs.role_arns["orders-handler"]]
    }
  }
}

resource "aws_sqs_queue_policy" "from_topic" {
  for_each = aws_sns_topic.this

  queue_url = local.queues[each.key].url
  policy    = data.aws_iam_policy_document.queue[each.key].json
}
