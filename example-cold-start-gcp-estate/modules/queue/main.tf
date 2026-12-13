# Published to the hosted platform's private registry as
# platform.example.com/quillfield/queue/google. Roots use the published
# version, not this directory.

terraform {
  required_providers {
    google = {
      source = "hashicorp/google"
    }
  }
}

variable "name" {
  type = string
}

# The topic the queue's subscription reads, as projects/<project>/topics/<name>.
variable "topic" {
  type = string
}

variable "ack_deadline_seconds" {
  type    = number
  default = 60
}

variable "max_delivery_attempts" {
  type    = number
  default = 5
}

data "google_project" "this" {}

locals {
  pubsub_agent = "serviceAccount:service-${data.google_project.this.number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}

resource "google_pubsub_topic" "dead_letter" {
  name = "${var.name}-dlq"
}

# Keeps what the queue gave up on for 14 days.
resource "google_pubsub_subscription" "dead_letter" {
  name                       = "${var.name}-dlq"
  topic                      = google_pubsub_topic.dead_letter.id
  message_retention_duration = "1209600s"

  expiration_policy {
    ttl = ""
  }
}

resource "google_pubsub_subscription" "main" {
  name                 = var.name
  topic                = var.topic
  ack_deadline_seconds = var.ack_deadline_seconds

  expiration_policy {
    ttl = ""
  }

  dead_letter_policy {
    dead_letter_topic     = google_pubsub_topic.dead_letter.id
    max_delivery_attempts = var.max_delivery_attempts
  }
}

# Dead-lettering runs as the Pub/Sub service agent.
resource "google_pubsub_topic_iam_member" "dead_letter_publisher" {
  topic  = google_pubsub_topic.dead_letter.name
  role   = "roles/pubsub.publisher"
  member = local.pubsub_agent
}

resource "google_pubsub_subscription_iam_member" "forwarder" {
  subscription = google_pubsub_subscription.main.name
  role         = "roles/pubsub.subscriber"
  member       = local.pubsub_agent
}

output "subscription_name" {
  value = google_pubsub_subscription.main.name
}

output "dead_letter_topic_name" {
  value = google_pubsub_topic.dead_letter.name
}
