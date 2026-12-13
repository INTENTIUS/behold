output "topic_arns" {
  value = { for key, topic in aws_sns_topic.this : key => topic.arn }
}

output "orders_queue_url" {
  value = module.orders_queue.url
}

output "orders_queue_arn" {
  value = module.orders_queue.arn
}

output "dead_letter_arns" {
  value = {
    orders    = module.orders_queue.dead_letter_arn
    shipments = module.shipments_queue.dead_letter_arn
  }
}
