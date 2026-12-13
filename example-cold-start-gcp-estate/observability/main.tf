locals {
  name     = "qfl-${var.env}"
  network  = data.terraform_remote_state.network.outputs
  identity = data.terraform_remote_state.identity.outputs

  apis = ["pubsub.googleapis.com", "monitoring.googleapis.com", "networkmanagement.googleapis.com"]

  alerts_publishers = {
    monitoring  = "serviceAccount:service-${local.identity.project_number}@gcp-sa-monitoring-notification.iam.gserviceaccount.com"
    errors-sink = google_logging_project_sink.errors_to_alerts.writer_identity
  }
}

resource "google_project_service" "this" {
  for_each = toset(local.apis)

  service            = each.key
  disable_on_destroy = false
}

# The project's own _Default bucket. It exists before this code and is never
# deleted, so destroying this resource only stops managing it.
resource "google_logging_project_bucket_config" "default" {
  project        = var.project
  location       = "global"
  bucket_id      = "_Default"
  retention_days = 30
}

resource "google_network_management_vpc_flow_logs_config" "private_a" {
  vpc_flow_logs_config_id = "${local.name}-private-a"
  location                = "global"
  subnet                  = "projects/${var.project}/regions/${var.region}/subnetworks/${local.name}-private-a"
  state                   = "ENABLED"
  aggregation_interval    = "INTERVAL_10_MIN"
  flow_sampling           = 0.5
  metadata                = "INCLUDE_ALL_METADATA"

  depends_on = [google_project_service.this]
}

resource "google_logging_metric" "rejected_ssh" {
  name   = "${local.name}-rejected-ssh"
  filter = "resource.type=\"gce_subnetwork\" AND jsonPayload.rule_details.reference:\"/firewall:${local.name}-deny-public-ssh\""

  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
    unit        = "1"
  }
}

resource "google_pubsub_topic" "alerts" {
  name = "${local.name}-alerts"

  depends_on = [google_project_service.this]
}

resource "google_pubsub_topic_iam_member" "alerts_publishers" {
  for_each = local.alerts_publishers

  topic  = google_pubsub_topic.alerts.name
  role   = "roles/pubsub.publisher"
  member = each.value

  depends_on = [google_monitoring_notification_channel.alerts]
}

resource "google_monitoring_notification_channel" "alerts" {
  display_name = "${local.name} alerts"
  type         = "pubsub"

  labels = {
    topic = google_pubsub_topic.alerts.id
  }

  depends_on = [google_project_service.this]
}

resource "google_monitoring_alert_policy" "rejected_ssh" {
  display_name = "${local.name} rejected ssh"
  combiner     = "OR"

  conditions {
    display_name = "rejected ssh above zero"

    condition_threshold {
      filter          = "metric.type=\"logging.googleapis.com/user/${google_logging_metric.rejected_ssh.name}\" AND resource.type=\"gce_subnetwork\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "300s"

      aggregations {
        alignment_period   = "60s"
        per_series_aligner = "ALIGN_SUM"
      }
    }
  }

  notification_channels = [google_monitoring_notification_channel.alerts.name]
}

resource "google_logging_project_sink" "errors_to_alerts" {
  name                   = "${local.name}-errors-to-alerts"
  destination            = "pubsub.googleapis.com/${google_pubsub_topic.alerts.id}"
  filter                 = "severity>=ERROR"
  unique_writer_identity = true
}
