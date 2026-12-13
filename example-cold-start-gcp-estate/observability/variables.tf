variable "region" {
  type    = string
  default = "us-central1"
}

# Set on the observability-prod workspace.
variable "project" {
  type = string
}

# Set on the observability-prod workspace.
variable "env" {
  type = string
}
