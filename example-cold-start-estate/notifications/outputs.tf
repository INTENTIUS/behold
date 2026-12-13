output "outbox_urls" {
  value = { for channel, queue in aws_sqs_queue.outbox : channel => queue.url }
}
