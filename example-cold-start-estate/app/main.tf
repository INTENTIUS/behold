locals {
  name      = "qfl-${var.env}"
  network   = data.terraform_remote_state.network.outputs
  identity  = data.terraform_remote_state.identity.outputs
  data      = data.terraform_remote_state.data.outputs
  messaging = data.terraform_remote_state.messaging.outputs

  # Plain settings the service reads at start, one parameter each.
  settings = [
    { key = "orders-table", value = local.data.orders_table_name },
    { key = "orders-queue-url", value = local.messaging.orders_queue_url },
  ]
}

# The orders handler.

data "archive_file" "handler" {
  type        = "zip"
  source_file = "${path.module}/src/handler.py"
  output_path = "${path.module}/build/handler.zip"
}

resource "aws_cloudwatch_log_group" "handler" {
  name              = "/aws/lambda/${local.name}-orders-handler"
  retention_in_days = 14
}

resource "aws_lambda_function" "orders_handler" {
  function_name    = "${local.name}-orders-handler"
  role             = local.identity.role_arns["orders-handler"]
  runtime          = "python3.13"
  handler          = "handler.handle"
  filename         = data.archive_file.handler.output_path
  source_code_hash = data.archive_file.handler.output_base64sha256
  memory_size      = 128
  timeout          = 10

  environment {
    variables = {
      ORDERS_TABLE   = local.data.orders_table_name
      SETTINGS_PATH  = "/${local.name}/orders"
      CURATED_BUCKET = local.data.bucket_names["curated"]
      UPLOADS_BUCKET = aws_s3_bucket.uploads.id
    }
  }

  depends_on = [aws_cloudwatch_log_group.handler]
}

resource "aws_lambda_permission" "from_order_events" {
  statement_id  = "AllowOrderEvents"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.orders_handler.function_name
  principal     = "sns.amazonaws.com"
  source_arn    = local.messaging.topic_arns["order-events"]
}

resource "aws_sns_topic_subscription" "order_events_to_handler" {
  topic_arn = local.messaging.topic_arns["order-events"]
  protocol  = "lambda"
  endpoint  = aws_lambda_function.orders_handler.arn

  depends_on = [aws_lambda_permission.from_order_events]
}

# The order workflow.

resource "aws_sfn_state_machine" "order_flow" {
  name     = "${local.name}-order-flow"
  role_arn = local.identity.role_arns["order-flow"]

  definition = jsonencode({
    Comment = "Accept an order, then hand it to the orders handler."
    StartAt = "Accept"
    States = {
      Accept = {
        Type = "Pass"
        Next = "Handle"
      }
      Handle = {
        Type     = "Task"
        Resource = "arn:aws:states:::lambda:invoke"
        Parameters = {
          FunctionName = aws_lambda_function.orders_handler.arn
          "Payload.$"  = "$"
        }
        End = true
      }
    }
  })
}

# Settings.

resource "aws_ssm_parameter" "setting" {
  count = length(local.settings)

  name  = "/${local.name}/orders/${local.settings[count.index].key}"
  type  = "String"
  value = local.settings[count.index].value
}

resource "aws_ssm_parameter" "partner_api_token" {
  name  = "/${local.name}/orders/partner-api-token"
  type  = "SecureString"
  value = var.partner_api_token
}

# Partners sign their webhook calls with this secret. It was generated once,
# on the first apply, and handed to them.
resource "random_password" "webhook_signing" {
  length  = 48
  special = false
}

resource "aws_ssm_parameter" "webhook_signing_secret" {
  name  = "/${local.name}/orders/webhook-signing-secret"
  type  = "SecureString"
  value = random_password.webhook_signing.result
}

# The orders database connection string. The password goes into the string
# URL-encoded, so what the cloud holds differs from the generated value.
resource "random_password" "orders_db" {
  length  = 24
  special = true
}

resource "aws_ssm_parameter" "orders_db_url" {
  name  = "/${local.name}/orders/db-url"
  type  = "SecureString"
  value = "postgres://orders:${urlencode(random_password.orders_db.result)}@orders-db.qfl.internal:5432/orders"
}

# A parameter encrypted with the identity root's key, named by its alias.
resource "aws_ssm_parameter" "ledger_cursor" {
  name   = "/${local.name}/orders/ledger-cursor"
  type   = "SecureString"
  key_id = local.identity.settings_key_alias
  value  = "start"
}

# Partners post callbacks to this queue. The token in its name is URL-safe
# base64 and may hold - and _.
resource "random_id" "callback_token" {
  byte_length = 9
}

resource "aws_sqs_queue" "callbacks" {
  name                       = "${local.name}-callbacks-${random_id.callback_token.b64_url}"
  visibility_timeout_seconds = 30
  sqs_managed_sse_enabled    = true
}

# Uploaded order documents. The suffix keeps the bucket name unique.
resource "random_id" "uploads_suffix" {
  byte_length = 4
}

resource "aws_s3_bucket" "uploads" {
  bucket = "${local.name}-orders-uploads-${random_id.uploads_suffix.hex}"
}

resource "aws_s3_bucket_public_access_block" "uploads" {
  bucket                  = aws_s3_bucket.uploads.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# The container image and the instances that would run it.

resource "aws_ecr_repository" "orders_api" {
  name                 = "${local.name}-orders-api"
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_lifecycle_policy" "orders_api" {
  repository = aws_ecr_repository.orders_api.name

  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep the last ten images"
      selection = {
        tagStatus   = "any"
        countType   = "imageCountMoreThan"
        countNumber = 10
      }
      action = { type = "expire" }
    }]
  })
}

resource "aws_security_group" "app" {
  name        = "${local.name}-orders-api"
  description = "The orders API instances"
  vpc_id      = local.network.vpc_id

  tags = {
    Name = "${local.name}-orders-api"
  }
}

resource "aws_vpc_security_group_ingress_rule" "app_from_internal" {
  security_group_id            = aws_security_group.app.id
  description                  = "HTTP from internal services"
  ip_protocol                  = "tcp"
  from_port                    = 8080
  to_port                      = 8080
  referenced_security_group_id = local.network.internal_security_group_id
}

resource "aws_vpc_security_group_egress_rule" "app_out" {
  security_group_id = aws_security_group.app.id
  description       = "Anything out"
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

data "aws_ssm_parameter" "al2023" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_launch_template" "orders_api" {
  name          = "${local.name}-orders-api"
  image_id      = data.aws_ssm_parameter.al2023.insecure_value
  instance_type = "t3.micro"

  iam_instance_profile {
    name = local.identity.app_instance_profile_name
  }

  network_interfaces {
    subnet_id       = local.network.private_subnet_ids["a"]
    security_groups = [aws_security_group.app.id, local.network.internal_security_group_id]
  }

  metadata_options {
    http_tokens = "required"
  }

  tag_specifications {
    resource_type = "instance"

    tags = {
      Name    = "${local.name}-orders-api"
      team    = "orders"
      service = "app"
      env     = var.env
      demo    = "qfl"
    }
  }
}
