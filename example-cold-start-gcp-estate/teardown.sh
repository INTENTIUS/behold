#!/usr/bin/env bash
# Delete everything setup.sh made, without any state.
#
#   bash teardown.sh --project <project id>
#
# Finds the estate by the qfl- name prefix in each service and deletes it with
# gcloud and the REST APIs, in the order that keeps each delete from being
# refused: project IAM members first (so no deleted: member lingers in the
# project policy), then the function and what it made, then the data and
# messaging services, then the network, then custom roles and service
# accounts. APIs the estate turned on stay on. Ends by asking each service
# what is left; exit 1 and the names if anything is.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"

usage() {
  echo "usage: bash teardown.sh --project <project id>" >&2
  exit 2
}

PROJECT_ARG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --project) PROJECT_ARG="${2:-}"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

qfl_need gcloud jq curl
qfl_refuse_other_project "$PROJECT_ARG"
QFL_ERR_FILE="$(mktemp "${TMPDIR:-/tmp}/qfl-teardown.XXXXXX")"
export QFL_ERR_FILE

FAILURES=0
# Run one delete; report and carry on if it fails, so one stuck resource does
# not leave the rest behind. The final listing says what is left. Output goes
# to the screen only for a failure, with the account name left out.
try() {
  local out rc=0
  out="$("$@" 2>&1 </dev/null)" || rc=$?
  if [ "$rc" -ne 0 ] && ! printf '%s' "$out" | grep -Eq 'NOT_FOUND|was not found|not found|404'; then
    echo "  failed: ${*:1:6}" >&2
    printf '%s\n' "$out" | sed 's/[A-Za-z0-9._%+-]*@[A-Za-z0-9.-]*\.[a-z]\{2,\}/<address>/g' | head -3 | sed 's/^/    /' >&2
    FAILURES=$((FAILURES + 1))
  fi
}
base() { printf '%s\n' "${1##*/}"; }

echo
echo "Project IAM members and roles"
l_project_iam | while read -r role member; do
  echo "  $role $member"
  try gcloud projects remove-iam-policy-binding "$PROJECT" --member "$member" --role "$role" --all --quiet
done

echo "Function, and what it made"
for f in $(l_functions); do
  echo "  function $(base "$f")"
  try gcloud functions delete "$(base "$f")" --gen2 --region "$REGION" --project "$PROJECT" --quiet
done
for t in $(l_triggers); do
  echo "  trigger $(base "$t")"
  try gcloud eventarc triggers delete "$(base "$t")" --location "$REGION" --project "$PROJECT" --quiet
done
for s in $(l_run); do
  echo "  run service $s"
  try gcloud run services delete "$s" --region "$REGION" --project "$PROJECT" --quiet
done

echo "Workflows"
for w in $(l_workflows); do
  echo "  $(base "$w")"
  try gcloud workflows delete "$(base "$w")" --location "$REGION" --project "$PROJECT" --quiet
done

echo "Settings and secrets"
for p in $(l_parameters); do
  echo "  parameter $(base "$p")"
  for v in $(qfl_rest GET "https://parametermanager.googleapis.com/v1/$p/versions" 2>/dev/null | jq -r '.parameterVersions[]?.name'); do
    try qfl_rest DELETE "https://parametermanager.googleapis.com/v1/$v"
  done
  try qfl_rest DELETE "https://parametermanager.googleapis.com/v1/$p"
done
for s in $(l_secrets); do
  echo "  secret $(base "$s")"
  try gcloud secrets delete "$(base "$s")" --project "$PROJECT" --quiet
done

echo "Subscriptions and topics"
for s in $(l_subscriptions); do
  echo "  subscription $(base "$s")"
  try gcloud pubsub subscriptions delete "$(base "$s")" --project "$PROJECT" --quiet
done
for t in $(l_topics); do
  echo "  topic $(base "$t")"
  try gcloud pubsub topics delete "$(base "$t")" --project "$PROJECT" --quiet
done

echo "Logging and monitoring"
for p in $(l_policies); do
  echo "  alert policy $p"
  try qfl_rest DELETE "https://monitoring.googleapis.com/v3/$p"
done
for c in $(l_channels); do
  echo "  notification channel $c"
  try qfl_rest DELETE "https://monitoring.googleapis.com/v3/$c?force=true"
done
for s in $(l_sinks); do
  echo "  sink $(base "$s")"
  try gcloud logging sinks delete "$(base "$s")" --project "$PROJECT" --quiet
done
for m in $(l_metrics); do
  echo "  metric $(base "$m")"
  try gcloud logging metrics delete "$(base "$m")" --project "$PROJECT" --quiet
done
# The _Default bucket predates the estate and cannot be deleted. Put its
# retention back to what the project had, 30 days.
echo "  _Default bucket retention back to 30 days"
try gcloud logging buckets update _Default --location global --retention-days 30 --project "$PROJECT"

echo "Flow logs"
for f in $(l_flowlogs); do
  echo "  $(base "$f")"
  op="$(qfl_rest DELETE "https://networkmanagement.googleapis.com/v1/$f" 2>/dev/null | jq -r '.name // empty' || true)"
  [ -z "$op" ] || qfl_wait_op "https://networkmanagement.googleapis.com/v1/$op" || FAILURES=$((FAILURES + 1))
done

echo "BigQuery and Firestore"
for d in $(l_datasets); do
  echo "  dataset $d"
  try qfl_rest DELETE "https://bigquery.googleapis.com/bigquery/v2/projects/$PROJECT/datasets/$d?deleteContents=true"
done
for d in $(l_firestore); do
  echo "  database $(base "$d")"
  try gcloud firestore databases delete --database "$(base "$d")" --project "$PROJECT" --quiet
done

echo "Artifact Registry and buckets"
for r in $(l_repositories) $(l_function_side | grep -E '(^|/)gcf-artifacts$' || true); do
  echo "  repository $(base "$r")"
  try gcloud artifacts repositories delete "$(base "$r")" --location "$REGION" --project "$PROJECT" --quiet
done
for b in $(l_buckets) $(l_function_side | grep '^gcf-v2-sources-' || true); do
  echo "  bucket $b"
  # Every object version first, then the bucket. An empty bucket has nothing
  # to match, which is fine.
  gcloud storage rm --all-versions --project "$PROJECT" "gs://$b/**" >/dev/null 2>&1 || true
  try gcloud storage buckets delete "gs://$b" --project "$PROJECT" --quiet
done

echo "Network"
for t in $(l_templates); do
  echo "  instance template $t"
  try gcloud compute instance-templates delete "$t" --project "$PROJECT" --quiet
done
for f in $(l_firewalls); do
  echo "  firewall $f"
  try gcloud compute firewall-rules delete "$f" --project "$PROJECT" --quiet
done
for r in $(l_routes); do
  echo "  route $r"
  try gcloud compute routes delete "$r" --project "$PROJECT" --quiet
done
for r in $(l_routers); do
  echo "  router $r (and its NAT)"
  try gcloud compute routers delete "$r" --region "$REGION" --project "$PROJECT" --quiet
done
for z in $(l_zones); do
  echo "  dns zone $z"
  # Record sets first, except the NS and SOA sets every zone is born with.
  gcloud dns record-sets list --zone "$z" --project "$PROJECT" --format='value(name,type)' 2>/dev/null |
    while read -r name type; do
      case "$type" in NS|SOA) continue ;; esac
      try gcloud dns record-sets delete "$name" --type "$type" --zone "$z" --project "$PROJECT" --quiet
    done
  try gcloud dns managed-zones delete "$z" --project "$PROJECT" --quiet
done
for s in $(l_subnets); do
  echo "  subnetwork $s"
  try gcloud compute networks subnets delete "$s" --region "$REGION" --project "$PROJECT" --quiet
done
for n in $(l_networks); do
  echo "  network $n"
  try gcloud compute networks delete "$n" --project "$PROJECT" --quiet
done

echo "Custom roles and service accounts"
for r in $(l_roles); do
  echo "  role $(base "$r")"
  try gcloud iam roles delete "$(base "$r")" --project "$PROJECT" --quiet
done
for a in $(l_accounts); do
  echo "  service account ${a%%@*}"
  try gcloud iam service-accounts delete "$a" --project "$PROJECT" --quiet
done

echo
left=""
for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
  left="$(qfl_existing)"
  [ -z "$left" ] && [ ! -s "$QFL_ERR_FILE" ] && break
  if [ "$attempt" -lt 12 ]; then
    echo "Still listed, checking again in 15s ($attempt/12)"
    sleep 15
  fi
done

if [ -n "$left" ] || [ -s "$QFL_ERR_FILE" ]; then
  echo "teardown: these are still there:" >&2
  printf '%s\n' "$left" | sed '/^$/d; s/^/  /' >&2
  [ ! -s "$QFL_ERR_FILE" ] || echo "teardown: could not check: $(tr '\n' ' ' <"$QFL_ERR_FILE")" >&2
  echo "teardown: $FAILURES deletes failed; run teardown.sh again, or remove these by hand" >&2
  exit 1
fi

cat <<NOTE
Nothing named $PREFIX-* is left, in any service checked: networks, subnetworks,
routers, routes, firewalls, instance templates, DNS zones, service accounts,
custom roles, project IAM, buckets, BigQuery, Firestore, Pub/Sub, functions,
Cloud Run, Eventarc, Workflows, Secret Manager, Parameter Manager, Artifact
Registry, log metrics and sinks, alert policies, notification channels, flow
logs configs, and the objects the function made.

Google keeps some things after deletion:
  - Service accounts can be undeleted for 30 days. A new account with the same
    id is a new identity, and the estate's ids carry a random suffix, so setup
    works again at once.
  - Custom roles stay soft-deleted for up to 44 days; the id is blocked for
    7 days and then the provider can reuse it.
  - A Firestore database id is blocked for 5 minutes after deletion.
  - Bucket and dataset names are free again, but another project can take a
    bucket name first.
  - The _Default log bucket stays, with its retention back at 30 days.
  - The service agents Google made (Pub/Sub and Monitoring) stay.
  - Cloud Asset Inventory can keep listing deleted objects for a while.
  - These APIs stay on: $ESTATE_APIS, and $PRECONDITION_APIS.
NOTE
