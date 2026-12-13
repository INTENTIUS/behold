locals {
  name     = "qfl-${var.env}"
  identity = data.terraform_remote_state.identity.outputs
}

resource "google_project_service" "this" {
  service            = "pubsub.googleapis.com"
  disable_on_destroy = false
}

resource "google_pubsub_topic" "this" {
  for_each = toset(["order-events", "shipment-events"])

  name = "${local.name}-${each.key}"

  depends_on = [google_project_service.this]
}

module "orders_queue" {
  source  = "platform.example.com/quillfield/queue/google"
  version = "1.2.0"

  name  = "${local.name}-orders-worker"
  topic = google_pubsub_topic.this["order-events"].id
}

module "shipments_queue" {
  source  = "platform.example.com/quillfield/queue/google"
  version = "1.2.0"

  name                 = "${local.name}-shipments-worker"
  topic                = google_pubsub_topic.this["shipment-events"].id
  ack_deadline_seconds = 120
}

resource "google_pubsub_topic_iam_member" "handler_publisher" {
  for_each = google_pubsub_topic.this

  topic  = each.value.name
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:${local.identity.service_account_emails["orders-handler"]}"
}
