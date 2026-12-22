variable "name" {
  type = string
}

variable "subnet_ids" {
  type = list(string)
}

variable "security_group_ids" {
  type = list(string)
}

variable "image" {
  description = "The container image the task runs."
  type        = string
}

variable "data_bucket" {
  description = "The bucket the service reads and writes."
  type        = string
}

variable "boundary_arn" {
  description = "The platform root's permissions boundary."
  type        = string
}

variable "kms_key_arn" {
  description = "The platform key, for the log group and the dead-letter queue."
  type        = string
}

variable "queue_kms_key_arn" {
  description = "The key for the work queue. Without one the queue is not encrypted."
  type        = string
  default     = null
}

variable "webhook_url" {
  description = "Where the service posts its events. The URL carries a credential."
  type        = string
  sensitive   = true
}
