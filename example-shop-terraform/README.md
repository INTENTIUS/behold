# example-shop-terraform

A small shop on AWS, written in Terraform with three planted faults.
[`example-shop-chant`](../example-shop-chant) is the same shop in TypeScript
with the same faults. Open both and compare the two graphs and their findings.
[`example-shop-terraform-fixed`](../example-shop-terraform-fixed) is this shop
with the faults repaired.

It is declared only: no cloud account, no Docker, no `terraform` binary.

```sh
npx @intentius/behold serve example-shop-terraform
```

Or in a browser tab, with nothing installed:
<https://behold.intentius.workers.dev/?demo=shop-terraform>. Add `&check=1` to
arrive with the saved plan checked and its findings ringed.

## What it declares

Two roots that are applied separately, plus the module both services are built
from. 36 resources, drawing 40 cards and 53 edges with every card shown. The
default view stacks the four queues into one card; click it to see them.

| directory | what it is |
|---|---|
| `platform` | The shared root: the KMS key and its alias, the audit log group, the permissions boundary and the deploy role. |
| `envs/prod` | The shop: a VPC with an internet gateway, two subnets and a route table, an `edge` and a `service` security group, the `artifacts` and `uploads` buckets, and two calls to the service module. |
| `modules/service` | One service: an ECS task and service, its role and inline policy, a log group, and a work queue with its dead-letter queue. Called as `checkout` and `catalog`. |
| `plans/prod.json` | A saved plan of `envs/prod`, 31 resources to create. |
| `policy` | What the plan is checked against: `aws.ts` is chant's aws rule set, `shop.ts` is one rule of the shop's own. |

## The planted faults

| fault | where | reported by | in example-shop-chant |
|---|---|---|---|
| The public access block leaves two of its four settings off. | `aws_s3_bucket_public_access_block.uploads` | TF210, denied | WAW018 |
| The bucket accepts plain HTTP. | `aws_s3_bucket.uploads` | TF211, denied | WAW042 |
| Port 8080 is open to the internet. | `aws_security_group.edge` | TF213, denied | WAW049 |
| The work queue has no KMS key and is stored unencrypted. | `module.checkout.aws_sqs_queue.work` | `shop-queue-key`, warning | WAW026 |

The first two are one fault on one bucket, seen by two rules. `checkout` uses
that bucket, runs in the `edge` group and owns the queue. `catalog` uses none
of them and has no finding.

`shop-queue-key` is the rule in `policy/shop.ts`: every SQS queue names a KMS
key.

## Checking the plan

On `behold serve`, open the Policy tab, name `plans/prod.json` and the policy
`policy`, and run the check. Each finding rings the card it is about. From a
terminal, with chant and its Terraform lexicon installed:

```sh
chant plan policy policy < plans/prod.json
```

[QUESTIONS.md](QUESTIONS.md) has the Cypher to ask the graph after the check.

## About the plan

`plans/prod.json` is Terraform 1.15.8's own `show -json` output for `envs/prod`
with AWS provider 6. It was planned offline, so the two values this root reads
from `platform`, the key's ARN and the boundary's ARN, are fixed examples in
account 111122223333. The `webhook_url` in it is an example too. The plan marks
it sensitive, and behold masks it in what it shows.

The configuration passes `terraform validate`. It is written to be read, and
leaves out what a deployment also needs, such as a key policy that lets
CloudWatch Logs use the KMS key.

`platform` declares the key and `envs/prod` looks it up by alias, so no edge
crosses the two roots. In `example-shop-chant` both sit in one project and the
edge is drawn.
