output "orders_handler_id" {
  value = azurerm_function_app_flex_consumption.orders_handler.id
}

output "order_flow_id" {
  value = azurerm_logic_app_workflow.order_flow.id
}

output "orders_api_login_server" {
  value = azurerm_container_registry.orders_api.login_server
}

output "uploads_account" {
  value = azurerm_storage_account.uploads.name
}
