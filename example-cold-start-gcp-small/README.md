# Small cold-start estate on Google Cloud

One Terraform root, ten Google Cloud resources, no modules. Its `cloud`
block points at a hosted platform that no longer answers, so the state is
gone and the resources are live. The project id is the only variable; it was
a workspace variable on that platform.

| Address | What it is |
| --- | --- |
| `google_storage_bucket.data` | bucket `cs1-<project>-data`, versioned, public access prevented |
| `google_pubsub_topic.dead` | dead-letter topic |
| `google_pubsub_topic.jobs` | work topic |
| `google_pubsub_subscription.jobs` | pull subscription on `jobs`, dead-letters to `dead` after 5 attempts |
| `google_pubsub_topic.events` | topic |
| `google_secret_manager_secret.queue` | secret `cs1-app-queue`, replicated in us-central1 |
| `google_secret_manager_secret_version.queue` | its value, the subscription's id |
| `google_service_account.worker` | service account `cs1-worker` |
| `google_pubsub_subscription_iam_member.worker` | worker may subscribe to `jobs` |
| `google_storage_bucket_iam_member.worker` | worker is object admin on the bucket |

Everything is named `cs1-*` and labelled `demo = "cs1"` where Google allows
labels (the bucket, the topics, the subscription and the secret), in
us-central1. The grants are additive members, so no policy is replaced.

## Run it

```
bash setup.sh --project <project id> [--keep-state <dir>]
bash teardown.sh --project <project id>
```

`setup.sh` turns on the APIs it needs (Cloud Asset among them, for the
listing) and leaves them on, then applies the root from a copy under
`<dir>/work` with a local backend. The state is the answer key,
`<dir>/small.tfstate` (default `${TMPDIR:-/tmp}/cs1-gcp-key`). Terraform gets
an access token from `gcloud auth print-access-token`. `teardown.sh` finds
the resources by the `cs1-` prefix in each service, deletes them, asks each
service what is left, and lists what Google keeps. Both refuse when
`--project` differs from `gcloud config get-value project`.

## Cost

Nothing while idle. One secret version is inside the free tier.
