output "outbox_topic_names" {
  value = { for key, topic in google_pubsub_topic.outbox : key => topic.name }
}
