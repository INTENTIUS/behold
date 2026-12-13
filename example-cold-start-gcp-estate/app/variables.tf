variable "region" {
  type    = string
  default = "us-central1"
}

# Set on the app-prod workspace.
variable "project" {
  type = string
}

# Set on the app-prod workspace.
variable "env" {
  type = string
}

# Set on the app-prod workspace as a sensitive variable.
variable "partner_api_token" {
  type      = string
  sensitive = true
}
