output "resource_group_name" {
  value = azurerm_resource_group.network.name
}

output "vnet_id" {
  value = azurerm_virtual_network.main.id
}

output "vnet_name" {
  value = azurerm_virtual_network.main.name
}

output "vnet_cidr" {
  value = var.vpc_cidr
}

output "subnet_ids" {
  value = merge(module.edge_subnets.subnet_ids, module.private_subnets.subnet_ids)
}

output "blob_dns_zone_id" {
  value = azurerm_private_dns_zone.blob.id
}
