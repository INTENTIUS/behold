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
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "5.10.0"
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

# The subscription comes from ARM_SUBSCRIPTION_ID. Registration is left to the
# operator: setup.sh registers what the estate needs.
provider "azurerm" {
  resource_provider_registrations = "none"
  features {}
}
