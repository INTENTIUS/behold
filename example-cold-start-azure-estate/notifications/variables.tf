variable "location" {
  type    = string
  default = "eastus2"
}

# Each workspace set TF_CLI_ARGS_plan and TF_CLI_ARGS_apply to
# -var-file=<env>.tfvars, so the values below come from stage.tfvars or
# prod.tfvars.

variable "env" {
  type = string
}

variable "message_ttl" {
  type = string
}

variable "max_delivery_count" {
  type = number
}
