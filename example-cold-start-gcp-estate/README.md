# Quillfield's Terraform, on Google Cloud

Quillfield is a small freight company. This is its infrastructure repository.
Seven teams each own one folder. Every folder ran on the hosted platform
through a `cloud` block. The platform held the state and some variable values.
Folders read each other's outputs through it.

Quillfield kept this repository and its Google Cloud credentials. The platform
is gone. Everything below still runs in the project.

All of it is plain Terraform with the `hashicorp/google` provider (8.6.0). The
app folder also uses `hashicorp/archive` to zip its function. Generated values
come from `hashicorp/random`. Everything runs in us-central1, in one project.

## Folders

| Folder | Team | What it holds | Reads from |
|---|---|---|---|
| `network` | platform | A custom-mode VPC, two public and two private subnetworks (from the vendored `subnet-tier` module), a router and NAT gateway for the private ones, a route, a private `googleapis.com` DNS zone with two record sets, three firewall rules | nothing |
| `identity` | security | Five service accounts, two custom roles, project IAM members (one conditional), one authoritative binding for a custom role, a service-account-level grant | nothing |
| `data` | data | Raw, curated and exports buckets, a bucket policy for exports, a Firestore database, a BigQuery dataset and table | `identity` |
| `messaging` | integrations | Order and shipment topics, each read by a worker subscription with a dead-letter topic (the `queue` module from the platform's private registry) | `identity` |
| `app` | orders | The orders function (2nd gen, triggered by order events), the order workflow, the service's settings (Parameter Manager), two secrets, an uploads bucket, an Artifact Registry repository, an instance template, a firewall rule | `network`, `identity`, `data`, `messaging` |
| `observability` | sre | The `_Default` log bucket's retention, a flow logs config, a log metric on rejected SSH, an alerts topic, a Pub/Sub notification channel, an alert policy, an error sink | `network`, `identity` |
| `notifications` | comms | For each of the email, sms and push channels: an outbox topic and a daily send limit parameter with its version. Deployed twice, as stage and prod | nothing |

Every read is a `terraform_remote_state` data source with the `remote` backend.
It points at the upstream workspace on the hosted platform. The messaging code
pulls `platform.example.com/quillfield/queue/google` from the platform's
registry. `modules/queue` is the source the platform published it from. The
network folder uses the vendored copy under `vendor/modules/subnet-tier`.

The workspaces held these variable values. None has a default here.

- `project` and `env` for every folder (notifications takes them from its
  tfvars and the workspace)
- `vpc_cidr` for `network`
- the sensitive `partner_api_token` for `app`

The notifications `cloud` block selects workspaces by the tag `notifications`.
Two carried it: `notifications-stage` and `notifications-prod`. Both ran this
one folder, each with its own `-var-file`. Both files are committed. They
differ in `env`, in how long the outbox topics keep messages and in the daily
send limit. The two deployments hold the same nine resources, told apart by
the env in their names and labels (`qfl-stage-notify-email`,
`qfl-prod-notify-email`).

Every name starts with `qfl-`. Custom role ids and the BigQuery dataset start
with `qfl_`, because those take no dashes. Every resource that takes labels
carries `team`, `service`, `env` and `demo = "qfl-gcp"`. The five service
accounts end in four random hex characters kept in the identity state, because
Google keeps a deleted account for 30 days and a second stand-up would
otherwise collide with it.

## What is in the project

The estate holds 118 resources in state, over 8 deployments.

| Folder | In state | Notes |
|---|---|---|
| `network` | 16 | 2 project services, the VPC, 4 subnetworks, router, NAT, route, DNS zone and 2 record sets, 3 firewall rules |
| `identity` | 19 | 5 service accounts, 2 custom roles, 7 project IAM members, 1 binding, 1 service-account grant, 2 project services, and the random suffix |
| `data` | 10 | 3 buckets, 2 bucket grants, Firestore, BigQuery dataset and table, 2 project services |
| `messaging` | 15 | 2 topics, 2 queue modules of 5 resources each, 2 publisher grants, 1 project service |
| `app` | 28 | 8 project services, 2 buckets, the object, function, 2 invoker grants, workflow, 2 parameters with versions, 2 secrets with versions, repository, instance template, firewall rule. Two of them, `random_password.webhook_signing` and `random_id.uploads_suffix`, exist only in state |
| `observability` | 12 | 3 project services, the `_Default` retention, flow logs config, log metric, alerts topic, 2 topic grants, channel, alert policy, sink |
| `notifications` | 9 + 9 | stage and prod, 3 topics, 3 parameters and 3 versions each |

One project IAM member is conditional: the secret accessor grant for the
order workflow only applies to secrets whose name starts `qfl-prod-orders-`.

Five of the 118 are generated or have no importer in provider 8.6.0: the
three random values, the function source object and the workflow. The labelled
resources are 39 of the 118; the other 79 carry no labels. `pubsub.googleapis.com` is in the state of both
`messaging` and `observability`.

## Cost

A one-hour stand-up costs a few cents. The private DNS zone bills about
$0.0003 an hour, and the Cloud NAT gateway has no VMs behind it, so it bills
no per-VM charge. The function scales to zero, and its build stays inside the
free Cloud Build minutes. Eight Parameter Manager versions and two secret
versions are inside or just above the free tiers. Left standing, the estate
would cost about $0.40 a month (the zone and two parameter versions); the
alerting charge does not start before September 2027.

## Standing it up and taking it down

```sh
bash setup.sh --project <project id> [--keep-state <dir>]
bash teardown.sh --project <project id>
```

Both print the project and region and act only when `--project` matches
`gcloud config get-value project`. Terraform gets an access token from
`gcloud auth print-access-token`, read into the environment for each folder and
never written to a file. It lasts about an hour.

`setup.sh` first refuses while anything named `qfl-*` exists, asking each
service directly. It turns on the Cloud Asset, Resource Manager and Service
Usage APIs and waits for them, then copies each folder to a temporary
directory. It adds an override per copy.

- The `cloud` block becomes a local backend.
- Each remote state read points at the upstream copy's local state.
- The registry module points at `modules/queue`.

It applies the six single-workspace folders in the order of the table (the
Pub/Sub and Monitoring service agents are created first, so grants to them
find them). The notifications code is applied twice from two copies with their
own local state, one with `stage.tfvars` and one with `prod.tfvars`. A failed
apply is tried up to three times, a minute apart, because IAM grants to a new
service account can fail for a few seconds and a Firestore id stays blocked for
few minutes after a delete. Last it relabels the raw bucket by hand (`team=data-oncall`,
where the code says `team = data`), as someone in the console would. Then it
prints the state counts and deletes the temporary directory.
`--keep-state <dir>` is where the state files go first: `<folder>.tfstate`,
`notifications.stage.tfstate` and `notifications.prod.tfstate`. Set
`QFL_KEEP_WORK=1` to keep the temporary directory too.

`teardown.sh` finds the estate by the `qfl-` prefix in each service and deletes
it with `gcloud` and the REST APIs. Project IAM members go first, so no
`deleted:serviceAccount:` member stays in the project policy. The function and
what it made come next, then the data and messaging services, the network, the
custom roles and the service accounts. It ends by asking each service what is
left and exits 1 with the names when anything is. APIs stay on.

## What Google keeps

| Object | After teardown |
|---|---|
| Service accounts | Soft-deleted for 30 days. The random suffix makes the next setup a new id. |
| Custom roles | Soft-deleted for up to 44 days. The id is blocked for the first 7 days. |
| Firestore database | The id is blocked for 5 minutes. |
| `_Default` log bucket | Never deleted. Teardown sets its retention back to 30 days. |
| Service agents | The Pub/Sub and Monitoring agents stay. |
| APIs | Every API the estate turned on stays on. |
| Cloud Asset Inventory | Lists deleted objects for a while. |

The estate has no key ring, no custom log bucket and no service account key,
because Google keeps each of those after deletion and a same-day teardown could
not remove them.

## Where the walk starts

After `setup.sh` the project holds the whole estate and nothing owns it. No
label starts with `tofu-`, and no record or state file exists anywhere. This
repository is exactly as committed. The walk starts in a fresh clone of it. It
has Google credentials for the project and no access to the hosted platform.

## What the walk should find

The project alone covers most of the import. These are the places it does not.

Values that lived only in the state, or in the provider's choices:

| Address | What was lost | What consumes it |
|---|---|---|
| `random_password.webhook_signing` | The secret given to partners | `google_secret_manager_secret_version.webhook_signing` (its value) |
| `random_id.uploads_suffix` | The 8 hex characters at the end of the uploads bucket's name | `google_storage_bucket.uploads` (its name) |
| `random_id.account_suffix` | The 4 hex characters at the end of every service account id | the five service accounts, and through them every grant that names one |
| the instance template's suffix | The 26 characters the provider added after `qfl-prod-orders-api-` | `google_compute_instance_template.orders_api` |

Reading the live objects back recovers each of them. A fresh `random_id` would
make a new service account for each of the five, and the plan would replace
every grant that names them.

What a plan right after an import shows, with the live objects and the code
in agreement:

- Labels. An import brings no `terraform_labels`, so every labelled resource
  plans an in-place change that adds the five provider default labels.
- Arguments the cloud does not hold. `force_destroy` on `exports`,
  `delete_contents_on_destroy` on the dataset, `deletion_protection` on the
  table and `deletion_policy` on the Firestore database each plan an in-place
  change from the provider's default to the code's value.
- `google_logging_project_bucket_config.default` plans a replace, because the
  imported `project` reads `projects/<id>` and the code says `<id>`. The
  `_Default` bucket cannot be deleted, so that plan cannot be applied.
- `google_compute_instance_template.orders_api` plans a replace on
  `name_prefix`, which the cloud does not hold.
- `google_workflows_workflow.order_flow` and
  `google_storage_bucket_object.handler` have no importer, so the plan creates
  them.

The one hand edit: `team=data-oncall` on the raw bucket, where the code says
`team = data`. It is the only difference between the live project and the
answer key that a plan against the key shows.

Where each kind of object can be read from:

- Most objects are in `gcloud asset search-all-resources` and in the listing
  behold stores from it. Secrets, secret versions, project services, Firestore
  databases, log buckets, sinks and metrics, alert policies, notification
  channels and DNS record sets are named by the project number. The other
  types use the project id, and buckets use neither. The DNS zone is named by
  the project id and its zone number.
- The role and member grants appear only in `gcloud asset search-all-iam-policies`,
  under their parent (the project, a bucket, a topic, a subscription, a
  service account or the function's Run service).
- The NAT gateway is inside its router. The source object, the workflow's
  import and the three random values have no listing.
- The listing keeps no labels. The asset search returns labels for most
  labelled types, but not for parameters or the flow logs config.
