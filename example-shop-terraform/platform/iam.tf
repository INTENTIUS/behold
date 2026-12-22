# The permissions boundary every role in the shop carries.
resource "aws_iam_policy" "boundary" {
  name        = "${var.name}-boundary"
  description = "Ceiling for every role in the shop."

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect = "Allow"
      Action = ["s3:GetObject", "s3:PutObject", "sqs:*", "logs:PutLogEvents"]
      Resource = [
        "arn:aws:s3:::${var.name}-*",
        "arn:aws:sqs:*:*:${var.name}-*",
        "arn:aws:logs:*:*:log-group:/service/${var.name}-*",
      ]
    }]
  })
}

resource "aws_iam_role" "deploy" {
  name                 = "${var.name}-deploy"
  permissions_boundary = aws_iam_policy.boundary.arn

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "codebuild.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}
