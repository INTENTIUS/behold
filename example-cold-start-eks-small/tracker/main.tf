locals {
  cluster = data.terraform_remote_state.cluster.outputs

  labels = {
    "app.kubernetes.io/part-of"   = "quillfield"
    "quillfield.example.com/team" = "tracking"
    "demo"                        = "cse1"
  }

  app_labels = merge(local.labels, {
    "app.kubernetes.io/name" = "tracker-api"
  })

  # A public image of a few hundred kilobytes.
  image = "registry.k8s.io/pause:3.10"
}

resource "kubernetes_namespace_v1" "tracker" {
  metadata {
    name   = local.cluster.namespace
    labels = local.labels
  }
}

# The workload's AWS identity: the role the cluster root made for this
# service account.
resource "kubernetes_service_account_v1" "api" {
  metadata {
    name      = local.cluster.service_account
    namespace = kubernetes_namespace_v1.tracker.metadata[0].name
    labels    = local.app_labels

    annotations = {
      "eks.amazonaws.com/role-arn" = local.cluster.tracker_role_arn
    }
  }
}

resource "kubernetes_config_map_v1" "settings" {
  metadata {
    name      = "tracker-settings"
    namespace = kubernetes_namespace_v1.tracker.metadata[0].name
    labels    = local.labels
  }

  data = {
    UPLOADS_BUCKET = local.cluster.uploads_bucket
    JOBS_QUEUE_URL = local.cluster.jobs_queue_url
    AWS_REGION     = "us-east-2"
  }
}

resource "kubernetes_secret_v1" "partner_token" {
  metadata {
    name      = "partner-token"
    namespace = kubernetes_namespace_v1.tracker.metadata[0].name
    labels    = local.labels
  }

  type = "Opaque"
  data = {
    token = var.partner_token
  }
}

resource "kubernetes_deployment_v1" "api" {
  metadata {
    name      = "tracker-api"
    namespace = kubernetes_namespace_v1.tracker.metadata[0].name
    labels    = local.app_labels
  }

  spec {
    replicas = 1

    selector {
      match_labels = {
        "app.kubernetes.io/name" = "tracker-api"
      }
    }

    template {
      metadata {
        labels = local.app_labels
      }

      spec {
        service_account_name = kubernetes_service_account_v1.api.metadata[0].name

        container {
          name  = "api"
          image = local.image

          env_from {
            config_map_ref {
              name = kubernetes_config_map_v1.settings.metadata[0].name
            }
          }
        }
      }
    }
  }
}

resource "kubernetes_service_v1" "api" {
  metadata {
    name      = "tracker-api"
    namespace = kubernetes_namespace_v1.tracker.metadata[0].name
    labels    = local.app_labels
  }

  spec {
    type = "ClusterIP"

    selector = {
      "app.kubernetes.io/name" = "tracker-api"
    }

    port {
      name        = "http"
      port        = 80
      target_port = 8080
    }
  }
}

resource "kubernetes_role_v1" "read_settings" {
  metadata {
    name      = "read-settings"
    namespace = kubernetes_namespace_v1.tracker.metadata[0].name
    labels    = local.labels
  }

  rule {
    api_groups     = [""]
    resources      = ["configmaps"]
    resource_names = [kubernetes_config_map_v1.settings.metadata[0].name]
    verbs          = ["get"]
  }

  rule {
    api_groups     = [""]
    resources      = ["secrets"]
    resource_names = [kubernetes_secret_v1.partner_token.metadata[0].name]
    verbs          = ["get"]
  }
}

resource "kubernetes_role_binding_v1" "api" {
  metadata {
    name      = "tracker-api"
    namespace = kubernetes_namespace_v1.tracker.metadata[0].name
    labels    = local.app_labels
  }

  role_ref {
    api_group = "rbac.authorization.k8s.io"
    kind      = "Role"
    name      = kubernetes_role_v1.read_settings.metadata[0].name
  }

  subject {
    kind      = "ServiceAccount"
    name      = kubernetes_service_account_v1.api.metadata[0].name
    namespace = kubernetes_namespace_v1.tracker.metadata[0].name
  }
}
