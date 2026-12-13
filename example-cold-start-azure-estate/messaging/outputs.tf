output "resource_group_name" {
  value = azurerm_resource_group.messaging.name
}

output "namespace_id" {
  value = azurerm_servicebus_namespace.main.id
}

output "namespace_name" {
  value = azurerm_servicebus_namespace.main.name
}

output "topic_ids" {
  value = { for key, topic in azurerm_servicebus_topic.this : key => topic.id }
}

output "orders_queue_name" {
  value = module.orders_queue.name
}
