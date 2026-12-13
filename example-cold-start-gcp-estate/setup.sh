#!/usr/bin/env bash
# Stand up the Quillfield estate in a real Google Cloud project, then forget
# the state.
#
#   bash setup.sh --project <project id> [--keep-state <dir>]
#
# Each folder is copied to a temporary directory outside the repository and
# applied there with stock terraform. A generated standup_override.tf in each
# copy replaces the cloud block with a local backend and points every
# terraform_remote_state read at the upstream folder's local state. In the copy
# only, each private-registry module block is rewritten to its source under
# modules/ (see qfl_localize_registry_modules). The notifications folder is
# applied twice, once per workspace (stage and prod), from two copies with
# their own local state and their own .tfvars file. When every folder is
# applied the state files are copied to <dir> (the answer key) and the
# temporary directory is deleted. The estate folder is never written to, and
# the project is left holding live resources that no state file the estate
# owns.
#
# Credentials come from gcloud. The access token is read into the environment
# for each folder and never written to a file. QFL_KEEP_WORK=1 leaves the
# temporary directory (state and overrides) behind.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"

usage() {
  echo "usage: bash setup.sh --project <project id> [--keep-state <dir>]" >&2
  exit 2
}

PROJECT_ARG=""
KEEP="${TMPDIR:-/tmp}/qfl-gcp-key"
while [ $# -gt 0 ]; do
  case "$1" in
    --project) PROJECT_ARG="${2:-}"; shift 2 ;;
    --keep-state) KEEP="${2:-}"; [ -n "$KEEP" ] || usage; shift 2 ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

qfl_need gcloud terraform openssl jq curl
qfl_refuse_other_project "$PROJECT_ARG"

mkdir -p "$KEEP"
KEEP="$(cd "$KEEP" && pwd)"
case "$KEEP/" in
  "$HERE"/*) echo "setup: --keep-state must be outside the estate folder" >&2; exit 2 ;;
esac

WORK="$(mktemp -d "${TMPDIR:-/tmp}/qfl-standup.XXXXXX")"
export QFL_ERR_FILE="$WORK/list-errors"
STATE="$WORK/state"
mkdir -p "$STATE" "$WORK/plugins"
cleanup() {
  cp "$STATE"/*.tfstate "$KEEP"/ 2>/dev/null || true
  if [ "${QFL_KEEP_WORK:-}" = 1 ]; then
    echo "setup: left $WORK in place (QFL_KEEP_WORK=1)"
  else
    rm -rf "$WORK"
  fi
}
trap cleanup EXIT

# Refuse if anything from an earlier stand-up is still there. Each service is
# asked directly.
found="$(qfl_existing)"
if [ -s "$QFL_ERR_FILE" ]; then
  echo "setup: could not list: $(tr '\n' ' ' <"$QFL_ERR_FILE"); refusing to guess" >&2
  exit 1
fi
if [ -n "$found" ]; then
  echo "setup: objects named $PREFIX-* (or made for the function) already exist:" >&2
  printf '%s\n' "$found" | sed 's/^/  /' >&2
  echo "setup: run teardown.sh first" >&2
  exit 1
fi

START="$(date +%s)"
echo
echo "Enabling APIs for the walk (they stay enabled)"
enabled="$(gcloud services list --enabled --project "$PROJECT" --format='value(config.name)')"
for api in $PRECONDITION_APIS; do
  if printf '%s\n' "$enabled" | grep -qx "$api"; then
    echo "  $api (already on)"
  else
    echo "  $api (turning on)"
    gcloud services enable "$api" --project "$PROJECT"
  fi
done
for api in $PRECONDITION_APIS; do
  for _ in $(seq 1 24); do
    gcloud services list --enabled --project "$PROJECT" --format='value(config.name)' | grep -qx "$api" && break
    sleep 5
  done
  gcloud services list --enabled --project "$PROJECT" --format='value(config.name)' | grep -qx "$api" || {
    echo "setup: $api did not turn on" >&2
    exit 1
  }
done

export TF_PLUGIN_CACHE_DIR="$WORK/plugins"
export TF_IN_AUTOMATION=1

# The workspace variables the hosted platform held. None has a default in code.
export TF_VAR_project="$PROJECT"
export TF_VAR_env="$ENV_NAME"
export TF_VAR_vpc_cidr="10.42.0.0/16"
TF_VAR_partner_api_token="$(openssl rand -hex 24)"
export TF_VAR_partner_api_token

for folder in "${FOLDERS[@]}"; do
  cp -R "$HERE/$folder" "$WORK/$folder"
done
for folder in "${MULTI_FOLDERS[@]}"; do
  for env in "${MULTI_ENVS[@]}"; do
    cp -R "$HERE/$folder" "$WORK/$folder.$env"
  done
done
cp -R "$HERE/modules" "$WORK/modules"
cp -R "$HERE/vendor" "$WORK/vendor"

# Init and apply one prepared copy. Extra arguments go to apply.
apply_copy() {
  local copy="$1" label="$2"
  shift 2
  # The token lasts about an hour; each folder gets its own.
  GOOGLE_OAUTH_ACCESS_TOKEN="$(qfl_token)"
  export GOOGLE_OAUTH_ACCESS_TOKEN
  terraform -chdir="$WORK/$copy" init -input=false -no-color >"$WORK/$copy.init.log" 2>&1 || {
    cat "$WORK/$copy.init.log" >&2
    echo "setup: terraform init failed in $label; run teardown.sh to remove what was made" >&2
    exit 1
  }
  # IAM is eventually consistent: a grant to an account created seconds
  # earlier can fail with "does not exist". A Firestore database id stays
  # blocked for a few minutes after a delete. Two more tries cover both.
  local attempt
  for attempt in 1 2 3; do
    if terraform -chdir="$WORK/$copy" apply -input=false -auto-approve -no-color "$@"; then
      return 0
    fi
    [ "$attempt" -lt 3 ] || break
    echo "setup: apply failed in $label (try $attempt of 3); retrying after 60s"
    sleep 60
    GOOGLE_OAUTH_ACCESS_TOKEN="$(qfl_token)"
    export GOOGLE_OAUTH_ACCESS_TOKEN
  done
  echo "setup: apply failed in $label; run teardown.sh to remove what was made" >&2
  exit 1
}

for folder in "${FOLDERS[@]}"; do
  echo
  echo "== $folder"
  case "$folder" in
    messaging) qfl_service_identity pubsub.googleapis.com ;;
    observability) qfl_service_identity monitoring.googleapis.com ;;
  esac
  qfl_write_override "$WORK/$folder" "$STATE" "$folder"
  qfl_localize_registry_modules "$WORK/$folder" "$WORK/modules"
  apply_copy "$folder" "$folder"
done

for folder in "${MULTI_FOLDERS[@]}"; do
  for env in "${MULTI_ENVS[@]}"; do
    echo
    echo "== $folder ($env)"
    if [ ! -f "$WORK/$folder.$env/$env.tfvars" ]; then
      echo "setup: $folder has no $env.tfvars" >&2
      exit 1
    fi
    qfl_write_override "$WORK/$folder.$env" "$STATE" "$folder.$env"
    qfl_localize_registry_modules "$WORK/$folder.$env" "$WORK/modules"
    # -var-file wins over the TF_VAR_env exported for the other folders.
    apply_copy "$folder.$env" "$folder ($env)" -var-file="$env.tfvars"
  done
done

# A hand edit the state cannot know: someone relabels the raw bucket's owning
# team in the console. The code sets team = data, so the first plan after an
# import shows it.
raw_bucket="$(terraform -chdir="$WORK/data" output -json bucket_names | jq -r .raw)"
gcloud storage buckets update "gs://$raw_bucket" --update-labels=team=data-oncall --project "$PROJECT" >/dev/null 2>&1
echo
echo "Hand edit: gs://$raw_bucket now carries team=data-oncall (the code says team=data)"

echo
echo "Resources in each folder's state (the answer key):"
total=0
for folder in "${FOLDERS[@]}"; do
  n="$(qfl_state_count "$STATE/$folder.tfstate")"
  printf '  %-26s %s\n' "$folder" "$n"
  total=$((total + n))
done
for folder in "${MULTI_FOLDERS[@]}"; do
  for env in "${MULTI_ENVS[@]}"; do
    n="$(qfl_state_count "$STATE/$folder.$env.tfstate")"
    printf '  %-26s %s\n' "$folder ($env)" "$n"
    total=$((total + n))
  done
done
printf '  %-26s %s\n' total "$total"

echo
echo "Applied in $(( $(date +%s) - START ))s. The state files are copied to $KEEP and the temporary copies discarded."
echo "The estate folder holds no state. Remove the estate with:"
echo "  bash $HERE/teardown.sh --project $PROJECT"
