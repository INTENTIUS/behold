# Small cold-start estate

One Terraform root, ten AWS resources, no modules and no variables. Its
`cloud` block points at a hosted platform that no longer answers, so the
state is gone and the resources are live.

| Address | What it is |
| --- | --- |
| `aws_s3_bucket.data` | bucket `cs1-<account>-data` |
| `aws_s3_bucket_public_access_block.data` | blocks public access on it |
| `aws_s3_bucket_versioning.data` | versioning on |
| `aws_sqs_queue.dead` | dead-letter queue |
| `aws_sqs_queue.jobs` | work queue, redrive to the dead-letter queue |
| `aws_sns_topic.events` | topic |
| `aws_ssm_parameter.queue_url` | String parameter holding the queue URL |
| `aws_cloudwatch_log_group.app` | log group |
| `aws_iam_role.worker` | role |
| `aws_iam_role_policy.worker` | inline policy naming the queue, topic, bucket and log group |

Everything is named `cs1-*` (or `/cs1-*`) and tagged `demo = "cs1"`, in
us-east-2.

## Run it

```
bash setup.sh --account <12-digit account id> [--keep-state <dir>]
bash teardown.sh --account <12-digit account id>
```

`setup.sh` applies the root with a temporary local backend, then discards the
state. `--keep-state <dir>` first copies it to `<dir>/small.tfstate` as an
answer key. `teardown.sh` finds the resources by tag and by name prefix,
deletes them, and ends with a line saying nothing is left. Both refuse when
the credentials' account differs from `--account`. They reuse
`../example-cold-start-estate/lib.sh`.

## Cost

Nothing while idle: every resource here is free to hold.
