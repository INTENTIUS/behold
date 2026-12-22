# What this root reads from `platform`, by name: the two roots are applied
# separately, so neither can refer to the other's resources directly.
data "aws_kms_key" "shop" {
  key_id = "alias/${var.name}"
}

data "aws_iam_policy" "boundary" {
  name = "${var.name}-boundary"
}
