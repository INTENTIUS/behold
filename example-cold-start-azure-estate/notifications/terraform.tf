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
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "5.10.0"
    }
  }
}

provider "azurerm" {
  resource_provider_registrations = "none"
  features {}
}
