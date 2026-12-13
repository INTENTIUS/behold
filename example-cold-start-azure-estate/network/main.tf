locals {
  tags = {
    team    = "platform"
    service = "network"
    env     = var.env
    demo    = "qfl-az"
  }

  # The group keeps the mixed case it was given in the portal.
  group = "Quillfield-Prod-Network"
}

resource "azurerm_resource_group" "network" {
  name     = local.group
  location = var.location
  tags     = local.tags
}

resource "azurerm_virtual_network" "main" {
  name                = "qfl-${var.env}-vnet"
  resource_group_name = azurerm_resource_group.network.name
  location            = azurerm_resource_group.network.location
  address_space       = [var.vpc_cidr]
  tags                = local.tags
}

# Subnets that face the internet.
module "edge_subnets" {
  source = "../vendor/modules/subnet-tier"

  name                 = "qfl-${var.env}-edge"
  resource_group_name  = azurerm_resource_group.network.name
  location             = azurerm_resource_group.network.location
  virtual_network_name = azurerm_virtual_network.main.name
  subnets = {
    web     = { cidr = cidrsubnet(var.vpc_cidr, 8, 0) }
    ingress = { cidr = cidrsubnet(var.vpc_cidr, 8, 1) }
  }
  tags = local.tags
}

# Subnets for the services, with the storage service endpoint and no route
# propagation.
module "private_subnets" {
  source = "../vendor/modules/subnet-tier"

  name                 = "qfl-${var.env}-private"
  resource_group_name  = azurerm_resource_group.network.name
  location             = azurerm_resource_group.network.location
  virtual_network_name = azurerm_virtual_network.main.name
  subnets = {
    apps = { cidr = cidrsubnet(var.vpc_cidr, 8, 10) }
    data = { cidr = cidrsubnet(var.vpc_cidr, 8, 11) }
  }
  service_endpoints             = ["Microsoft.Storage"]
  bgp_route_propagation_enabled = false
  tags                          = local.tags
}

resource "azurerm_network_security_group" "internal" {
  name                = "qfl-${var.env}-internal"
  resource_group_name = azurerm_resource_group.network.name
  location            = azurerm_resource_group.network.location
  tags                = local.tags
}

resource "azurerm_network_security_rule" "internal" {
  for_each = {
    allow-vnet-inbound = {
      priority = 100
      access   = "Allow"
      source   = "VirtualNetwork"
    }
    deny-internet-inbound = {
      priority = 4000
      access   = "Deny"
      source   = "Internet"
    }
  }

  name                        = each.key
  resource_group_name         = azurerm_resource_group.network.name
  network_security_group_name = azurerm_network_security_group.internal.name
  priority                    = each.value.priority
  direction                   = "Inbound"
  access                      = each.value.access
  protocol                    = "*"
  source_port_range           = "*"
  destination_port_range      = "*"
  source_address_prefix       = each.value.source
  destination_address_prefix  = "*"
}

# Only the data subnet. The apps subnet's group belongs to the app root.
resource "azurerm_subnet_network_security_group_association" "data" {
  subnet_id                 = module.private_subnets.subnet_ids["data"]
  network_security_group_id = azurerm_network_security_group.internal.id
}

resource "azurerm_private_dns_zone" "blob" {
  name                = "privatelink.blob.core.windows.net"
  resource_group_name = azurerm_resource_group.network.name
  tags                = local.tags
}

resource "azurerm_private_dns_zone_virtual_network_link" "blob" {
  name                = "qfl-${var.env}-vnet-link"
  private_dns_zone_id = azurerm_private_dns_zone.blob.id
  virtual_network_id  = azurerm_virtual_network.main.id
  tags                = local.tags
}
