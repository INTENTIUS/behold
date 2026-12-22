# checkout takes the shop's uploads and is reached from the internet.
#
# Planted fault: it passes no `queue_kms_key_arn`, so its work queue is stored
# unencrypted.
module "checkout" {
  source = "../../modules/service"

  name               = "${var.name}-checkout"
  subnet_ids         = [aws_subnet.public_a.id, aws_subnet.public_b.id]
  security_group_ids = [aws_security_group.edge.id, aws_security_group.service.id]
  image              = "${var.registry}/shop/checkout:1.0.0"
  data_bucket        = aws_s3_bucket.uploads.bucket
  boundary_arn       = data.aws_iam_policy.boundary.arn
  kms_key_arn        = data.aws_kms_key.shop.arn
  webhook_url        = var.webhook_url
}

# catalog is the clean one: internal, and every part of it under the platform key.
module "catalog" {
  source = "../../modules/service"

  name               = "${var.name}-catalog"
  subnet_ids         = [aws_subnet.public_a.id, aws_subnet.public_b.id]
  security_group_ids = [aws_security_group.service.id]
  image              = "${var.registry}/shop/catalog:1.0.0"
  data_bucket        = aws_s3_bucket.artifacts.bucket
  boundary_arn       = data.aws_iam_policy.boundary.arn
  kms_key_arn        = data.aws_kms_key.shop.arn
  queue_kms_key_arn  = data.aws_kms_key.shop.arn
  webhook_url        = var.webhook_url
}
