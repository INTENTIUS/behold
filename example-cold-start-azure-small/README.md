# Small cold-start estate on Azure

One Terraform root, ten Azure resources in one resource group, no modules and
no variables. Its `cloud` block points at a hosted platform that no longer
answers, so the state is gone and the resources are live.

| Address | What it is | Import id ends with |
| --- | --- | --- |
| `azurerm_resource_group.main` | group `cs1-rg` | `/resourceGroups/cs1-rg` |
| `azurerm_storage_account.data` | `cs1<sfx>data`, StorageV2 LRS, blob versioning on | `Microsoft.Storage/storageAccounts/cs1<sfx>data` |
| `azurerm_storage_container.data` | private container `data` | `.../blobServices/default/containers/data` |
| `azurerm_servicebus_namespace.main` | `cs1-<sfx>-bus`, Basic | `Microsoft.ServiceBus/namespaces/cs1-<sfx>-bus` |
| `azurerm_servicebus_queue.dead` | dead-letter queue `jobs-dead` | `.../queues/jobs-dead` |
| `azurerm_servicebus_queue.jobs` | work queue `jobs`, dead letters forwarded to `jobs-dead` | `.../queues/jobs` |
| `azurerm_eventgrid_topic.events` | topic `cs1-events` | `Microsoft.EventGrid/topics/cs1-events` |
| `azurerm_log_analytics_workspace.app` | `cs1-app`, PerGB2018, 30 days | `Microsoft.OperationalInsights/workspaces/cs1-app` |
| `azurerm_user_assigned_identity.worker` | identity `cs1-worker` | `Microsoft.ManagedIdentity/userAssignedIdentities/cs1-worker` |
| `azurerm_role_assignment.worker_jobs` | Service Bus Data Receiver on the `jobs` queue for the worker; no `name`, so azurerm picks a GUID | `<queue id>/providers/Microsoft.Authorization/roleAssignments/<guid>` |

`<sfx>` is the first six hex digits of the SHA-1 of the subscription id, so
the three globally unique names differ per subscription. Everything is named
`cs1-*` (or `cs1<sfx>data`) and tagged `demo = "cs1"` where Azure allows a
tag, in eastus2. The container, the queues and the role assignment take no
tags. azurerm 5.10.0 has no `default_tags`, so each resource carries
`local.tags`.

The subscription comes from `ARM_SUBSCRIPTION_ID`; no id is in the code.

## Run it

```
bash setup.sh --subscription <guid> [--keep-state <dir>]
bash teardown.sh --subscription <guid>
```

`setup.sh` refuses unless `--subscription` equals the subscription `az
account show` reports and the `resource-graph` extension is installed, and
refuses while a `cs1-*` group, a `demo=cs1` resource or a soft-deleted
`cs1-*` workspace exists. It registers `Microsoft.Storage`,
`Microsoft.ServiceBus`, `Microsoft.EventGrid` and
`Microsoft.OperationalInsights` if they are not registered and waits for
each. Then it applies the root from a temporary copy with a local backend,
signed in through `az`, and lists what exists. The estate folder stays
stateless.

`teardown.sh` deletes the role assignment, force-deletes the workspace (a
plain delete keeps it soft-deleted for 14 days, holding the name), then
deletes `cs1-rg` and waits. It acts only on a group that has both the `cs1-`
prefix and the `demo=cs1` tag, lists what it removed, and exits 1 naming
whatever remains: a group, a tagged resource, a soft-deleted workspace or a
role assignment under `cs1-rg`. Registered providers stay registered, and
`NetworkWatcherRG` is not touched.

Tools: az (with `az extension add --name resource-graph`) and terraform on
the path, and a principal that can create role assignments (Owner).

## Answer key

`setup.sh` copies the throwaway state to `<dir>/small.tfstate`; without
`--keep-state` the directory is `${TMPDIR:-/tmp}/cs1-azure-key`. It never
lands inside this folder. The state holds the storage account's access keys,
so keep it out of version control.

With the key as state, `terraform plan` in a copy of this folder (backend
overridden to a local file, `ARM_SUBSCRIPTION_ID` set) shows no changes.

## Cost

A few cents for a run that lasts an hour. Idle, the Basic namespace, topic,
identity and empty storage account cost almost nothing, and the workspace
bills only for data ingested.
