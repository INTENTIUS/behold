locals {
  name     = "qfl-${var.env}"
  identity = data.terraform_remote_state.identity.outputs
  accounts = local.identity.service_account_emails

  apis = ["bigquery.googleapis.com", "firestore.googleapis.com"]

  buckets = {
    raw     = { versioned = true }
    curated = { versioned = true }
    exports = { versioned = false }
  }
}

resource "google_project_service" "this" {
  for_each = toset(local.apis)

  service            = each.key
  disable_on_destroy = false
}

resource "google_storage_bucket" "this" {
  for_each = local.buckets

  name                        = "${local.name}-${each.key}-${var.project}"
  location                    = "US-CENTRAL1"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"
  force_destroy               = each.key == "exports"

  versioning {
    enabled = each.value.versioned
  }

  # Raw objects expire after 30 days, their old versions after 7.
  dynamic "lifecycle_rule" {
    for_each = each.key == "raw" ? [1] : []

    content {
      condition {
        age = 30
      }
      action {
        type = "Delete"
      }
    }
  }

  dynamic "lifecycle_rule" {
    for_each = each.key == "raw" ? [1] : []

    content {
      condition {
        days_since_noncurrent_time = 7
      }
      action {
        type = "Delete"
      }
    }
  }
}

resource "google_storage_bucket_iam_member" "curated_reader" {
  bucket = google_storage_bucket.this["curated"].name
  role   = "roles/storage.objectViewer"
  member = "serviceAccount:${local.accounts["orders-handler"]}"
}

# The whole policy of the exports bucket, not one role of it. It also names
# the project's owners, which the bucket's own default policy did. A policy
# without them locks every project owner out of the bucket, the one applying
# this included.
data "google_iam_policy" "exports" {
  binding {
    role    = "roles/storage.legacyBucketOwner"
    members = ["projectOwner:${var.project}"]
  }

  binding {
    role    = "roles/storage.objectCreator"
    members = ["serviceAccount:${local.accounts["builder"]}"]
  }

  binding {
    role    = "roles/storage.objectViewer"
    members = ["serviceAccount:${local.accounts["orders-handler"]}"]
  }
}

resource "google_storage_bucket_iam_policy" "exports" {
  bucket      = google_storage_bucket.this["exports"].name
  policy_data = data.google_iam_policy.exports.policy_data
}

resource "google_firestore_database" "orders" {
  name                    = "${local.name}-orders"
  location_id             = var.region
  type                    = "FIRESTORE_NATIVE"
  deletion_policy         = "DELETE"
  delete_protection_state = "DELETE_PROTECTION_DISABLED"

  depends_on = [google_project_service.this]
}

resource "google_bigquery_dataset" "curated" {
  dataset_id                 = "qfl_${var.env}_curated"
  location                   = var.region
  delete_contents_on_destroy = true

  depends_on = [google_project_service.this]
}

resource "google_bigquery_table" "orders_daily" {
  dataset_id          = google_bigquery_dataset.curated.dataset_id
  table_id            = "orders_daily"
  deletion_protection = false

  schema = jsonencode([
    { name = "day", type = "DATE", mode = "REQUIRED" },
    { name = "orders", type = "INTEGER", mode = "REQUIRED" },
  ])
}
