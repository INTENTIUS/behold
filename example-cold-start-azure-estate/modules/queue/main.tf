# Published to the hosted platform's private registry as
# platform.example.com/quillfield/queue/azurerm. Roots use the published
# version, not this directory.

terraform {
  required_providers {
    azurerm = {
      source = "hashicorp/azurerm"
    }
  }
}

variable "name" {
  type = string
}

variable "namespace_id" {
  type = string
}

variable "max_delivery_count" {
  type    = number
  default = 5
}

variable "lock_duration" {
  type    = string
  default = "PT1M"
}

resource "azurerm_servicebus_queue" "parking" {
  name         = "${var.name}-parking"
  namespace_id = var.namespace_id

  default_message_ttl = "P14D"
}

resource "azurerm_servicebus_queue" "main" {
  name         = var.name
  namespace_id = var.namespace_id

  lock_duration                     = var.lock_duration
  max_delivery_count                = var.max_delivery_count
  forward_dead_lettered_messages_to = azurerm_servicebus_queue.parking.name
}

output "id" {
  value = azurerm_servicebus_queue.main.id
}

output "name" {
  value = azurerm_servicebus_queue.main.name
}

output "parking_id" {
  value = azurerm_servicebus_queue.parking.id
}
