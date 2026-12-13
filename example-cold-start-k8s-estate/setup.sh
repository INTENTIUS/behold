#!/usr/bin/env bash
# Stand up the big Kubernetes estate on a local kind cluster, then forget the
# state.
#
#   bash setup.sh [--keep-state <dir>] [--context kind-qfl-coldstart-big]
#
# Creates the kind cluster qfl-coldstart-big and applies the folders to it from
# temporary copies outside the repository, with local backends, in dependency
# order: platform, access, edge, orders, shipments, observability, then
# notifications twice (stage, prod). The estate folder is never written to.
# The state files are the answer key: they are copied to <dir> (default
# ${TMPDIR:-/tmp}/qfl-coldstart-big-key) as <folder>.tfstate and
# notifications.<env>.tfstate, and the temporary copies are deleted. Nothing is
# removed from the cluster.
#
# Only the context kind-qfl-coldstart-big is ever used; any other --context is
# refused. Terraform and Helm get a kubeconfig cut down to that one context.
# No cloud is contacted. The node image, the providers and the two charts are
# pulled from their public registries.
#
# QFL_KEEP_WORK=1 leaves the temporary directory (state and overrides) behind.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"

usage() {
  echo "usage: bash setup.sh [--keep-state <dir>] [--context $CONTEXT]" >&2
  exit 2
}

KEEP="${TMPDIR:-/tmp}/qfl-coldstart-big-key"
ASKED="$CONTEXT"
while [ $# -gt 0 ]; do
  case "$1" in
    --keep-state) KEEP="${2:-}"; [ -n "$KEEP" ] || usage; shift 2 ;;
    --context) ASKED="${2:-}"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done
qfl_refuse_other_context "$ASKED"
qfl_need kind kubectl terraform docker jq

case "$(kind version)" in
  *"kind $KIND_VERSION_PREFIX"*) ;;
  *) echo "setup: $(kind version); the node image below is kind v0.32's default, so use kind v0.32.x" >&2; exit 2 ;;
esac

if kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
  echo "setup: kind cluster $CLUSTER already exists; run teardown.sh first" >&2
  exit 1
fi

echo "kind:     $(kind version)"
echo "image:    $NODE_IMAGE"
kind create cluster --name "$CLUSTER" --image "$NODE_IMAGE" --wait 180s

KC=(kubectl --context "$CONTEXT")
qfl_assert_cluster
if [ -n "$("${KC[@]}" get all,configmaps,secrets,namespaces -A -l demo=qfl-k8s -o name 2>/dev/null)" ]; then
  echo "setup: objects labelled demo=qfl-k8s already exist in $CONTEXT; refusing" >&2
  exit 1
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/qfl-standup.XXXXXX")"
STATE="$WORK/state"
mkdir -p "$STATE" "$WORK/plugins"
cleanup() {
  mkdir -p "$KEEP" && cp "$STATE"/*.tfstate "$KEEP"/ 2>/dev/null || true
  if [ "${QFL_KEEP_WORK:-}" = 1 ]; then
    echo "setup: left $WORK in place (QFL_KEEP_WORK=1)"
  else
    rm -rf "$WORK"
  fi
}
trap cleanup EXIT

qfl_scoped_kubeconfig "$WORK/kubeconfig"
export KUBE_CONFIG_PATH="$WORK/kubeconfig"
export TF_PLUGIN_CACHE_DIR="$WORK/plugins"
export TF_IN_AUTOMATION=1

# The workspace variables the hosted platform held. None has a default in code.
export TF_VAR_kube_context="$CONTEXT"
export TF_VAR_env="prod"

for folder in "${FOLDERS[@]}"; do
  cp -R "$HERE/$folder" "$WORK/$folder"
done
for folder in "${MULTI_FOLDERS[@]}"; do
  for env in "${MULTI_ENVS[@]}"; do
    cp -R "$HERE/$folder" "$WORK/$folder.$env"
  done
done
cp -R "$HERE/modules" "$WORK/modules"

# Init and apply one prepared copy. Extra arguments go to apply.
apply_copy() {
  local copy="$1" label="$2"
  shift 2
  terraform -chdir="$WORK/$copy" init -input=false -no-color >"$WORK/$copy.init.log" 2>&1 || {
    cat "$WORK/$copy.init.log" >&2
    echo "setup: terraform init failed in $label; run teardown.sh to remove the cluster" >&2
    exit 1
  }
  if ! terraform -chdir="$WORK/$copy" apply -input=false -auto-approve -no-color "$@"; then
    echo "setup: apply failed in $label; run teardown.sh to remove the cluster" >&2
    exit 1
  fi
}

for folder in "${FOLDERS[@]}"; do
  echo
  echo "== $folder"
  qfl_write_override "$WORK/$folder" "$STATE" "$folder"
  qfl_localize_registry_modules "$WORK/$folder" "$WORK/modules"
  apply_copy "$folder" "$folder"
  if [ "$folder" = platform ]; then
    # kubernetes_manifest in shipments plans against the served kind.
    "${KC[@]}" wait --for condition=established --timeout=60s \
      crd/shipmentroutes.quillfield.example.com
  fi
  if [ "$folder" = orders ]; then
    # One Job by hand, so the cluster holds a Job and a Pod the CronJob made.
    "${KC[@]}" -n qfl-orders create job qfl-orders-reconcile-manual --from=cronjob/qfl-orders-reconcile
  fi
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

echo
echo "Waiting for the workloads"
for ns in qfl-orders qfl-shipments qfl-prod-notify qfl-stage-notify; do
  "${KC[@]}" -n "$ns" wait --for=condition=Available deployment --all --timeout=180s 2>/dev/null || true
done
"${KC[@]}" -n qfl-shipments rollout status statefulset/qfl-route-cache --timeout=180s
"${KC[@]}" -n qfl-orders wait --for=condition=Complete job/qfl-orders-reconcile-manual --timeout=120s || true

# Two hazards the state cannot hold.
# The legacy ConfigMap is another owner's: its tofu-estate label names a
# different estate.
"${KC[@]}" -n qfl-orders create configmap qfl-orders-legacy --from-literal=note=kept-for-billing
"${KC[@]}" -n qfl-orders label configmap qfl-orders-legacy tofu-estate=billing-prod \
  app.kubernetes.io/part-of=quillfield demo=qfl-k8s
# A hand edit rewrites a label the code sets, as kubectl apply of an older file
# or a GitOps tool does.
"${KC[@]}" -n qfl-orders label configmap qfl-orders-settings --overwrite \
  quillfield.example.com/team=orders-oncall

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
echo "Applied. The state files are copied to $KEEP and the temporary copies discarded."
echo "The estate folder holds no state. Context: $CONTEXT. Tear down with: bash teardown.sh"
