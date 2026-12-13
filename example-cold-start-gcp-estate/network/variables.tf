variable "region" {
  type    = string
  default = "us-central1"
}

# Set on the network-prod workspace.
variable "project" {
  type = string
}

# Set on the network-prod workspace.
variable "env" {
  type = string
}

# Set on the network-prod workspace.
variable "vpc_cidr" {
  type = string
}
