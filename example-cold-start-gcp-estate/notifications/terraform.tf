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
    team    = "comms"
    service = "notifications"
    env     = var.env
    demo    = "qfl-gcp"
  }
}
