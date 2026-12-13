terraform {
  required_version = ">= 1.6.0"

  cloud {
    hostname     = "platform.example.com"
    organization = "quillfield"

    workspaces {
      name = "messaging-prod"
    }
  }

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "8.6.0"
    }
  }
}

provider "google" {
  project = var.project
  region  = var.region

  default_labels = {
    team    = "integrations"
    service = "messaging"
    env     = var.env
    demo    = "qfl-gcp"
  }
}
