variable "location" {
  type    = string
  default = "eastus2"
}

# Set on the app-prod workspace.
variable "env" {
  type = string
}

# Set on the app-prod workspace. Sensitive.
variable "partner_api_token" {
  type      = string
  sensitive = true
}

# Set on the app-prod workspace: the public half of the key the orders API
# instances accept.
variable "ops_ssh_public_key" {
  type = string
}
