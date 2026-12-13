data "azurerm_client_config" "current" {}

locals {
  tags = {
    team    = "sre"
    service = "observability"
    env     = var.env
    demo    = "qfl-az"
  }

  sfx       = substr(sha1(data.azurerm_client_config.current.subscription_id), 0, 6)
  network   = data.terraform_remote_state.network.outputs
  messaging = data.terraform_remote_state.messaging.outputs

  # Azure keeps one Network Watcher per region in this group. It makes the
  # eastus2 one when the first virtual network in that region is created.
  watcher_group = "NetworkWatcherRG"
  watcher       = "NetworkWatcher_${var.location}"

  # What each setting watches, and the metric category that target offers.
  diagnostics = {
    vnet = {
      target   = local.network.vnet_id
      category = "AllMetrics"
    }
    bus = {
      target   = local.messaging.namespace_id
      category = "AllMetrics"
    }
    flowlogs-blob = {
      target   = "${azurerm_storage_account.flowlogs.id}/blobServices/default"
      category = "Transaction"
    }
  }
}

resource "azurerm_resource_group" "observability" {
  name     = "qfl-${var.env}-observability"
  location = var.location
  tags     = local.tags
}

resource "azurerm_log_analytics_workspace" "main" {
  name                = "qfl-${var.env}-logs"
  resource_group_name = azurerm_resource_group.observability.name
  location            = azurerm_resource_group.observability.location
  sku                 = "PerGB2018"
  retention_in_days   = 30
  tags                = local.tags
}

resource "azurerm_storage_account" "flowlogs" {
  name                     = "qfl${var.env}flow${local.sfx}"
  resource_group_name      = azurerm_resource_group.observability.name
  location                 = azurerm_resource_group.observability.location
  account_tier             = "Standard"
  account_replication_type = "LRS"
  account_kind             = "StorageV2"
  tags                     = local.tags
}

# Lives in the platform's own group, under a watcher no root declares.
resource "azurerm_network_watcher_flow_log" "vnet" {
  name                 = "qfl-${var.env}-vnet-flow"
  network_watcher_name = local.watcher
  resource_group_name  = local.watcher_group
  location             = var.location
  target_resource_id   = local.network.vnet_id
  storage_account_id   = azurerm_storage_account.flowlogs.id
  enabled              = true
  version              = 2

  retention_policy {
    enabled = true
    days    = 7
  }

  tags = local.tags
}

resource "azurerm_monitor_diagnostic_setting" "this" {
  for_each = local.diagnostics

  name                       = "qfl-${var.env}-${each.key}"
  target_resource_id         = each.value.target
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id

  enabled_metric {
    category = each.value.category
  }
}

resource "azurerm_log_analytics_saved_search" "denied_ssh" {
  name                       = "denied-ssh"
  log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id
  category                   = "Security"
  display_name               = "Denied SSH"
  query                      = "AzureNetworkAnalytics_CL | where DestPort_d == 22 and FlowStatus_s == \"D\""
  tags                       = local.tags
}

resource "azurerm_monitor_action_group" "alerts" {
  name                = "qfl-${var.env}-alerts"
  resource_group_name = azurerm_resource_group.observability.name
  short_name          = "qflalerts"
  tags                = local.tags

  email_receiver {
    name          = "oncall"
    email_address = "oncall@quillfield.example.com"
  }
}

resource "azurerm_monitor_activity_log_alert" "service_health" {
  name                = "qfl-${var.env}-service-health"
  resource_group_name = azurerm_resource_group.observability.name
  location            = "global"
  scopes              = ["/subscriptions/${data.azurerm_client_config.current.subscription_id}"]
  description         = "Service health notices for the subscription"
  tags                = local.tags

  criteria {
    category = "ServiceHealth"

    service_health {
      events    = ["Incident", "Maintenance"]
      locations = ["Global"]
    }
  }

  action {
    action_group_id = azurerm_monitor_action_group.alerts.id
  }
}
