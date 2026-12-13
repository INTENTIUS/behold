output "topic_ids" {
  value = { for key, topic in google_pubsub_topic.this : key => topic.id }
}

output "topic_names" {
  value = { for key, topic in google_pubsub_topic.this : key => topic.name }
}

output "orders_subscription_name" {
  value = module.orders_queue.subscription_name
}

output "dead_letter_topic_names" {
  value = {
    orders    = module.orders_queue.dead_letter_topic_name
    shipments = module.shipments_queue.dead_letter_topic_name
  }
}
