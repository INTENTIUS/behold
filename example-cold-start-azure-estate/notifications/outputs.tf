output "outbox_ids" {
  value = { for channel, queue in azurerm_servicebus_queue.outbox : channel => queue.id }
}

output "sender_connection_strings" {
  value     = { for channel, rule in azurerm_servicebus_queue_authorization_rule.sender : channel => rule.primary_connection_string }
  sensitive = true
}
