variable "region" {
  type    = string
  default = "us-central1"
}

# Set on both notifications workspaces.
variable "project" {
  type = string
}

# Each workspace set TF_CLI_ARGS_plan and TF_CLI_ARGS_apply to
# -var-file=<env>.tfvars, so the values below come from stage.tfvars or
# prod.tfvars.

variable "env" {
  type = string
}

variable "log_retention_days" {
  type = number
}

variable "daily_send_limit" {
  type = number
}
