terraform {
  required_providers {
    aws = { source = "hashicorp/aws" }
  }
}

variable "db_password" {
  type      = string
  sensitive = true
  default   = "behold-folder-policy-sentinel-5e1c"
}

resource "aws_db_instance" "public" {
  engine              = "postgres"
  instance_class      = "db.t3.micro"
  publicly_accessible = true
  deletion_protection = true
  password            = var.db_password
}

resource "aws_db_instance" "private" {
  engine              = "postgres"
  instance_class      = "db.t3.micro"
  publicly_accessible = false
  deletion_protection = true
  password            = var.db_password
}
