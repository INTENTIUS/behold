output "resource_group_name" {
  value = azurerm_resource_group.identity.name
}

output "identity_ids" {
  value = { for key, id in azurerm_user_assigned_identity.this : key => id.id }
}

output "principal_ids" {
  value = { for key, id in azurerm_user_assigned_identity.this : key => id.principal_id }
}

output "client_ids" {
  value = { for key, id in azurerm_user_assigned_identity.this : key => id.client_id }
}
