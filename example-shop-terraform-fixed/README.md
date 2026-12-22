# example-shop-terraform-fixed

[`example-shop-terraform`](../example-shop-terraform) with its four faults
repaired and nothing else changed. The policy is the same, and the plan is
planned again from the repaired files. The check denies nothing and warns of
nothing.

```sh
npx @intentius/behold serve example-shop-terraform-fixed
```

Or in a browser tab, with nothing installed:
<https://behold.intentius.workers.dev/?demo=shop-terraform-fixed&check=1>

## The repairs

| fault | file | the change |
|---|---|---|
| The public access block leaves two of its four settings off (TF210). | `envs/prod/storage.tf` | `block_public_policy` and `restrict_public_buckets` are `true`. |
| The bucket accepts plain HTTP (TF211). | `envs/prod/storage.tf` | A new `aws_s3_bucket_policy.uploads` denies `s3:*` when `aws:SecureTransport` is `false`, as `artifacts` has. |
| Port 8080 is open to the internet (TF213). | `envs/prod/network.tf` | The 8080 ingress is removed from `aws_security_group.edge`. |
| The work queue has no KMS key (`shop-queue-key`). | `envs/prod/services.tf` | `checkout` passes `queue_kms_key_arn`, as `catalog` does. |

## Checking the plan

```sh
chant plan policy policy < plans/prod.json
```

```json
{"denials":[],"warnings":[]}
```

`plans/prod.json` is Terraform 1.15.8's own `show -json` output, made offline
as [the first plan was](../example-shop-terraform/README.md#about-the-plan):
the two values read from `platform` are the same fixed examples in account
111122223333.
