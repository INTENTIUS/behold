variable "location" {
  type    = string
  default = "eastus2"
}

# Set on the network-prod workspace.
variable "env" {
  type = string
}

# Set on the network-prod workspace.
variable "vpc_cidr" {
  type = string
}
