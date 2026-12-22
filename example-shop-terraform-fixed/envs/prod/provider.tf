provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Estate      = "shop"
      Environment = "prod"
    }
  }
}
