output "resource_group_name" {
  value = azurerm_resource_group.observability.name
}

output "workspace_id" {
  value = azurerm_log_analytics_workspace.main.id
}

output "action_group_id" {
  value = azurerm_monitor_action_group.alerts.id
}
