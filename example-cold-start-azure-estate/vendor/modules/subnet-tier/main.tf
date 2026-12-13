# Vendored copy of platform.example.com/quillfield/subnet-tier/azurerm 1.4.0.
# The network root is applied before anything else, so it does not read
# modules from the platform's registry.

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

variable "resource_group_name" {
  type = string
}

variable "location" {
  type = string
}

variable "virtual_network_name" {
  type = string
}

variable "subnets" {
  type = map(object({
    cidr = string
  }))
}

variable "service_endpoints" {
  type    = list(string)
  default = []
}

variable "bgp_route_propagation_enabled" {
  type    = bool
  default = true
}

variable "tags" {
  type    = map(string)
  default = {}
}

resource "azurerm_subnet" "this" {
  for_each = var.subnets

  name                 = each.key
  resource_group_name  = var.resource_group_name
  virtual_network_name = var.virtual_network_name
  address_prefixes     = [each.value.cidr]

  dynamic "service_endpoint" {
    for_each = var.service_endpoints

    content {
      service = service_endpoint.value
    }
  }
}

resource "azurerm_route_table" "this" {
  name                          = "${var.name}-rt"
  resource_group_name           = var.resource_group_name
  location                      = var.location
  bgp_route_propagation_enabled = var.bgp_route_propagation_enabled
  tags                          = var.tags
}

resource "azurerm_subnet_route_table_association" "this" {
  for_each = azurerm_subnet.this

  subnet_id      = each.value.id
  route_table_id = azurerm_route_table.this.id
}

output "subnet_ids" {
  value = { for key, subnet in azurerm_subnet.this : key => subnet.id }
}

output "route_table_id" {
  value = azurerm_route_table.this.id
}
