data "azurerm_client_config" "current" {}

locals {
  tags = {
    team    = "integrations"
    service = "messaging"
    env     = var.env
    demo    = "qfl-az"
  }

  sfx      = substr(sha1(data.azurerm_client_config.current.subscription_id), 0, 6)
  identity = data.terraform_remote_state.identity.outputs

  # Each topic delivers to one worker queue.
  topics = {
    order-events    = module.orders_queue.name
    shipment-events = module.shipments_queue.name
  }
  worker_queues = {
    orders-worker    = module.orders_queue.id
    shipments-worker = module.shipments_queue.id
  }
}

resource "azurerm_resource_group" "messaging" {
  name     = "qfl-${var.env}-messaging"
  location = var.location
  tags     = local.tags
}

# Standard, because topics need it.
resource "azurerm_servicebus_namespace" "main" {
  name                = "qfl-${var.env}-bus-${local.sfx}"
  resource_group_name = azurerm_resource_group.messaging.name
  location            = azurerm_resource_group.messaging.location
  sku                 = "Standard"
  tags                = local.tags
}

module "orders_queue" {
  source  = "platform.example.com/quillfield/queue/azurerm"
  version = "1.2.0"

  name         = "orders-worker"
  namespace_id = azurerm_servicebus_namespace.main.id
}

module "shipments_queue" {
  source  = "platform.example.com/quillfield/queue/azurerm"
  version = "1.2.0"

  name               = "shipments-worker"
  namespace_id       = azurerm_servicebus_namespace.main.id
  max_delivery_count = 10
}

resource "azurerm_servicebus_topic" "this" {
  for_each = local.topics

  name         = each.key
  namespace_id = azurerm_servicebus_namespace.main.id
}

resource "azurerm_servicebus_subscription" "to_queue" {
  for_each = local.topics

  name               = "to-${each.value}"
  topic_id           = azurerm_servicebus_topic.this[each.key].id
  max_delivery_count = 10
  forward_to         = each.value
}

resource "azurerm_role_assignment" "handler_send" {
  for_each = local.worker_queues

  scope                = each.value
  role_definition_name = "Azure Service Bus Data Sender"
  principal_id         = local.identity.principal_ids["orders-handler"]
  principal_type       = "ServicePrincipal"
}
