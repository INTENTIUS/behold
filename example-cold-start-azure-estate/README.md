# Quillfield's Terraform, on Azure

Quillfield is a small freight company. This is its infrastructure repository.
Seven teams each own one root. Every root ran on the hosted platform through
a `cloud` block. The platform held the state and some variable values. Roots
read each other's outputs through it.

Quillfield kept this repository and its Azure subscription. The platform is
gone. Everything below still runs in the subscription.

All of it is plain Terraform with the `hashicorp/azurerm` provider (5.10.0).
The app root also uses `hashicorp/archive` to zip its function. Two generated
values come from `hashicorp/random`. Everything runs in eastus2.

## Roots

| Root | Team | What it holds | Reads from |
|---|---|---|---|
| `network` | platform | The group `Quillfield-Prod-Network` (named in the portal era, mixed case), a virtual network, edge and private subnets with a route table each (from the vendored `subnet-tier` module), the internal network security group and its rules, the private DNS zone for blob storage and its link | nothing |
| `identity` | security | Four managed identities, two custom roles, four role assignments, two federated credentials for the CI | nothing |
| `data` | data | The lake storage account with raw, curated and exports containers, a lifecycle policy, the orders table, a private endpoint into the data subnet, a role assignment on the curated container and a `CanNotDelete` lock on the group | `identity`, `network` |
| `messaging` | integrations | A Standard Service Bus namespace, order and shipment topics each forwarding to a worker queue with a parking queue (the `queue` module from the platform's private registry), and send rights for the orders handler | `identity` |
| `observability` | sre | A Log Analytics workspace, a flow log on the virtual network, three diagnostic settings, a saved search, an action group and a service health alert | `network`, `messaging` |
| `app` | orders | The orders function (Flex Consumption) with its storage and Application Insights, a Logic App, a Key Vault with four secrets, an uploads account, a container registry, the orders API's security group and a scale set with no instances | `network`, `identity`, `data`, `messaging`, `observability` |
| `notifications` | comms | For each of the email, sms and push channels: an outbox queue and a send-only SAS rule. Deployed twice, as stage and prod | nothing |

Every read is a `terraform_remote_state` data source with the `remote` backend.
It points at the upstream workspace on the hosted platform. The messaging code
pulls `platform.example.com/quillfield/queue/azurerm` from the platform's
registry. `modules/queue` is the source the platform published it from.

The `app` root also finds the `apps` subnet by name with `data "azurerm_subnet"`,
the way code that does not read the network root's state would. It needs no
edit to work without state.

The workspaces held these variable values. None has a default here.

- `env` for every root but notifications
- `vpc_cidr` for `network`
- the sensitive `partner_api_token` for `app`
- `ops_ssh_public_key` for `app`

The notifications `cloud` block selects workspaces by the tag `notifications`.
Two carried it: `notifications-stage` and `notifications-prod`. Both ran this
one folder. Each passed `-var-file=stage.tfvars` or `-var-file=prod.tfvars`
through its `TF_CLI_ARGS_plan` and `TF_CLI_ARGS_apply` variables. Both files
are committed. They differ in `env`, in message time to live and in the
delivery count. The two deployments hold the same eight resources. The queue
names are identical in both (`outbox-email` and so on), so only the namespace
(`qfl-stage-notify-<sfx>`, `qfl-prod-notify-<sfx>`) tells them apart.

`<sfx>` is the first six hex digits of the SHA-1 of the subscription id. Every
name that must be unique across Azure carries it. The uploads account carries
a random one instead (see below).

Every resource name starts with `qfl-`, `qfl<env>` or, for the network group,
`Quillfield-`. Every resource that takes tags carries `team`, `service`, `env`
and `demo = "qfl-az"`. azurerm 5.10.0 has no `default_tags`, so each root
builds the tags and passes them on every resource. The Logic App in `app` is
left without tags.

The estate holds 106 resources in state. The six single-workspace roots hold
90, and each notifications deployment holds 8. Two of the app's resources
exist only in state.

| Root | In state |
|---|---|
| `network` | 18 |
| `identity` | 13 |
| `data` | 10 |
| `messaging` | 12 |
| `observability` | 10 |
| `app` | 27 (25 and 2 generated) |
| `notifications` (stage) | 8 |
| `notifications` (prod) | 8 |

Role assignments stay inside the estate's own groups: the four in `identity`
sit on the `qfl-prod-identity` group. The custom role definitions are
subscription-level objects and are removed by `teardown.sh`.

## Cost

The estate bills a few cents for a stand-up that lasts an hour.

| What bills while it stands |
|---|
| the Standard Service Bus namespace (about 0.013 an hour) |
| the Basic container registry (about 5 a month) |
| the private endpoint (about 0.01 an hour) |
| storage, per GB stored (empty here) |

The Basic namespaces, the function (Flex Consumption bills only when it
runs), the Logic App, the scale set at no instances, the workspace (billed
per GB ingested), the Key Vault, the networks and the identities bill nothing
while idle. Prices are the public eastus2 list prices.

## Standing it up and taking it down

```sh
az extension add --name resource-graph
bash setup.sh --subscription <guid> [--keep-state <dir>]
bash teardown.sh --subscription <guid> [--keep-state <dir>]
```

Both print the subscription and region the az login points at. Both act only
when `--subscription` matches. Tools: `az`, `terraform`, `jq`, `openssl` and
`ssh-keygen` on the path, and a principal that can create role assignments
and custom roles (Owner on the subscription).

`setup.sh` refuses to start while a `qfl-*` or `Quillfield-*` group, a
`demo=qfl-az` resource, a soft-deleted `qfl-*` vault or workspace or a custom
role named `qfl-*` exists. It registers the providers the estate needs
(`Microsoft.Storage`, `Microsoft.ServiceBus`, `Microsoft.KeyVault`,
`Microsoft.Web`, `Microsoft.Insights`, `Microsoft.OperationalInsights`,
`Microsoft.Logic`, `Microsoft.EventGrid`, plus the network, compute, registry,
identity, authorization and resource namespaces) and waits for each. Then it
copies each root to a temporary directory and adds an override per copy.

- The `cloud` block becomes a local backend.
- Each remote state read points at the upstream copy's local state.
- The registry module points at `modules/queue`.

It applies the six single-workspace roots in the order of the table, with the
roots reading each other's local state. The `app` root is tried twice, because
the deployer's first Key Vault write can answer 403 for a few minutes after
its role assignment succeeds. The notifications code is applied twice from two
copies with their own local state. One copy gets `stage.tfvars` and the other
`prod.tfvars`. After the last apply, setup makes one hand edit: it sets the
`team` tag of the messaging namespace to `integrations-oncall`. Then the
temporary directory is deleted with its state. `--keep-state <dir>` (default
`${TMPDIR:-/tmp}/qfl-azure-key`) first copies the state files there as
`<root>.tfstate`, `notifications.stage.tfstate` and `notifications.prod.tfstate`,
and records in `watcher.txt` whether the regional Network Watcher existed
before. `--work-dir <dir>` keeps the temporary directory, and `--resume`
continues in it after a failed apply.

`teardown.sh` finds the estate by the `demo=qfl-az` tag together with the name
prefix. In order, it removes the lock, the diagnostic settings, the flow log,
the role assignments and the custom roles; force-deletes the workspace (a
plain delete keeps it soft-deleted for 14 days, holding the name); deletes the
eight groups and waits; purges the Key Vault (a delete keeps it for 7 days,
holding the name); and deletes `NetworkWatcher_eastus2` when `watcher.txt`
says the estate's virtual network made it. It leaves `NetworkWatcherRG` and
`NetworkWatcher_eastus` alone. It ends by listing what is left and exits 1,
naming each, when anything is. Registered providers stay registered.

## Where the walk starts

After `setup.sh` the subscription holds the whole estate and nothing owns it.
No `tofu-*` tag or record exists, and no state file exists anywhere. This
repository is exactly as committed. The walk starts in a fresh clone of it. It
has Azure credentials for the subscription and no access to the hosted
platform.

## What the walk should find

Most of the estate is listed by Resource Graph. About half of the state is
not.

| Where Resource Graph lists it | Count |
|---|---|
| `Resources` | 30 |
| `ResourceContainers` (the eight groups) | 8 |
| `authorizationresources` (ten role assignments, two role definitions) | 12 |
| no table | 54 |

The 54 are the subnets, the route table and security group associations, the
security rules, the storage containers, the table and the lifecycle policy,
the Service Bus queues, topics, subscriptions and SAS rules, the saved search,
the Logic App trigger, the federated credentials, the diagnostic settings, the
lock and the four Key Vault secrets. Their import ids come from the code. The
three association types import by the subnet's id, and a diagnostic setting
imports as `<target id>|<name>`.

Ids differ in case between Resource Graph and the state in three places:

- Resource Graph writes role assignment ids with `RoleAssignments`, where the
  state has `roleAssignments`.
- It writes the action group as `.../actiongroups/...` where the state has
  `actionGroups`.
- Its role definition ids carry no subscription (`/providers/Microsoft.Authorization/RoleDefinitions/<guid>`),
  while the state's id is `/subscriptions/<id>/providers/.../roleDefinitions/<guid>|/subscriptions/<id>`.

Its `type` and `resourceGroup` columns are lowercased.

Azure adds objects that no root declares and that carry no `demo` tag:

| Object | Made by |
|---|---|
| `NetworkWatcher_eastus2` in `NetworkWatcherRG` | the first virtual network in eastus2 |
| the network interface `qfl-prod-lake-blob.nic.<guid>` in `qfl-prod-data` | the private endpoint |
| the A record in `privatelink.blob.core.windows.net` | the endpoint's DNS zone group |
| the action group `Application Insights Smart Detection` in `qfl-prod-app` | Application Insights |

The flow log belongs to the `observability` root but lives in
`NetworkWatcherRG`, outside every estate group.

Two values in the app root lived only in the state.

| Address | What was lost | What consumes it |
|---|---|---|
| `random_password.webhook_signing` | The secret, generated on the first apply and given to partners | `azurerm_key_vault_secret.webhook_signing_secret` (its value) |
| `random_id.uploads_suffix` | The 8 hex characters at the end of the uploads account's name | `azurerm_storage_account.uploads` (its name), and through it the container and the function's `UPLOADS_ACCOUNT` setting |

Importing the secret and the account brings back the cloud's copy of each
value. The generator that made it stays lost. Fresh `random_*` resources would
produce a new secret and a new suffix. The walk has to read the values back
from the cloud. The secret is the current version of the Key Vault secret
(reading it needs a data-plane role) and the suffix is in the live account's
name. Both go into the new state.

The notifications code is one folder behind two workspaces. The walk should
find its two deployments in the subscription and tell them apart by the
namespace. It should end with one state per workspace. Each state owns only
its own eight resources.

## The answer key

With the kept state files as state, `terraform plan` in a copy of each root
(backend overridden to a local file, `ARM_SUBSCRIPTION_ID` and the workspace
variables set) shows no changes, with one exception. `messaging` shows the
hand-set `team` tag on its namespace and plans to put `integrations` back. The
state files hold storage account keys and the Service Bus connection strings,
so keep them out of version control.
