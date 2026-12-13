output "function_name" {
  value = google_cloudfunctions2_function.orders_handler.name
}

output "uploads_bucket" {
  value = google_storage_bucket.uploads.name
}

output "workflow_name" {
  value = google_workflows_workflow.order_flow.name
}
