data "azurerm_client_config" "current" {}

locals {
  tags = {
    team    = "orders"
    service = "app"
    env     = var.env
    demo    = "qfl-az"
  }

  sfx           = substr(sha1(data.azurerm_client_config.current.subscription_id), 0, 6)
  network       = data.terraform_remote_state.network.outputs
  identity      = data.terraform_remote_state.identity.outputs
  data          = data.terraform_remote_state.data.outputs
  messaging     = data.terraform_remote_state.messaging.outputs
  observability = data.terraform_remote_state.observability.outputs

  settings = {
    orders-table = local.data.orders_table
    orders-queue = local.messaging.orders_queue_name
  }
}

resource "azurerm_resource_group" "app" {
  name     = "qfl-${var.env}-app"
  location = var.location
  tags     = local.tags
}

# The apps subnet belongs to the network root. This root finds it by name, as
# code that does not read the network root's state would.
data "azurerm_subnet" "apps" {
  name                 = "apps"
  virtual_network_name = local.network.vnet_name
  resource_group_name  = local.network.resource_group_name
}

# --- the orders function

resource "azurerm_storage_account" "functions" {
  name                     = "qfl${var.env}fn${local.sfx}"
  resource_group_name      = azurerm_resource_group.app.name
  location                 = azurerm_resource_group.app.location
  account_tier             = "Standard"
  account_replication_type = "LRS"
  account_kind             = "StorageV2"
  tags                     = local.tags
}

resource "azurerm_storage_container" "deployments" {
  name                  = "deployments"
  storage_account_id    = azurerm_storage_account.functions.id
  container_access_type = "private"
}

resource "azurerm_service_plan" "functions" {
  name                = "qfl-${var.env}-functions"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  os_type             = "Linux"
  sku_name            = "FC1"
  tags                = local.tags
}

data "archive_file" "handler" {
  type        = "zip"
  source_dir  = "${path.module}/src"
  output_path = "${path.module}/build/handler.zip"
}

resource "azurerm_application_insights" "handler" {
  name                = "qfl-${var.env}-orders-handler"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  application_type    = "web"
  workspace_id        = local.observability.workspace_id
  tags                = local.tags
}

resource "azurerm_function_app_flex_consumption" "orders_handler" {
  name                = "qfl-${var.env}-orders-handler-${local.sfx}"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  service_plan_id     = azurerm_service_plan.functions.id

  storage_container_type      = "blobContainer"
  storage_container_endpoint  = "${azurerm_storage_account.functions.primary_blob_endpoint}${azurerm_storage_container.deployments.name}"
  storage_authentication_type = "StorageAccountConnectionString"
  storage_access_key          = azurerm_storage_account.functions.primary_access_key

  runtime_name           = "python"
  runtime_version        = "3.12"
  maximum_instance_count = 40
  instance_memory_in_mb  = 2048

  identity {
    type         = "UserAssigned"
    identity_ids = [local.identity.identity_ids["orders-handler"]]
  }

  site_config {
    application_insights_connection_string = azurerm_application_insights.handler.connection_string
  }

  app_settings = {
    ORDERS_TABLE                        = local.data.orders_table
    CURATED_CONTAINER                   = "curated"
    UPLOADS_ACCOUNT                     = azurerm_storage_account.uploads.name
    PARTNER_API_TOKEN                   = "@Microsoft.KeyVault(SecretUri=${azurerm_key_vault_secret.partner_api_token.id})"
    WEBHOOK_SIGNING_SECRET              = "@Microsoft.KeyVault(SecretUri=${azurerm_key_vault_secret.webhook_signing_secret.id})"
    ORDERS_BUS__fullyQualifiedNamespace = "${local.messaging.namespace_name}.servicebus.windows.net"
    PACKAGE_SHA256                      = data.archive_file.handler.output_base64sha256
  }

  tags = local.tags
}

# The function's own subscription, on a topic the messaging root owns.
resource "azurerm_servicebus_subscription" "orders_handler" {
  name               = "orders-handler"
  topic_id           = local.messaging.topic_ids["order-events"]
  max_delivery_count = 10
}

# No tags, by oversight.
resource "azurerm_logic_app_workflow" "order_flow" {
  name                = "qfl-${var.env}-order-flow"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location

  identity {
    type         = "UserAssigned"
    identity_ids = [local.identity.identity_ids["order-flow"]]
  }
}

resource "azurerm_logic_app_trigger_http_request" "accept" {
  name         = "accept"
  logic_app_id = azurerm_logic_app_workflow.order_flow.id
  schema       = jsonencode({ type = "object", properties = {} })
}

# --- secrets

resource "azurerm_key_vault" "orders" {
  name                       = "qfl-${var.env}-orders-${local.sfx}"
  resource_group_name        = azurerm_resource_group.app.name
  location                   = azurerm_resource_group.app.location
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  soft_delete_retention_days = 7
  purge_protection_enabled   = false
  tags                       = local.tags
}

resource "azurerm_key_vault_secret" "setting" {
  for_each = local.settings

  name         = each.key
  value        = each.value
  key_vault_id = azurerm_key_vault.orders.id
  tags         = local.tags

  depends_on = [azurerm_role_assignment.this]
}

resource "azurerm_key_vault_secret" "partner_api_token" {
  name         = "partner-api-token"
  value        = var.partner_api_token
  key_vault_id = azurerm_key_vault.orders.id
  tags         = local.tags

  depends_on = [azurerm_role_assignment.this]
}

resource "random_password" "webhook_signing" {
  length  = 32
  special = false
}

resource "azurerm_key_vault_secret" "webhook_signing_secret" {
  name         = "webhook-signing-secret"
  value        = random_password.webhook_signing.result
  key_vault_id = azurerm_key_vault.orders.id
  tags         = local.tags

  depends_on = [azurerm_role_assignment.this]
}

# --- uploads

resource "random_id" "uploads_suffix" {
  byte_length = 4
}

resource "azurerm_storage_account" "uploads" {
  name                     = "qfl${var.env}upl${random_id.uploads_suffix.hex}"
  resource_group_name      = azurerm_resource_group.app.name
  location                 = azurerm_resource_group.app.location
  account_tier             = "Standard"
  account_replication_type = "LRS"
  account_kind             = "StorageV2"
  tags                     = local.tags
}

resource "azurerm_storage_container" "uploads" {
  name                  = "uploads"
  storage_account_id    = azurerm_storage_account.uploads.id
  container_access_type = "private"
}

resource "azurerm_container_registry" "orders_api" {
  name                = "qfl${var.env}ordersapi${local.sfx}"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  sku                 = "Basic"
  tags                = local.tags
}

resource "azurerm_role_assignment" "this" {
  for_each = {
    deployer = {
      scope     = azurerm_key_vault.orders.id
      role      = "Key Vault Secrets Officer"
      principal = data.azurerm_client_config.current.object_id
      type      = null
    }
    orders-handler = {
      scope     = azurerm_key_vault.orders.id
      role      = "Key Vault Secrets User"
      principal = local.identity.principal_ids["orders-handler"]
      type      = "ServicePrincipal"
    }
    app-instance = {
      scope     = azurerm_container_registry.orders_api.id
      role      = "AcrPull"
      principal = local.identity.principal_ids["app-instance"]
      type      = "ServicePrincipal"
    }
  }

  scope                = each.value.scope
  role_definition_name = each.value.role
  principal_id         = each.value.principal
  principal_type       = each.value.type
}

# --- the orders API's instances

resource "azurerm_network_security_group" "orders_api" {
  name                = "qfl-${var.env}-orders-api"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  tags                = local.tags
}

resource "azurerm_network_security_rule" "orders_api" {
  for_each = {
    allow-orders-api = {
      priority = 100
      access   = "Allow"
      source   = local.network.vnet_cidr
      port     = "8080"
    }
    deny-rest = {
      priority = 4000
      access   = "Deny"
      source   = "*"
      port     = "*"
    }
  }

  name                        = each.key
  resource_group_name         = azurerm_resource_group.app.name
  network_security_group_name = azurerm_network_security_group.orders_api.name
  priority                    = each.value.priority
  direction                   = "Inbound"
  access                      = each.value.access
  protocol                    = "Tcp"
  source_port_range           = "*"
  destination_port_range      = each.value.port
  source_address_prefix       = each.value.source
  destination_address_prefix  = "*"
}

resource "azurerm_subnet_network_security_group_association" "apps" {
  subnet_id                 = data.azurerm_subnet.apps.id
  network_security_group_id = azurerm_network_security_group.orders_api.id
}

# No instances: the scale set is the template the service would launch from.
# No B-series size is offered to this subscription in eastus2.
resource "azurerm_linux_virtual_machine_scale_set" "orders_api" {
  name                = "qfl-${var.env}-orders-api"
  resource_group_name = azurerm_resource_group.app.name
  location            = azurerm_resource_group.app.location
  sku                 = "Standard_D2als_v7"
  instances           = 0
  admin_username      = "qfladmin"

  disable_password_authentication = true

  admin_ssh_key {
    username   = "qfladmin"
    public_key = var.ops_ssh_public_key
  }

  source_image_reference {
    publisher = "Canonical"
    offer     = "ubuntu-24_04-lts"
    sku       = "server"
    version   = "latest"
  }

  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "Standard_LRS"
  }

  identity {
    type         = "UserAssigned"
    identity_ids = [local.identity.identity_ids["app-instance"]]
  }

  network_interface {
    name    = "primary"
    primary = true

    ip_configuration {
      name      = "internal"
      primary   = true
      subnet_id = data.azurerm_subnet.apps.id
    }
  }

  tags = local.tags
}
