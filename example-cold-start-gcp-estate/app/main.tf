locals {
  name      = "qfl-${var.env}"
  network   = data.terraform_remote_state.network.outputs
  identity  = data.terraform_remote_state.identity.outputs
  data      = data.terraform_remote_state.data.outputs
  messaging = data.terraform_remote_state.messaging.outputs
  accounts  = local.identity.service_account_emails

  apis = [
    "cloudfunctions.googleapis.com",
    "cloudbuild.googleapis.com",
    "run.googleapis.com",
    "eventarc.googleapis.com",
    "artifactregistry.googleapis.com",
    "workflows.googleapis.com",
    "secretmanager.googleapis.com",
    "parametermanager.googleapis.com",
  ]

  # Plain settings the service reads at start, one parameter each.
  settings = [
    { key = "orders-db", value = local.data.orders_database_name },
    { key = "orders-topic", value = local.messaging.topic_names["order-events"] },
  ]
}

resource "google_project_service" "this" {
  for_each = toset(local.apis)

  service            = each.key
  disable_on_destroy = false
}

# The orders handler.

data "archive_file" "handler" {
  type        = "zip"
  source_file = "${path.module}/src/main.py"
  output_path = "${path.module}/build/handler.zip"
}

resource "google_storage_bucket" "function_source" {
  name                        = "${local.name}-fn-source-${var.project}"
  location                    = "US-CENTRAL1"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = true
}

resource "google_storage_bucket_object" "handler" {
  name   = "handler-${data.archive_file.handler.output_md5}.zip"
  bucket = google_storage_bucket.function_source.name
  source = data.archive_file.handler.output_path
}

resource "google_cloudfunctions2_function" "orders_handler" {
  name     = "${local.name}-orders-handler"
  location = var.region

  build_config {
    runtime         = "python313"
    entry_point     = "handle"
    service_account = "projects/${var.project}/serviceAccounts/${local.accounts["builder"]}"

    source {
      storage_source {
        bucket = google_storage_bucket.function_source.name
        object = google_storage_bucket_object.handler.name
      }
    }
  }

  service_config {
    min_instance_count    = 0
    max_instance_count    = 1
    available_memory      = "256M"
    timeout_seconds       = 60
    service_account_email = local.accounts["orders-handler"]

    environment_variables = {
      ORDERS_DB       = local.data.orders_database_name
      SETTINGS_PREFIX = "${local.name}-orders-"
      CURATED_BUCKET  = local.data.bucket_names["curated"]
      UPLOADS_BUCKET  = google_storage_bucket.uploads.name
    }
  }

  event_trigger {
    trigger_region        = var.region
    event_type            = "google.cloud.pubsub.topic.v1.messagePublished"
    pubsub_topic          = local.messaging.topic_ids["order-events"]
    retry_policy          = "RETRY_POLICY_DO_NOT_RETRY"
    service_account_email = local.accounts["order-events"]
  }

  depends_on = [google_project_service.this]
}

# The function runs as a Cloud Run service of the same name. Invoking it needs
# a grant on that service, which this code never declares.
resource "google_cloud_run_v2_service_iam_member" "invoker" {
  for_each = toset(["order-events", "order-flow"])

  location = var.region
  name     = google_cloudfunctions2_function.orders_handler.service_config[0].service
  role     = "roles/run.invoker"
  member   = "serviceAccount:${local.accounts[each.key]}"
}

# The order workflow.

resource "google_workflows_workflow" "order_flow" {
  name                = "${local.name}-order-flow"
  region              = var.region
  service_account     = local.accounts["order-flow"]
  deletion_protection = false

  source_contents = <<-YAML
    main:
      params: [order]
      steps:
        - accept:
            assign:
              - accepted: true
        - handle:
            call: http.post
            args:
              url: ${google_cloudfunctions2_function.orders_handler.service_config[0].uri}
              auth:
                type: OIDC
              body: $${order}
            result: handled
        - done:
            return: $${handled}
  YAML

  depends_on = [google_project_service.this]
}

# Settings.

resource "google_parameter_manager_parameter" "setting" {
  count = length(local.settings)

  parameter_id = "${local.name}-${local.settings[count.index].key}"
  format       = "UNFORMATTED"

  depends_on = [google_project_service.this]
}

resource "google_parameter_manager_parameter_version" "setting" {
  count = length(local.settings)

  parameter            = google_parameter_manager_parameter.setting[count.index].id
  parameter_version_id = "v1"
  parameter_data       = local.settings[count.index].value
}

# Secrets. The partner token is a workspace variable. The webhook secret is
# generated here once and handed to partners; only the state remembers it.

resource "google_secret_manager_secret" "partner_api_token" {
  secret_id = "${local.name}-orders-partner-api-token"

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.this]
}

resource "google_secret_manager_secret_version" "partner_api_token" {
  secret      = google_secret_manager_secret.partner_api_token.id
  secret_data = var.partner_api_token
}

resource "random_password" "webhook_signing" {
  length  = 48
  special = false
}

resource "google_secret_manager_secret" "webhook_signing" {
  secret_id = "${local.name}-orders-webhook-signing"

  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }

  depends_on = [google_project_service.this]
}

resource "google_secret_manager_secret_version" "webhook_signing" {
  secret      = google_secret_manager_secret.webhook_signing.id
  secret_data = random_password.webhook_signing.result
}

# Uploads.

resource "random_id" "uploads_suffix" {
  byte_length = 4
}

resource "google_storage_bucket" "uploads" {
  name                        = "${local.name}-orders-uploads-${random_id.uploads_suffix.hex}"
  location                    = "US-CENTRAL1"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
}

# The orders API image repository and its instances' template.

resource "google_artifact_registry_repository" "orders_api" {
  repository_id = "${local.name}-orders-api"
  location      = var.region
  format        = "DOCKER"

  docker_config {
    immutable_tags = true
  }

  cleanup_policies {
    id     = "keep-recent"
    action = "KEEP"

    most_recent_versions {
      keep_count = 10
    }
  }

  depends_on = [google_project_service.this]
}

data "google_compute_image" "debian" {
  family  = "debian-12"
  project = "debian-cloud"
}

# Instance templates cannot change, so the name is a prefix and the provider
# adds a suffix.
resource "google_compute_instance_template" "orders_api" {
  name_prefix  = "${local.name}-orders-api-"
  machine_type = "e2-micro"
  tags         = ["qfl-private", "qfl-orders-api"]

  labels = {
    service = "orders-api"
    env     = var.env
    demo    = "qfl-gcp"
  }

  disk {
    source_image = data.google_compute_image.debian.self_link
    auto_delete  = true
    boot         = true
  }

  network_interface {
    subnetwork = local.network.private_subnet_ids["a"]
  }

  service_account {
    email  = local.accounts["app-instance"]
    scopes = ["cloud-platform"]
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "google_compute_firewall" "orders_api_from_internal" {
  name      = "${local.name}-orders-api-from-internal"
  network   = local.network.network_id
  direction = "INGRESS"

  source_tags = [local.network.internal_tag]
  target_tags = ["qfl-orders-api"]

  allow {
    protocol = "tcp"
    ports    = ["8080"]
  }
}
