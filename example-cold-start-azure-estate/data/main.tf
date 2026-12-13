data "azurerm_client_config" "current" {}

locals {
  tags = {
    team    = "data"
    service = "data"
    env     = var.env
    demo    = "qfl-az"
  }

  # Globally named resources carry a suffix taken from the subscription.
  sfx = substr(sha1(data.azurerm_client_config.current.subscription_id), 0, 6)

  identity = data.terraform_remote_state.identity.outputs
  network  = data.terraform_remote_state.network.outputs

  containers = toset(["raw", "curated", "exports"])
}

resource "azurerm_resource_group" "data" {
  name     = "qfl-${var.env}-data"
  location = var.location
  tags     = local.tags
}

resource "azurerm_storage_account" "lake" {
  name                     = "qfl${var.env}lake${local.sfx}"
  resource_group_name      = azurerm_resource_group.data.name
  location                 = azurerm_resource_group.data.location
  account_tier             = "Standard"
  account_replication_type = "LRS"
  account_kind             = "StorageV2"

  allow_nested_items_to_be_public = false

  blob_properties {
    versioning_enabled = true
  }

  tags = local.tags
}

resource "azurerm_storage_container" "this" {
  for_each = local.containers

  name                  = each.key
  storage_account_id    = azurerm_storage_account.lake.id
  container_access_type = "private"
}

resource "azurerm_storage_management_policy" "lake" {
  storage_account_id = azurerm_storage_account.lake.id

  rule {
    name    = "expire-raw"
    enabled = true

    filters {
      prefix_match = ["raw/"]
      blob_types   = ["blockBlob"]
    }

    actions {
      base_blob {
        delete_after_days_since_modification_greater_than = 30
      }
      version {
        delete_after_days_since_creation = 7
      }
    }
  }
}

resource "azurerm_storage_table" "orders" {
  name               = "orders"
  storage_account_id = azurerm_storage_account.lake.id
}

# The orders handler reads curated data and nothing else in the lake.
resource "azurerm_role_assignment" "curated_reader" {
  scope                = azurerm_storage_container.this["curated"].id
  role_definition_name = "Storage Blob Data Reader"
  principal_id         = local.identity.principal_ids["orders-handler"]
  principal_type       = "ServicePrincipal"
}

# Azure adds a network interface for this endpoint to the group, and an A
# record to the network root's private DNS zone. No root declares either.
resource "azurerm_private_endpoint" "lake_blob" {
  name                = "qfl-${var.env}-lake-blob"
  resource_group_name = azurerm_resource_group.data.name
  location            = azurerm_resource_group.data.location
  subnet_id           = local.network.subnet_ids["data"]

  private_service_connection {
    name                           = "lake-blob"
    private_connection_resource_id = azurerm_storage_account.lake.id
    subresource_names              = ["blob"]
    is_manual_connection           = false
  }

  private_dns_zone_group {
    name                 = "blob"
    private_dns_zone_ids = [local.network.blob_dns_zone_id]
  }

  tags = local.tags
}

# Last, so nothing else in the group is written under the lock.
resource "azurerm_management_lock" "data" {
  name       = "qfl-${var.env}-data-keep"
  scope      = azurerm_resource_group.data.id
  lock_level = "CanNotDelete"
  notes      = "Holds the lake. Remove the lock before the group."

  depends_on = [
    azurerm_storage_container.this,
    azurerm_storage_management_policy.lake,
    azurerm_storage_table.orders,
    azurerm_role_assignment.curated_reader,
    azurerm_private_endpoint.lake_blob,
  ]
}
