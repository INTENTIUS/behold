terraform {
  required_version = ">= 1.6.0"

  cloud {
    hostname     = "platform.example.com"
    organization = "quillfield"

    workspaces {
      name = "app-prod"
    }
  }

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "8.6.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "2.7.1"
    }
    random = {
      source  = "hashicorp/random"
      version = "3.7.2"
    }
  }
}

provider "google" {
  project = var.project
  region  = var.region

  default_labels = {
    team    = "orders"
    service = "app"
    env     = var.env
    demo    = "qfl-gcp"
  }
}
