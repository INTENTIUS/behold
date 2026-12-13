terraform {
  required_version = ">= 1.6.0"

  # Deployed twice, as the notifications-stage and notifications-prod
  # workspaces, both tagged "notifications".
  cloud {
    hostname     = "platform.example.com"
    organization = "quillfield"

    workspaces {
      tags = ["notifications"]
    }
  }

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "6.63.0"
    }
  }
}

provider "aws" {
  region = var.region

  default_tags {
    tags = {
      team    = "comms"
      service = "notifications"
      env     = var.env
      demo    = "qfl"
    }
  }
}
