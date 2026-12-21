terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

resource "aws_instance" "small" {
  instance_type = "t3.micro"
  tags          = { team = "core" }
}

resource "aws_instance" "legacy" {
  instance_type = "m4.xlarge"
}

module "app" {
  source = "./modules/app"
}
