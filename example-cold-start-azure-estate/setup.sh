#!/usr/bin/env bash
# Stand up the Quillfield estate in a real Azure subscription, then forget the state.
#
#   bash setup.sh --subscription <guid> [--keep-state <dir>] [--work-dir <dir>] [--resume]
#
# Each root is copied to a temporary directory outside the repository and
# applied there with stock terraform, signed in through the az CLI. A
# generated standup_override.tf in each copy replaces the cloud block with a
# local backend and points every terraform_remote_state read at the upstream
# root's local state. In the copy only, each private-registry module block is
# rewritten to its source under modules/ (see qfl_localize_registry_modules).
# The notifications root is applied twice, once per workspace (stage and
# prod), from two copies with their own local state and their own .tfvars
# file. When every root is applied, setup makes one hand edit, copies the
# state files to <dir> (the answer keys) and deletes the temporary directory.
# The repository is never written to, and the subscription is left holding
# live resources that no state file owns.
#
# --work-dir <dir> uses a directory you name for the copies and keeps it,
# state and all, so nothing is deleted. It must be empty or absent, unless
# --resume continues a stand-up that stopped part way: roots that finished are
# skipped and the rest are applied again from the current code.
#
# Registers the resource providers the estate needs, which teardown.sh does
# not undo, and waits for each to report Registered.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"
ENV_NAME="prod"

usage() {
  echo "usage: bash setup.sh --subscription <guid> [--keep-state <dir>] [--work-dir <dir> [--resume]]" >&2
  exit 2
}

SUBSCRIPTION=""
# The state files are copied to <dir> before they are discarded: an answer key
# for checking a walk's result, kept away from the walk. They are named
# <root>.tfstate, or <root>.<env>.tfstate for a root deployed as several
# workspaces. teardown.sh reads watcher.txt from the same directory.
KEEP="${TMPDIR:-/tmp}/qfl-azure-key"
WORK_DIR=""
RESUME=0
while [ $# -gt 0 ]; do
  case "$1" in
    --subscription) SUBSCRIPTION="${2:-}"; shift 2 ;;
    --keep-state) KEEP="${2:-}"; [ -n "$KEEP" ] || usage; shift 2 ;;
    --work-dir) WORK_DIR="${2:-}"; [ -n "$WORK_DIR" ] || usage; shift 2 ;;
    --resume) RESUME=1; shift ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

qfl_need az terraform jq openssl ssh-keygen
qfl_confirm_subscription "$SUBSCRIPTION"
export ARM_SUBSCRIPTION_ID="$SUBSCRIPTION"

if ! az extension show --name resource-graph >/dev/null 2>&1; then
  echo "setup: the lister needs the az resource-graph extension: az extension add --name resource-graph" >&2
  exit 2
fi

# Refuse if anything from an earlier stand-up is still there, including a
# vault or workspace that is soft-deleted and still holds its name, and a
# custom role (those names are unique in the tenant).
existing=""
[ "$RESUME" = 1 ] || existing="$(
  az group list --query "[?starts_with(name, '$PREFIX-') || starts_with(name, 'Quillfield-') || tags.demo == '$TAG'].name" --output tsv
  az resource list --tag "demo=$TAG" --query '[].id' --output tsv
  az keyvault list-deleted --query "[?starts_with(name, '$PREFIX-')].name" --output tsv
  az monitor log-analytics workspace list-deleted-workspaces --query "[?starts_with(name, '$PREFIX-')].name" --output tsv
  az role definition list --custom-role-only true --query "[?starts_with(roleName, '$PREFIX-')].roleName" --output tsv
)"
if [ -n "$existing" ]; then
  echo "setup: objects from an earlier stand-up are still there:" >&2
  printf '%s\n' "$existing" | sed '/^$/d; s/^/  /' >&2
  echo "setup: run teardown.sh first" >&2
  exit 1
fi

# Whether the regional Network Watcher is already here. The first virtual
# network in a region makes it, so teardown needs to know who owns it.
if [ -n "$(az network watcher list --query "[?name=='$WATCHER'].id" --output tsv)" ]; then
  watcher_before=existed
else
  watcher_before=absent
fi
if [ "$RESUME" = 1 ] && [ -f "${WORK_DIR:-/nonexistent}/watcher.before" ]; then
  watcher_before="$(cat "$WORK_DIR/watcher.before")"
fi
echo "watcher:      $WATCHER $watcher_before"

echo
echo "Registering providers"
for ns in "${PROVIDERS[@]}"; do
  state="$(az provider show --namespace "$ns" --query registrationState --output tsv)"
  if [ "$state" != "Registered" ]; then
    echo "  registering $ns (was $state)"
    az provider register --namespace "$ns" >/dev/null
  fi
done
for ns in "${PROVIDERS[@]}"; do
  state=""
  for _ in $(seq 1 60); do
    state="$(az provider show --namespace "$ns" --query registrationState --output tsv)"
    [ "$state" = "Registered" ] && break
    sleep 10
  done
  if [ "$state" != "Registered" ]; then
    echo "setup: $ns is still $state after 10 minutes" >&2
    exit 1
  fi
done
echo "  all ${#PROVIDERS[@]} Registered"

if [ -n "$WORK_DIR" ]; then
  if [ "$RESUME" = 0 ] && [ -d "$WORK_DIR" ] && [ -n "$(ls -A "$WORK_DIR")" ]; then
    echo "setup: --work-dir $WORK_DIR is not empty" >&2
    exit 2
  fi
  mkdir -p "$WORK_DIR"
  WORK="$(cd "$WORK_DIR" && pwd)"
else
  WORK="$(mktemp -d "${TMPDIR:-/tmp}/qfl-standup.XXXXXX")"
fi
printf '%s\n' "$watcher_before" >"$WORK/watcher.before"
cleanup() {
  if [ -d "$WORK/state" ]; then
    mkdir -p "$KEEP" && cp "$WORK"/state/*.tfstate "$KEEP"/ 2>/dev/null || true
    printf '%s\n' "$watcher_before" >"$KEEP/watcher.txt" 2>/dev/null || true
  fi
  [ -n "$WORK_DIR" ] || rm -rf "$WORK"
}
trap cleanup EXIT

STATE="$WORK/state"
mkdir -p "$STATE" "$WORK/plugins"
export TF_PLUGIN_CACHE_DIR="${TF_PLUGIN_CACHE_DIR:-$WORK/plugins}"
export TF_IN_AUTOMATION=1

# done_marker <copy>: the file that says a root's apply finished.
done_marker() { echo "$STATE/$1.done"; }
for root in "${ROOTS[@]}"; do
  [ -f "$(done_marker "$root")" ] || { mkdir -p "$WORK/$root" && cp -R "$HERE/$root/." "$WORK/$root/"; }
done
for root in "${MULTI_ROOTS[@]}"; do
  for env in "${MULTI_ENVS[@]}"; do
    [ -f "$(done_marker "$root.$env")" ] || { mkdir -p "$WORK/$root.$env" && cp -R "$HERE/$root/." "$WORK/$root.$env/"; }
  done
done
mkdir -p "$WORK/modules" "$WORK/vendor"
cp -R "$HERE/modules/." "$WORK/modules/"
cp -R "$HERE/vendor/." "$WORK/vendor/"

# The workspace variables. None has a default in the code.
export TF_VAR_env="$ENV_NAME"
export TF_VAR_vpc_cidr="10.42.0.0/16"
if [ ! -f "$WORK/partner_token" ]; then
  (umask 077 && openssl rand -hex 24 >"$WORK/partner_token")
fi
TF_VAR_partner_api_token="$(cat "$WORK/partner_token")"
export TF_VAR_partner_api_token
[ -f "$WORK/ops_key" ] || ssh-keygen -q -t rsa -b 2048 -N '' -C qfl-ops -f "$WORK/ops_key"
TF_VAR_ops_ssh_public_key="$(cat "$WORK/ops_key.pub")"
export TF_VAR_ops_ssh_public_key

# Init and apply one prepared copy. Extra arguments go to apply. The app root
# is tried twice: the deployer's first Key Vault secret write can answer 403
# for minutes after its role assignment succeeds.
apply_copy() {
  local copy="$1" label="$2" attempts="${3:-1}" attempt=1
  shift 3 || shift $#
  terraform -chdir="$WORK/$copy" init -input=false -no-color >"$WORK/$copy.init.log" 2>&1 || {
    cat "$WORK/$copy.init.log" >&2
    echo "setup: terraform init failed in $label; run teardown.sh to remove what was made" >&2
    exit 1
  }
  while :; do
    # pipefail is on, so a failed apply fails the pipeline.
    if terraform -chdir="$WORK/$copy" apply -input=false -auto-approve -no-color "$@" 2>&1 | tee "$WORK/$copy.apply.log"; then
      : >"$(done_marker "$copy")"
      return 0
    fi
    if [ "$attempt" -lt "$attempts" ] && grep -Eq '403|Forbidden|AuthorizationFailed' "$WORK/$copy.apply.log"; then
      attempt=$((attempt + 1))
      echo "setup: $label hit an authorization error, probably RBAC still propagating; waiting 3 minutes, then once more" >&2
      sleep 180
      continue
    fi
    echo "setup: apply failed in $label; run teardown.sh to remove what was made" >&2
    exit 1
  done
}

for root in "${ROOTS[@]}"; do
  echo
  echo "== $root"
  if [ -f "$(done_marker "$root")" ]; then echo "  applied before; skipped"; continue; fi
  qfl_write_override "$WORK/$root" "$STATE" "$root"
  qfl_localize_registry_modules "$WORK/$root" "$WORK/modules"
  attempts=1
  [ "$root" = app ] && attempts=2
  apply_copy "$root" "$root" "$attempts"
  if [ "$root" = network ]; then
    # The regional watcher appears a little after the first virtual network.
    for _ in $(seq 1 24); do
      [ -n "$(az network watcher list --query "[?name=='$WATCHER'].id" --output tsv)" ] && break
      sleep 10
    done
    if [ -z "$(az network watcher list --query "[?name=='$WATCHER'].id" --output tsv)" ]; then
      echo "setup: $WATCHER did not appear after the virtual network; observability needs it" >&2
      exit 1
    fi
  fi
done

for root in "${MULTI_ROOTS[@]}"; do
  for env in "${MULTI_ENVS[@]}"; do
    echo
    echo "== $root ($env)"
    if [ -f "$(done_marker "$root.$env")" ]; then echo "  applied before; skipped"; continue; fi
    if [ ! -f "$WORK/$root.$env/$env.tfvars" ]; then
      echo "setup: $root has no $env.tfvars" >&2
      exit 1
    fi
    qfl_write_override "$WORK/$root.$env" "$STATE" "$root.$env"
    qfl_localize_registry_modules "$WORK/$root.$env" "$WORK/modules"
    # -var-file wins over the TF_VAR_env exported for the other roots.
    apply_copy "$root.$env" "$root ($env)" 1 -var-file="$env.tfvars"
  done
done

# A hand edit rewrites a tag the code sets, as an operator in the portal or an
# older script would. The next plan of messaging shows it as one change.
bus_id="$(jq -r '.resources[] | select(.type == "azurerm_servicebus_namespace") | .instances[0].attributes.id' "$STATE/messaging.tfstate")"
az tag update --resource-id "$bus_id" --operation Merge --tags team=integrations-oncall --output none
echo
echo "Hand edit: tag team=integrations-oncall on $bus_id"

echo
echo "Every root is applied. Resources in each root's state (the answer key), and in the subscription's groups:"
total=0
count_line() {
  local label="$1" file="$2" n
  n="$(qfl_state_count "$file")"
  printf '  %-26s %s\n' "$label" "$n"
  total=$((total + n))
}
for root in "${ROOTS[@]}"; do count_line "$root" "$STATE/$root.tfstate"; done
for root in "${MULTI_ROOTS[@]}"; do
  for env in "${MULTI_ENVS[@]}"; do count_line "$root ($env)" "$STATE/$root.$env.tfstate"; done
done
printf '  %-26s %s\n' total "$total"
echo
echo "Live, by group:"
for g in $(qfl_groups); do
  printf '  %-26s %s\n' "$g" "$(az resource list --resource-group "$g" --query 'length(@)' --output tsv)"
done
echo
echo "The state files are copied to $KEEP (the answer keys) when this script ends."
echo "The estate folder holds no state. Tear down with: bash $HERE/teardown.sh --subscription $SUBSCRIPTION --keep-state $KEEP"
