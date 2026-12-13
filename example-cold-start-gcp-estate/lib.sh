# shellcheck shell=bash
# Sourced by setup.sh and teardown.sh; not run on its own.
#
# Shared by both: the names the estate uses, the project checks, the per-service
# listers, and the helpers that turn a copied folder into one that applies
# locally. Every lister asks the owning service, never Cloud Asset Inventory,
# which lags by a minute or more after a change.

PREFIX="qfl"
REGION="us-central1"
ENV_NAME="prod"
# Folders applied once, in dependency order, and folders applied once per
# environment. Each environment has <env>.tfvars committed beside its folder.
FOLDERS=(network identity data messaging app observability)
MULTI_FOLDERS=(notifications)
MULTI_ENVS=(stage prod)

# APIs setup turns on with gcloud for the walk itself. The folders turn on the
# rest through google_project_service. Both sets stay on after teardown.
PRECONDITION_APIS="cloudresourcemanager.googleapis.com serviceusage.googleapis.com cloudasset.googleapis.com"
# Every API the folders declare, for the teardown note.
ESTATE_APIS="compute dns iam iamcredentials bigquery firestore pubsub cloudfunctions cloudbuild run eventarc artifactregistry workflows secretmanager parametermanager monitoring networkmanagement"

qfl_need() {
  local tool
  for tool in "$@"; do
    command -v "$tool" >/dev/null || { echo "$0: $tool is not on PATH" >&2; exit 2; }
  done
}

# qfl_refuse_other_project <project>: the project must be the one gcloud is set
# to. Sets ACTIVE_PROJECT and PROJECT_NUMBER.
qfl_refuse_other_project() {
  local asked="$1"
  ACTIVE_PROJECT="$(gcloud config get-value project 2>/dev/null || true)"
  echo "project:  ${ACTIVE_PROJECT:-none} (gcloud default)"
  echo "region:   $REGION"
  if [ -z "$asked" ]; then
    echo "$0: pass --project ${ACTIVE_PROJECT:-<id>} to confirm this is the project to use" >&2
    exit 2
  fi
  if [ "$asked" != "$ACTIVE_PROJECT" ]; then
    echo "$0: --project $asked does not match the active project ${ACTIVE_PROJECT:-none}" >&2
    exit 2
  fi
  PROJECT="$asked"
  PROJECT_NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
  [ -n "$PROJECT_NUMBER" ] || { echo "$0: cannot read the number of project $PROJECT" >&2; exit 2; }
}

# qfl_token: an access token on stdout, never written to a file. Terraform
# reads it from GOOGLE_OAUTH_ACCESS_TOKEN; it lasts about an hour, so every
# folder gets a fresh one.
qfl_token() { gcloud auth print-access-token; }

# qfl_rest <method> <url>: one REST call with a fresh token; prints the body.
qfl_rest() {
  curl -sS --fail-with-body -X "$1" -H "Authorization: Bearer $(qfl_token)" \
    -H "x-goog-user-project: $PROJECT" -H 'Content-Type: application/json' "$2"
}

# qfl_wait_op <url of a long-running operation>: poll until done.
qfl_wait_op() {
  local i out
  for i in $(seq 1 60); do
    out="$(qfl_rest GET "$1" 2>/dev/null || true)"
    if [ "$(printf '%s' "$out" | jq -r '.done // false' 2>/dev/null)" = true ]; then
      return 0
    fi
    sleep 5
  done
  return 1
}

# --- listers ---------------------------------------------------------------

# Labels of listers that failed for a reason other than a disabled API, one per
# line. A file, because the listers run inside pipelines.
QFL_ERR_FILE="${QFL_ERR_FILE:-/dev/null}"
_DISABLED='has not been used|is disabled|SERVICE_DISABLED|not enabled|API .* not enabled'

# _ours: read names on stdin, keep the ones the estate owns (a qfl- or qfl_
# name at the start or after a slash).
_ours() { grep -E "(^|/)${PREFIX}[-_]" || true; }

# _gc <label> <command...>: run a lister. A service whose API is off holds
# nothing. Any other failure is recorded, so a verification never passes on a
# call that did not work.
_gc() {
  local label="$1" out rc=0
  shift
  out="$("$@" 2>&1 </dev/null)" || rc=$?
  if [ "$rc" -ne 0 ]; then
    if ! printf '%s' "$out" | grep -Eq "$_DISABLED"; then
      echo "$label" >>"$QFL_ERR_FILE"
      echo "  could not list $label" >&2
    fi
    return 0
  fi
  printf '%s\n' "$out" | sed '/^$/d'
}

# _rest_names <label> <url> <jq filter>: names from a REST list.
_rest_names() {
  local label="$1" url="$2" filter="$3" out rc=0
  out="$(qfl_rest GET "$url" 2>&1)" || rc=$?
  if [ "$rc" -ne 0 ]; then
    if ! printf '%s' "$out" | grep -Eq "$_DISABLED"; then
      echo "$label" >>"$QFL_ERR_FILE"
      echo "  could not list $label" >&2
    fi
    return 0
  fi
  printf '%s' "$out" | jq -r "$filter" 2>/dev/null | sed '/^$/d'
}

# One function per service: names of the estate's objects, one per line.
l_networks()       { _gc networks gcloud compute networks list --project "$PROJECT" --format='value(name)' | _ours; }
l_subnets()        { _gc subnetworks gcloud compute networks subnets list --project "$PROJECT" --format='value(name)' | _ours; }
l_routers()        { _gc routers gcloud compute routers list --project "$PROJECT" --format='value(name)' | _ours; }
l_routes()         { _gc routes gcloud compute routes list --project "$PROJECT" --format='value(name)' | _ours; }
l_firewalls()      { _gc firewalls gcloud compute firewall-rules list --project "$PROJECT" --format='value(name)' | _ours; }
l_templates()      { _gc templates gcloud compute instance-templates list --project "$PROJECT" --format='value(name)' | _ours; }
l_zones()          { _gc dns-zones gcloud dns managed-zones list --project "$PROJECT" --format='value(name)' | _ours; }
l_accounts()       { _gc service-accounts gcloud iam service-accounts list --project "$PROJECT" --format='value(email)' | _ours; }
l_roles()          { _gc custom-roles gcloud iam roles list --project "$PROJECT" --format='value(name)' | _ours; }
l_buckets()        { _gc buckets gcloud storage buckets list --project "$PROJECT" --format='value(name)' | _ours; }
l_datasets()       { _rest_names datasets "https://bigquery.googleapis.com/bigquery/v2/projects/$PROJECT/datasets" '.datasets[]?.datasetReference.datasetId' | _ours; }
l_firestore()      { _gc firestore gcloud firestore databases list --project "$PROJECT" --format='value(name)' | _ours; }
l_topics()         { _gc topics gcloud pubsub topics list --project "$PROJECT" --format='value(name)' | _ours; }
l_subscriptions()  { _gc subscriptions gcloud pubsub subscriptions list --project "$PROJECT" --format='value(name)' | _ours; }
l_functions()      { _gc functions gcloud functions list --v2 --regions "$REGION" --project "$PROJECT" --format='value(name)' | _ours; }
l_run()            { _gc run-services gcloud run services list --region "$REGION" --project "$PROJECT" --format='value(metadata.name)' | _ours; }
l_triggers()       { _gc eventarc-triggers gcloud eventarc triggers list --location "$REGION" --project "$PROJECT" --format='value(name)' | _ours; }
l_workflows()      { _gc workflows gcloud workflows list --location "$REGION" --project "$PROJECT" --format='value(name)' | _ours; }
l_secrets()        { _gc secrets gcloud secrets list --project "$PROJECT" --format='value(name)' | _ours; }
l_parameters()     { _rest_names parameters "https://parametermanager.googleapis.com/v1/projects/$PROJECT/locations/global/parameters" '.parameters[]?.name' | _ours; }
l_repositories()   { _gc repositories gcloud artifacts repositories list --location "$REGION" --project "$PROJECT" --format='value(name)' | _ours; }
l_metrics()        { _gc log-metrics gcloud logging metrics list --project "$PROJECT" --format='value(name)' | _ours; }
l_sinks()          { _gc log-sinks gcloud logging sinks list --project "$PROJECT" --format='value(name)' | _ours; }
l_policies()       { _rest_names alert-policies "https://monitoring.googleapis.com/v3/projects/$PROJECT/alertPolicies" '.alertPolicies[]? | select(.displayName | startswith("qfl-")) | .name'; }
l_channels()       { _rest_names notification-channels "https://monitoring.googleapis.com/v3/projects/$PROJECT/notificationChannels" '.notificationChannels[]? | select(.displayName | startswith("qfl-")) | .name'; }
l_flowlogs()       { _rest_names flow-logs "https://networkmanagement.googleapis.com/v1/projects/$PROJECT/locations/global/vpcFlowLogsConfigs" '.vpcFlowLogsConfigs[]?.name' | _ours; }
# Objects a service makes for the function, not named for the estate.
l_function_side()  {
  _gc gcf-artifacts gcloud artifacts repositories list --location "$REGION" --project "$PROJECT" --format='value(name)' | grep -E '(^|/)gcf-artifacts$' || true
  _gc gcf-sources gcloud storage buckets list --project "$PROJECT" --format='value(name)' | grep -E '^gcf-v2-sources-' || true
}
# Project IAM members and roles that belong to the estate.
l_project_iam() {
  _gc project-iam gcloud projects get-iam-policy "$PROJECT" --format=json |
    jq -r --arg p "$PREFIX" '.bindings[]? | .role as $r | .members[]? |
      select((startswith("serviceAccount:" + $p + "-")) or ($r | test("/roles/" + $p + "_"))) | $r + " " + .' 2>/dev/null || true
}

# qfl_existing: every object the estate owns, as "<kind> <name>" lines.
qfl_existing() {
  : >"$QFL_ERR_FILE"
  local kind fn
  for kind in network:l_networks subnetwork:l_subnets router:l_routers route:l_routes firewall:l_firewalls \
    instance-template:l_templates dns-zone:l_zones service-account:l_accounts custom-role:l_roles \
    project-iam:l_project_iam bucket:l_buckets bigquery-dataset:l_datasets firestore-database:l_firestore \
    topic:l_topics subscription:l_subscriptions function:l_functions run-service:l_run eventarc-trigger:l_triggers \
    workflow:l_workflows secret:l_secrets parameter:l_parameters artifact-repository:l_repositories \
    log-metric:l_metrics log-sink:l_sinks alert-policy:l_policies notification-channel:l_channels \
    flow-logs-config:l_flowlogs function-side-object:l_function_side; do
    fn="${kind#*:}"
    "$fn" | sed "s/^/${kind%%:*} /"
  done
}

# --- terraform copies --------------------------------------------------------

# qfl_state_count <state file>: managed resource instances in a state file.
qfl_state_count() {
  jq '[.resources[] | select(.mode == "managed") | .instances | length] | add // 0' "$1"
}

# qfl_write_override <dir> <state dir> <state name>: a generated override that
# replaces the cloud block with a local backend and points every
# terraform_remote_state read at the upstream folder's local state file.
qfl_write_override() {
  local dir="$1" state="$2" name="$3" upstream
  {
    cat <<OVERRIDE
# Generated by setup.sh for the stand-up only. Never committed.
terraform {
  backend "local" {
    path = "$state/$name.tfstate"
  }
}
OVERRIDE
    # Each remote_state read is named after the folder it reads.
    for upstream in $(cat "$dir"/*.tf | sed -n 's/^data "terraform_remote_state" "\([a-z0-9_-]*\)".*/\1/p'); do
      if [ ! -f "$state/$upstream.tfstate" ]; then
        echo "setup: $dir reads $upstream, which has no state yet" >&2
        return 1
      fi
      cat <<OVERRIDE

data "terraform_remote_state" "$upstream" {
  backend = "local"

  config = {
    path = "$state/$upstream.tfstate"
  }
}
OVERRIDE
    done
  } >"$dir/standup_override.tf"
}

# qfl_localize_registry_modules <dir> <modules dir>: in the copy only, rewrite
# each private-registry module block to its source under <modules dir>. An
# override file cannot do this: terraform refuses a local source on a module
# block that also carries a version, and an override can replace the version
# but not remove it. The committed folder keeps its registry source.
qfl_localize_registry_modules() {
  local dir="$1" modules="$2" file name
  for file in "$dir"/*.tf; do
    grep -q '^[[:space:]]*source[[:space:]]*=[[:space:]]*"platform\.example\.com/' "$file" || continue
    for name in $(sed -n 's#^[[:space:]]*source[[:space:]]*=[[:space:]]*"platform\.example\.com/[^/]*/\([^/]*\)/google".*#\1#p' "$file" | sort -u); do
      if [ ! -d "$modules/$name" ]; then
        echo "setup: $dir uses registry module $name, which has no source under $modules" >&2
        return 1
      fi
    done
    awk '
      /^module "/ { in_module = 1 }
      in_module && /^}/ { in_module = 0 }
      in_module && /^[[:space:]]*source[[:space:]]*=[[:space:]]*"platform\.example\.com\// {
        split($0, quoted, "\""); split(quoted[2], path, "/")
        print "  source = \"../modules/" path[3] "\""
        next
      }
      in_module && /^[[:space:]]*version[[:space:]]*=/ { next }
      { print }
    ' "$file" >"$file.standup"
    mv "$file.standup" "$file"
  done
}

# qfl_service_identity <api>: ask Google to create the service agent an API
# uses, so a grant to it in the first apply finds it. The agents belong to
# Google and stay in the project.
qfl_service_identity() {
  qfl_rest POST "https://serviceusage.googleapis.com/v1beta1/projects/$PROJECT_NUMBER/services/$1:generateServiceIdentity" >/dev/null 2>&1 || true
}
