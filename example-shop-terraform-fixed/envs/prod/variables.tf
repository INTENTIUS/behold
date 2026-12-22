variable "region" {
  description = "The region every resource in this root is created in."
  type        = string
  default     = "us-east-1"
}

variable "name" {
  description = "Prefix for every resource this root names."
  type        = string
  default     = "shop-prod"
}

variable "vpc_cidr" {
  description = "The network the shop sits in."
  type        = string
  default     = "10.60.0.0/16"
}

variable "registry" {
  description = "The registry the service images are in."
  type        = string
  default     = "111122223333.dkr.ecr.us-east-1.amazonaws.com"
}

variable "webhook_url" {
  description = "Where both services post their events. The URL carries a credential."
  type        = string
  sensitive   = true
}
