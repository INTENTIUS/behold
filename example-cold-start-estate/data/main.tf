locals {
  name       = "qfl-${var.env}"
  account_id = data.aws_caller_identity.current.account_id
  readers    = [data.terraform_remote_state.identity.outputs.role_arns["orders-handler"]]

  # Bucket key and whether it keeps old versions.
  buckets = {
    raw     = { versioned = true }
    curated = { versioned = true }
    exports = { versioned = false }
  }
}

data "aws_caller_identity" "current" {}

resource "aws_s3_bucket" "this" {
  for_each = local.buckets

  bucket = "${local.name}-${each.key}-${local.account_id}"
}

resource "aws_s3_bucket_public_access_block" "this" {
  for_each = aws_s3_bucket.this

  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "this" {
  for_each = { for key, bucket in local.buckets : key => bucket if bucket.versioned }

  bucket = aws_s3_bucket.this[each.key].id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "raw" {
  bucket = aws_s3_bucket.this["raw"].id

  rule {
    id     = "expire-raw"
    status = "Enabled"

    filter {}

    expiration {
      days = 30
    }

    noncurrent_version_expiration {
      noncurrent_days = 7
    }
  }
}

data "aws_iam_policy_document" "curated" {
  statement {
    sid       = "OrdersHandlerRead"
    actions   = ["s3:GetObject", "s3:ListBucket"]
    resources = [aws_s3_bucket.this["curated"].arn, "${aws_s3_bucket.this["curated"].arn}/*"]

    principals {
      type        = "AWS"
      identifiers = local.readers
    }
  }

  statement {
    sid       = "TlsOnly"
    effect    = "Deny"
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.this["curated"].arn, "${aws_s3_bucket.this["curated"].arn}/*"]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "curated" {
  bucket = aws_s3_bucket.this["curated"].id
  policy = data.aws_iam_policy_document.curated.json

  depends_on = [aws_s3_bucket_public_access_block.this]
}

resource "aws_dynamodb_table" "orders" {
  name         = "${local.name}-orders"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "order_id"
  range_key    = "placed_at"

  attribute {
    name = "order_id"
    type = "S"
  }

  attribute {
    name = "placed_at"
    type = "S"
  }

  point_in_time_recovery {
    enabled = false
  }
}
