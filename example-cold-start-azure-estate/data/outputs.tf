output "resource_group_name" {
  value = azurerm_resource_group.data.name
}

output "storage_account_id" {
  value = azurerm_storage_account.lake.id
}

output "storage_account_name" {
  value = azurerm_storage_account.lake.name
}

output "container_ids" {
  value = { for key, container in azurerm_storage_container.this : key => container.id }
}

output "orders_table" {
  value = azurerm_storage_table.orders.name
}
