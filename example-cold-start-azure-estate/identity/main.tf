data "azurerm_client_config" "current" {}

locals {
  tags = {
    team    = "security"
    service = "identity"
    env     = var.env
    demo    = "qfl-az"
  }

  subscription = "/subscriptions/${data.azurerm_client_config.current.subscription_id}"

  identities = toset(["orders-handler", "order-flow", "app-instance", "ci-release"])

  # Role assignments stay inside this root's own group.
  assignments = {
    orders-handler-access = {
      identity = "orders-handler"
      role     = "custom"
      custom   = "orders-handler-access"
    }
    app-instance-logs = {
      identity = "app-instance"
      role     = "custom"
      custom   = "log-writer"
    }
    order-flow-identity-operator = {
      identity = "order-flow"
      role     = "Managed Identity Operator"
    }
    ci-release-reader = {
      identity = "ci-release"
      role     = "Reader"
    }
  }
}

resource "azurerm_resource_group" "identity" {
  name     = "qfl-${var.env}-identity"
  location = var.location
  tags     = local.tags
}

resource "azurerm_user_assigned_identity" "this" {
  for_each = local.identities

  name                = "qfl-${var.env}-${each.key}"
  resource_group_name = azurerm_resource_group.identity.name
  location            = azurerm_resource_group.identity.location
  tags                = local.tags
}

# No role_definition_id: azurerm generates the GUID.
resource "azurerm_role_definition" "this" {
  for_each = {
    orders-handler-access = {
      description = "Send to the order queues, read the orders table, read the service's secrets"
      actions     = []
      data_actions = [
        "Microsoft.ServiceBus/namespaces/messages/send/action",
        "Microsoft.Storage/storageAccounts/tableServices/tables/entities/read",
        "Microsoft.KeyVault/vaults/secrets/getSecret/action",
      ]
    }
    log-writer = {
      description  = "Write to a Log Analytics workspace"
      actions      = ["Microsoft.OperationalInsights/workspaces/sharedKeys/action"]
      data_actions = []
    }
  }

  name        = "qfl-${var.env}-${each.key}"
  scope       = local.subscription
  description = each.value.description

  permissions {
    actions      = each.value.actions
    data_actions = each.value.data_actions
  }

  assignable_scopes = [local.subscription]
}

# No name: azurerm generates each assignment's GUID.
resource "azurerm_role_assignment" "this" {
  for_each = local.assignments

  scope                = azurerm_resource_group.identity.id
  principal_id         = azurerm_user_assigned_identity.this[each.value.identity].principal_id
  principal_type       = "ServicePrincipal"
  role_definition_id   = each.value.role == "custom" ? azurerm_role_definition.this[each.value.custom].role_definition_resource_id : null
  role_definition_name = each.value.role == "custom" ? null : each.value.role
}

# Azure refuses concurrent writes of federated credentials on one identity,
# so the second waits for the first.
resource "azurerm_federated_identity_credential" "ci_release_main" {
  name                      = "github-main"
  user_assigned_identity_id = azurerm_user_assigned_identity.this["ci-release"].id
  audience                  = ["api://AzureADTokenExchange"]
  issuer                    = "https://token.actions.githubusercontent.com"
  subject                   = "repo:quillfield/freight:ref:refs/heads/main"
}

resource "azurerm_federated_identity_credential" "ci_release_tags" {
  name                      = "github-release"
  user_assigned_identity_id = azurerm_user_assigned_identity.this["ci-release"].id
  audience                  = ["api://AzureADTokenExchange"]
  issuer                    = "https://token.actions.githubusercontent.com"
  subject                   = "repo:quillfield/freight:environment:release"

  depends_on = [azurerm_federated_identity_credential.ci_release_main]
}
