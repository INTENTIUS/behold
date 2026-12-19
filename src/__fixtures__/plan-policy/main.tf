terraform {
  required_providers {
    local  = { source = "hashicorp/local" }
    random = { source = "hashicorp/random" }
  }
}

variable "password" {
  type      = string
  sensitive = true
  default   = "hunter2-s3cr3t"
}

resource "local_sensitive_file" "db" {
  filename = "${path.module}/out/db.conf"
  content  = "password=${var.password}"
}

resource "local_file" "readme" {
  filename = "${path.module}/out/readme.txt"
  content  = "hello"
}

resource "random_pet" "name" {
  length = 2
}
