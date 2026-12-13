variable "region" {
  type    = string
  default = "us-east-2"
}

# Set on the network-prod workspace.
variable "env" {
  type = string
}

# Set on the network-prod workspace.
variable "vpc_cidr" {
  type = string
}
