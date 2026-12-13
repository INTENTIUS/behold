output "orders_handler_arn" {
  value = aws_lambda_function.orders_handler.arn
}

output "order_flow_arn" {
  value = aws_sfn_state_machine.order_flow.arn
}

output "orders_api_repository_url" {
  value = aws_ecr_repository.orders_api.repository_url
}

output "uploads_bucket" {
  value = aws_s3_bucket.uploads.id
}
