terraform {
  required_version = ">= 1.6.0"

  cloud {
    hostname     = "platform.example.com"
    organization = "quillfield"

    workspaces {
      name = "identity-prod"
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
      team    = "security"
      service = "identity"
      env     = var.env
      demo    = "qfl"
    }
  }
}
