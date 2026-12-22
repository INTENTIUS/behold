resource "aws_kms_key" "shop" {
  description             = "The platform key: buckets, queues and log groups."
  deletion_window_in_days = 14
  enable_key_rotation     = true
}

resource "aws_kms_alias" "shop" {
  name          = "alias/${var.name}"
  target_key_id = aws_kms_key.shop.key_id
}

resource "aws_cloudwatch_log_group" "audit" {
  name              = "/${var.name}/audit"
  retention_in_days = 90
  kms_key_id        = aws_kms_key.shop.arn
}
