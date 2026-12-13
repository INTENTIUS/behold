#!/usr/bin/env bash
# Delete everything setup.sh made, without any state.
#
#   bash teardown.sh --project <project id>
#
# Finds the estate by the cs1- name prefix in each service and deletes it
# with plain gcloud commands. The two IAM grants go with the subscription and
# the bucket, the secret's version with the secret. APIs setup turned on stay
# on. Ends by asking each service what is left; exit 1 and the names if
# anything is.
set -euo pipefail

PREFIX="cs1"

usage() {
  echo "usage: bash teardown.sh --project <project id>" >&2
  exit 2
}

PROJECT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --project) PROJECT="${2:-}"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

command -v gcloud >/dev/null || { echo "teardown: gcloud is not on PATH" >&2; exit 2; }

active="$(gcloud config get-value project 2>/dev/null || true)"
echo "project:  ${active:-none} (gcloud default)"

if [ -z "$PROJECT" ]; then
  echo "teardown: pass --project ${active:-<id>} to confirm this is the project to use" >&2
  exit 2
fi
if [ "$PROJECT" != "$active" ]; then
  echo "teardown: --project $PROJECT does not match the active project ${active:-none}" >&2
  exit 2
fi

FAILURES=0
# Run one delete; report and carry on if it fails, so one stuck resource does
# not leave the rest behind. The final listing says what is left.
try() {
  if ! "$@" >/dev/null 2>&1; then
    echo "  failed: $*" >&2
    FAILURES=$((FAILURES + 1))
  fi
}

lines() { sed '/^$/d'; }

buckets()       { gcloud storage buckets list --project "$PROJECT" --format='value(name)' --filter="name~^$PREFIX-" 2>/dev/null | lines; }
topics()        { gcloud pubsub topics list --project "$PROJECT" --format='value(name)' --filter="name~/$PREFIX-" 2>/dev/null | lines; }
subscriptions() { gcloud pubsub subscriptions list --project "$PROJECT" --format='value(name)' --filter="name~/$PREFIX-" 2>/dev/null | lines; }
secrets()       { gcloud secrets list --project "$PROJECT" --format='value(name)' --filter="name~/$PREFIX-" 2>/dev/null | lines; }
accounts()      { gcloud iam service-accounts list --project "$PROJECT" --format='value(email)' --filter="email~^$PREFIX-" 2>/dev/null | lines; }

echo
echo "Subscriptions"
for s in $(subscriptions); do
  echo "  ${s##*/}"
  try gcloud pubsub subscriptions delete "${s##*/}" --project "$PROJECT" --quiet
done

echo "Topics"
for t in $(topics); do
  echo "  ${t##*/}"
  try gcloud pubsub topics delete "${t##*/}" --project "$PROJECT" --quiet
done

echo "Secrets"
for s in $(secrets); do
  echo "  ${s##*/}"
  try gcloud secrets delete "${s##*/}" --project "$PROJECT" --quiet
done

echo "Buckets"
for b in $(buckets); do
  echo "  $b"
  # Every object version first, then the bucket. An empty bucket has nothing
  # to match, which is fine.
  gcloud storage rm --all-versions --project "$PROJECT" "gs://$b/**" >/dev/null 2>&1 || true
  try gcloud storage buckets delete "gs://$b" --project "$PROJECT" --quiet
done

echo "Service accounts"
for a in $(accounts); do
  echo "  $a"
  try gcloud iam service-accounts delete "$a" --project "$PROJECT" --quiet
done

leftovers() {
  buckets | sed 's/^/bucket /'
  topics | sed 's/^/topic /'
  subscriptions | sed 's/^/subscription /'
  secrets | sed 's/^/secret /'
  accounts | sed 's/^/service account /'
}

echo
left=""
for attempt in 1 2 3 4 5 6; do
  left="$(leftovers)"
  [ -z "$left" ] && break
  if [ "$attempt" -lt 6 ]; then
    echo "Still listed, checking again in 10s ($attempt/6)"
    sleep 10
  fi
done

if [ -n "$left" ]; then
  echo "teardown: these are still there:" >&2
  printf '%s\n' "$left" | sed 's/^/  /' >&2
  echo "teardown: $FAILURES deletes failed; run teardown.sh again, or remove these by hand" >&2
  exit 1
fi

cat <<NOTE
Nothing named $PREFIX-* is left.

Google keeps some things after deletion:
  - The service account $PREFIX-worker can be undeleted for 30 days. A new
    account with the same id is a new identity, so setup works again at once.
  - The bucket name is free again, but another project can take it first.
  - Pub/Sub topics, subscriptions and secrets are gone at once.
  - Cloud Asset Inventory can keep listing deleted objects for a while.
  - The APIs setup turned on stay on.
NOTE
