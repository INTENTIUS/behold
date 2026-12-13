output "service_account_emails" {
  value = { for key, account in google_service_account.this : key => account.email }
}

output "custom_role_ids" {
  value = {
    orders_handler_access = google_project_iam_custom_role.orders_handler_access.name
    settings_reader       = google_project_iam_custom_role.settings_reader.name
  }
}

output "project_number" {
  value = data.google_project.this.number
}
