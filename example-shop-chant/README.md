# example-shop-chant

A small shop on AWS, written as a chant project in TypeScript with three
planted faults. [`example-shop-terraform`](../example-shop-terraform) is the
same shop in Terraform with the same faults. Open both and compare the two
graphs and their findings.
[`example-shop-chant-fixed`](../example-shop-chant-fixed) is this shop with the
faults repaired.

It is declared only: no cloud account and no Docker.

```sh
npm --prefix example-shop-chant install
npx @intentius/behold serve example-shop-chant
```

Or in a browser tab, with nothing installed:
<https://behold.intentius.workers.dev/?demo=shop-chant>

## What it declares

One project, 33 resources and 51 edges.

| file | what it is |
|---|---|
| `src/platform.ts` | The KMS key and its alias, the audit log group, the permissions boundary and the deploy role. |
| `src/network.ts`, `src/routes.ts` | The VPC with its internet gateway and two subnets, then the route table. |
| `src/security.ts` | The `edge` and `service` security groups. |
| `src/storage.ts` | The `artifacts` and `uploads` buckets. |
| `src/service.ts` | One service as a composite: an ECS task and service, its role and inline policy, a log group, and a work queue with its dead-letter queue. |
| `src/services.ts` | The composite used twice, as `checkout` and `catalog`. |

## The planted faults

| fault | where | reported by | in example-shop-terraform |
|---|---|---|---|
| The public access block leaves two of its four settings off. | `uploads` | WAW018, error | TF210 |
| The bucket accepts plain HTTP. | `uploads` | WAW042, error | TF211 |
| Port 8080 is open to the internet. | `edge` | WAW049, error | TF213 |
| The work queue has no KMS key and is stored unencrypted. | `checkoutWork` | WAW026, warning | `shop-queue-key` |

The first two are one fault on one bucket, seen by two checks. `checkout` uses
that bucket, runs in the `edge` group and owns the queue. `catalog` uses none
of them and has no finding.

```sh
npm run lint    # the four findings; exits 1, because three are errors
npm run graph   # the graph as JSON
```

chant refuses to emit a graph for a project with lint errors.
`graph: { lint: "report" }` in `chant.config.ts` draws it and keeps the
findings with the graph.

## Where the two differ

A bucket's versioning, public access block and encryption are properties here
and resources of their own in Terraform. The default route and the gateway
attachment are resources here, and arguments of the route table and the
internet gateway in Terraform. Everything else is one resource on each side.
