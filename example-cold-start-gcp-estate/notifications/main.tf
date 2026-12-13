locals {
  name     = "qfl-${var.env}"
  channels = toset(["email", "sms", "push"])
}

resource "google_pubsub_topic" "outbox" {
  for_each = local.channels

  name                       = "${local.name}-notify-${each.key}"
  message_retention_duration = "${var.log_retention_days * 86400}s"
}

resource "google_parameter_manager_parameter" "daily_limit" {
  for_each = local.channels

  parameter_id = "${local.name}-notify-${each.key}-daily-limit"
  format       = "UNFORMATTED"
}

resource "google_parameter_manager_parameter_version" "daily_limit" {
  for_each = local.channels

  parameter            = google_parameter_manager_parameter.daily_limit[each.key].id
  parameter_version_id = "v1"
  parameter_data       = jsonencode({ daily_send_limit = var.daily_send_limit })
}
