variable "user_data" {
  type      = string
  sensitive = true
  default   = "s3cr3t"
}

resource "aws_instance" "big" {
  count         = 1
  instance_type = "m5.large"
  user_data     = var.user_data
}
