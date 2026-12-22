output "vpc_id" {
  description = "The network the shop sits in."
  value       = aws_vpc.main.id
}

output "queue_urls" {
  description = "One work queue per service."
  value       = [module.checkout.queue_url, module.catalog.queue_url]
}
