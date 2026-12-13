data "azurerm_client_config" "current" {}

locals {
  name = "qfl-${var.env}"
  sfx  = substr(sha1(data.azurerm_client_config.current.subscription_id), 0, 6)

  tags = {
    team    = "comms"
    service = "notifications"
    env     = var.env
    demo    = "qfl-az"
  }

  # One outbox per channel the customer notices go out on. The names are the
  # same in every deployment; only the namespace tells them apart.
  channels = toset(["email", "sms", "push"])
}

resource "azurerm_resource_group" "notify" {
  name     = "${local.name}-notify"
  location = var.location
  tags     = local.tags
}

resource "azurerm_servicebus_namespace" "notify" {
  name                = "${local.name}-notify-${local.sfx}"
  resource_group_name = azurerm_resource_group.notify.name
  location            = azurerm_resource_group.notify.location
  sku                 = "Basic"
  tags                = local.tags
}

resource "azurerm_servicebus_queue" "outbox" {
  for_each = local.channels

  name         = "outbox-${each.key}"
  namespace_id = azurerm_servicebus_namespace.notify.id

  default_message_ttl = var.message_ttl
  max_delivery_count  = var.max_delivery_count
}

resource "azurerm_servicebus_queue_authorization_rule" "sender" {
  for_each = azurerm_servicebus_queue.outbox

  name     = "send"
  queue_id = each.value.id
  listen   = false
  send     = true
  manage   = false
}
