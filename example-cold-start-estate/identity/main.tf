locals {
  name       = "qfl-${var.env}"
  account_id = data.aws_caller_identity.current.account_id
  arn_prefix = "${data.aws_partition.current.partition}:%s:${var.region}:${local.account_id}"

  # Each role and the service that assumes it.
  roles = {
    orders-handler = "lambda.amazonaws.com"
    order-flow     = "states.amazonaws.com"
    flow-logs      = "vpc-flow-logs.amazonaws.com"
    app-instance   = "ec2.amazonaws.com"
  }

  # Role key and policy, by attachment.
  attachments = {
    orders-handler-basic  = { role = "orders-handler", policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole" }
    orders-handler-access = { role = "orders-handler", policy_arn = aws_iam_policy.orders_handler_access.arn }
    flow-logs-write       = { role = "flow-logs", policy_arn = aws_iam_policy.flow_logs_write.arn }
    app-instance-ssm      = { role = "app-instance", policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore" }
  }
}

data "aws_caller_identity" "current" {}

data "aws_partition" "current" {}

data "aws_iam_policy_document" "assume" {
  for_each = local.roles

  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = [each.value]
    }
  }
}

resource "aws_iam_role" "this" {
  for_each = local.roles

  name               = "${local.name}-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.assume[each.key].json
}

data "aws_iam_policy_document" "orders_handler_access" {
  statement {
    sid       = "OrdersTable"
    actions   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:Query"]
    resources = ["arn:${format(local.arn_prefix, "dynamodb")}:table/${local.name}-*"]
  }

  statement {
    sid       = "Queues"
    actions   = ["sqs:SendMessage", "sqs:GetQueueAttributes"]
    resources = ["arn:${format(local.arn_prefix, "sqs")}:${local.name}-*"]
  }

  statement {
    sid       = "Settings"
    actions   = ["ssm:GetParameter", "ssm:GetParametersByPath"]
    resources = ["arn:${format(local.arn_prefix, "ssm")}:parameter/${local.name}/*"]
  }
}

resource "aws_iam_policy" "orders_handler_access" {
  name   = "${local.name}-orders-handler-access"
  policy = data.aws_iam_policy_document.orders_handler_access.json
}

data "aws_iam_policy_document" "flow_logs_write" {
  statement {
    actions = [
      "logs:CreateLogStream",
      "logs:PutLogEvents",
      "logs:DescribeLogGroups",
      "logs:DescribeLogStreams",
    ]
    resources = ["arn:${format(local.arn_prefix, "logs")}:log-group:/${local.name}/*"]
  }
}

resource "aws_iam_policy" "flow_logs_write" {
  name   = "${local.name}-flow-logs-write"
  policy = data.aws_iam_policy_document.flow_logs_write.json
}

resource "aws_iam_role_policy_attachment" "this" {
  for_each = local.attachments

  role       = aws_iam_role.this[each.value.role].name
  policy_arn = each.value.policy_arn
}

data "aws_iam_policy_document" "order_flow_invoke" {
  statement {
    actions   = ["lambda:InvokeFunction"]
    resources = ["arn:${format(local.arn_prefix, "lambda")}:function:${local.name}-*"]
  }
}

resource "aws_iam_role_policy" "order_flow_invoke" {
  name   = "invoke-order-functions"
  role   = aws_iam_role.this["order-flow"].id
  policy = data.aws_iam_policy_document.order_flow_invoke.json
}

data "aws_iam_policy_document" "app_instance_settings" {
  statement {
    actions   = ["ssm:GetParameter", "ssm:GetParametersByPath"]
    resources = ["arn:${format(local.arn_prefix, "ssm")}:parameter/${local.name}/*"]
  }
}

resource "aws_iam_role_policy" "app_instance_settings" {
  name   = "read-app-settings"
  role   = aws_iam_role.this["app-instance"].id
  policy = data.aws_iam_policy_document.app_instance_settings.json
}

resource "aws_iam_instance_profile" "app" {
  name = "${local.name}-app"
  role = aws_iam_role.this["app-instance"].name
}

# A customer-managed key for sensitive settings. Other roots name it by its
# alias, never by key id.
resource "aws_kms_key" "settings" {
  description             = "${local.name} sensitive settings"
  deletion_window_in_days = 7

  tags = {
    Name = "${local.name}-settings"
  }
}

resource "aws_kms_alias" "settings" {
  name          = "alias/${local.name}-settings"
  target_key_id = aws_kms_key.settings.key_id
}
