data "google_project" "this" {}

locals {
  name = "qfl-${var.env}"

  apis = ["iam.googleapis.com", "iamcredentials.googleapis.com"]

  accounts = {
    orders-handler = "Runs the orders function"
    order-flow     = "Runs the order workflow"
    order-events   = "Delivers order events to the function"
    app-instance   = "Runs the orders API instances"
    builder        = "Builds the orders function"
  }

  member = { for key, account in google_service_account.this : key => "serviceAccount:${account.email}" }
}

# Service accounts stay soft-deleted for 30 days, so a second stand-up would
# collide on the id. A short suffix, kept in the state, keeps ids apart.
resource "random_id" "account_suffix" {
  byte_length = 2
}

resource "google_project_service" "this" {
  for_each = toset(local.apis)

  service            = each.key
  disable_on_destroy = false
}

resource "google_service_account" "this" {
  for_each = local.accounts

  account_id   = "${local.name}-${each.key}-${random_id.account_suffix.hex}"
  display_name = "qfl ${each.key}"
  description  = each.value

  depends_on = [google_project_service.this]
}

resource "google_project_iam_custom_role" "orders_handler_access" {
  role_id     = "qfl_${var.env}_orders_handler_access"
  title       = "qfl orders handler access"
  description = "Read and write orders, publish order events"
  permissions = [
    "datastore.entities.create",
    "datastore.entities.delete",
    "datastore.entities.get",
    "datastore.entities.list",
    "datastore.entities.update",
    "pubsub.topics.publish",
  ]

  depends_on = [google_project_service.this]
}

resource "google_project_iam_custom_role" "settings_reader" {
  role_id     = "qfl_${var.env}_settings_reader"
  title       = "qfl settings reader"
  description = "Render parameters, read secrets"
  permissions = [
    "parametermanager.parameterVersions.render",
    "secretmanager.versions.access",
  ]

  depends_on = [google_project_service.this]
}

locals {
  project_members = {
    "orders-handler-access" = { role = google_project_iam_custom_role.orders_handler_access.name, account = "orders-handler" }
    "orders-handler-logs"   = { role = "roles/logging.logWriter", account = "orders-handler" }
    "app-instance-logs"     = { role = "roles/logging.logWriter", account = "app-instance" }
    "order-events-receiver" = { role = "roles/eventarc.eventReceiver", account = "order-events" }
    "order-events-usage"    = { role = "roles/serviceusage.serviceUsageConsumer", account = "order-events" }
    "builder-builds"        = { role = "roles/cloudbuild.builds.builder", account = "builder" }
  }
}

# Additive: each adds one member to one role and removes nothing.
resource "google_project_iam_member" "this" {
  for_each = local.project_members

  project = var.project
  role    = each.value.role
  member  = local.member[each.value.account]
}

resource "google_project_iam_member" "order_flow_secrets" {
  project = var.project
  role    = "roles/secretmanager.secretAccessor"
  member  = local.member["order-flow"]

  condition {
    title       = "orders-secrets-only"
    description = "Only the orders secrets"
    expression  = "resource.name.startsWith(\"projects/${data.google_project.this.number}/secrets/${local.name}-orders-\")"
  }
}

# Authoritative for this one custom role only, which nobody else holds.
resource "google_project_iam_binding" "settings_readers" {
  project = var.project
  role    = google_project_iam_custom_role.settings_reader.name
  members = [local.member["orders-handler"], local.member["app-instance"]]
}

resource "google_service_account_iam_member" "events_act_as_handler" {
  service_account_id = google_service_account.this["orders-handler"].name
  role               = "roles/iam.serviceAccountUser"
  member             = local.member["order-events"]
}
