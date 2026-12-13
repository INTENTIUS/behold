# Quillfield's Terraform

Quillfield is a small freight company. This is its infrastructure repository.
Seven teams each own one root. Every root ran on the hosted platform through
a `cloud` block. The platform held the state and some variable values. Roots
read each other's outputs through it.

Quillfield kept this repository and its AWS credentials. The platform is gone.
Everything below still runs in the account.

All of it is plain Terraform with the `hashicorp/aws` provider. The app root
also uses `hashicorp/archive` to zip its function. Four generated values come
from `hashicorp/random`. Everything runs in us-east-2.

## Roots

| Root | Team | What it holds | Reads from |
|---|---|---|---|
| `network` | platform | The VPC, an internet gateway, public and private subnets in two zones with a route table each (from the vendored `subnet-tier` module), the default route, an S3 gateway endpoint, a network ACL for the private subnets, the shared internal security group and two more rules on it from the older standalone rule resource | nothing |
| `identity` | security | Service roles for the orders function, the order workflow, VPC flow logs and the app instances; two managed policies, two inline ones, their attachments, the app instance profile and a customer-managed key with its alias | nothing |
| `data` | data | Raw, curated and exports buckets with their public access blocks, versioning, a lifecycle rule and a bucket policy; the orders table | `identity` |
| `messaging` | integrations | Order and shipment topics, each delivering to a worker queue with a dead-letter queue (the `queue` module from the platform's private registry) | `identity` |
| `app` | orders | The orders function and its log group, its subscription to order events, the order workflow, the service's settings (four of them secret), a database connection string, an uploads bucket, a callbacks queue, the container repository, the instances' security group and launch template | `network`, `identity`, `data`, `messaging` |
| `observability` | sre | Log groups, a flow log for rejected traffic, a metric filter on it, an alerts topic and the rule that sends service health notices there, and a digest topic | `network`, `identity` |
| `notifications` | comms | For each of the email, sms and push channels: an outbox queue, a sender log group and a daily send limit parameter. Deployed twice, as stage and prod | nothing |

Every read is a `terraform_remote_state` data source with the `remote` backend.
It points at the upstream workspace on the hosted platform. The messaging
code pulls `platform.example.com/quillfield/queue/aws` from the platform's
registry. `modules/queue` is the source the platform published it from.

The workspaces held these variable values. None has a default here.

- `env` for every root but notifications
- `vpc_cidr` for `network`
- the sensitive `partner_api_token` for `app`

The notifications `cloud` block selects workspaces by the tag `notifications`.
Two carried it: `notifications-stage` and `notifications-prod`. Both ran this
one folder. Each passed `-var-file=stage.tfvars` or `-var-file=prod.tfvars`
through its `TF_CLI_ARGS_plan` and `TF_CLI_ARGS_apply` variables. Both files
are committed. They differ in `env`. They also differ in log retention and the
daily send limit.
The two deployments hold the same nine resources. The env in their names and
tags tells them apart (`qfl-stage-notify-email`, `qfl-prod-notify-email`).

Every resource name starts with `qfl-`. Every resource that takes tags carries
`team`, `service`, `env` and `demo = "qfl"`.

The estate holds 108 resources in state. The six single-workspace roots hold
90. Each notifications deployment holds 9. Four of the app's resources exist
only in state.

## Cost

The estate is idle and bills nothing by the hour.

| Free while idle |
|---|
| VPCs, subnets, route tables, gateways, ACLs and security groups |
| the S3 gateway endpoint, IAM and launch templates |
| idle functions and workflows |
| empty queues, topics, buckets and repositories |
| standard parameters (SecureString ones use the AWS-managed key, with no monthly fee, except one that uses the customer-managed key) |
| an on-demand table with no data |

Expect about a dollar a month. The customer-managed KMS key costs $1 a month,
prorated by the hour, and stops billing once `teardown.sh` schedules its
deletion. Everything else is well under a cent. An account that records
configuration changes pays its usual per-item charge for about 105 items. It pays once at
setup and once at teardown.

## Standing it up and taking it down

```sh
bash setup.sh --account <account-id>
bash teardown.sh --account <account-id> [--records s3://<bucket> --estate <name> ...]
```

Both print the account and region the credentials point at. Both act only
when `--account` matches.

`setup.sh` copies each root to a temporary directory. It adds an override per
copy.

- The `cloud` block becomes a local backend.
- Each remote state read points at the upstream copy's local state.
- The registry module points at `modules/queue`.

It applies the six single-workspace roots in the order of the table. The
notifications code is applied twice from two copies with their own local
state. One copy gets `stage.tfvars` and the other `prod.tfvars`. Then the
temporary directory is deleted with its state. `--keep-state <dir>` first
copies the state files there as `<root>.tfstate`,
`notifications.stage.tfstate` and `notifications.prod.tfstate`. The script
refuses to start while anything tagged `demo = "qfl"` exists.

`teardown.sh` finds the estate by the `demo` tag and the `qfl-` prefix. Both
notifications deployments are included. Plain `aws` commands delete it all. A KMS key cannot be deleted at once, so
teardown deletes its alias and schedules the key for deletion with the 7-day
minimum window. A key in that state counts as removed. `--records` also deletes `tofu-records/<estate>/` and
`tofu-outputs/<estate>/` in that bucket for each `--estate` given. The script ends
by listing what is left. It exits 1 when that list has entries.

## Where the walk starts

After `setup.sh` the account holds the whole estate and nothing owns it. The
account carries no `tofu-*` tag or record. No state file exists anywhere. This repository is
exactly as committed. The walk starts in a fresh clone of it. It has AWS
credentials for the account and no access to the hosted platform.

## What the walk should find

The account alone covers most of the import. Four values in the app root lived
only in the state.

| Address | What was lost | What consumes it |
|---|---|---|
| `random_password.webhook_signing` | The secret, generated on the first apply and given to partners | `aws_ssm_parameter.webhook_signing_secret` (its value) |
| `random_id.uploads_suffix` | The 8 hex characters at the end of the uploads bucket's name | `aws_s3_bucket.uploads` (its name), and through it the public access block, the function's `UPLOADS_BUCKET` and the `uploads_bucket` output |
| `random_password.orders_db` | The 24-character password, which the cloud holds only URL-encoded inside a connection string | `aws_ssm_parameter.orders_db_url` (its value) |
| `random_id.callback_token` | The 12 URL-safe base64 characters (`b64_url`, which can hold `-` and `_`) at the end of the callbacks queue's name | `aws_sqs_queue.callbacks` (its name) |

Importing the parameter and the bucket brings back the cloud's copy of each
value. The generator that made it stays lost. Fresh `random_*` resources would
produce a new secret and a new suffix. The plan would then replace the
parameter's value and try to create a second bucket. The walk has to read the
values back from the cloud. The secret is in the parameter and the suffix in
the live bucket's name. Each goes into the new state. The connection string's password has to be
decoded first.

The notifications code is one folder behind two workspaces. The walk should
find its two deployments in the account and tell them apart by `env`. It
should end with one state per workspace. Each state owns only its own nine
resources.

## Other hazards in the code

- `aws_sns_topic.digest` sets `team` and `env` in its own `tags`, the same keys
  and values the provider's `default_tags` set. The first plan after an import
  can show tag changes that are not changes.
- `aws_kms_key.settings` is reached through `aws_kms_alias.settings`.
  `aws_ssm_parameter.ledger_cursor` in the app root names the key only by the
  alias, which it reads from the identity root's `settings_key_alias` output.
- `aws_security_group_rule.internal_postgres_in` and
  `aws_security_group_rule.internal_https_out` use the older standalone rule
  resource on the shared internal group, beside the `aws_vpc_security_group_*`
  rules the rest of the estate uses.

## Also a test target for OpenTofu

The code is also a test target for OpenTofu. It uses no syntax that only
OpenTofu accepts, and `terraform validate` and `tofu validate` both pass on
each root.
