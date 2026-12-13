#!/usr/bin/env bash
# Delete everything setup.sh made, without any state.
#
#   bash teardown.sh --subscription <guid> [--keep-state <dir>]
#
# Finds the estate by the demo=qfl-az tag together with the qfl- name prefix
# (or the network group's mixed-case Quillfield- prefix). Removes, in this
# order: the management lock, the diagnostic settings, the flow log in
# NetworkWatcherRG, the role assignments, then the custom role definitions
# (subscription objects that no group deletes); force-deletes the Log
# Analytics workspaces (a plain delete leaves them soft-deleted for 14 days,
# holding the name); deletes the groups and waits; purges the Key Vault, which
# a delete leaves soft-deleted for 7 days, holding the name; and removes
# NetworkWatcher_eastus2 when setup recorded (in <dir>/watcher.txt) that the
# estate's virtual network made it. It leaves NetworkWatcherRG and any watcher
# that existed before. Ends by listing groups, tagged resources, flow logs,
# soft-deleted vaults and workspaces, custom roles and role assignments; exit
# 1, naming each, if anything is left. Registered providers stay registered.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"

usage() {
  echo "usage: bash teardown.sh --subscription <guid> [--keep-state <dir>]" >&2
  exit 2
}

SUBSCRIPTION=""
KEEP="${TMPDIR:-/tmp}/qfl-azure-key"
while [ $# -gt 0 ]; do
  case "$1" in
    --subscription) SUBSCRIPTION="${2:-}"; shift 2 ;;
    --keep-state) KEEP="${2:-}"; [ -n "$KEEP" ] || usage; shift 2 ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

qfl_need az
qfl_confirm_subscription "$SUBSCRIPTION"

FAILURES=0
try() {
  if ! "$@" >/dev/null; then
    echo "  failed: $*" >&2
    FAILURES=$((FAILURES + 1))
  fi
}

# A group counts only with both a prefix and the tag. A group with one of them
# is reported at the end and left alone.
groups="$(qfl_groups)"
group_re="$(printf '%s\n' $groups | paste -sd'|' -)"

echo
echo "Removing"
[ -n "$groups" ] || echo "  no group with the $PREFIX- prefix tagged demo=$TAG"

for g in $groups; do
  for id in $(az lock list --resource-group "$g" --query "[?starts_with(name, '$PREFIX-')].id" --output tsv); do
    echo "  lock $id"
    try az lock delete --ids "$id"
  done
done

# Diagnostic settings outlive their target, so they go before it.
for g in $groups; do
  for target in $(az resource list --resource-group "$g" \
    --query "[?type=='Microsoft.Network/virtualNetworks' || type=='Microsoft.ServiceBus/namespaces'].id" --output tsv) \
    $(az resource list --resource-group "$g" --query "[?type=='Microsoft.Storage/storageAccounts'].id" --output tsv | sed 's#$#/blobServices/default#'); do
    for name in $(az monitor diagnostic-settings list --resource "$target" --query "[?starts_with(name, '$PREFIX-')].name" --output tsv 2>/dev/null || true); do
      echo "  diagnostic setting $name on $target"
      try az monitor diagnostic-settings delete --name "$name" --resource "$target"
    done
  done
done

# The flow log lives in the platform's group, not the estate's.
for name in $(az network watcher flow-log list --location "$LOCATION" --query "[?starts_with(name, '$PREFIX-')].name" --output tsv 2>/dev/null || true); do
  echo "  flow log $name"
  try az network watcher flow-log delete --location "$LOCATION" --name "$name"
done

# Role assignments in the estate's groups, and any anywhere that use one of
# its custom roles. Ids and scopes only: nothing about who holds them.
if [ -n "$groups" ]; then
  assignments="$(az role assignment list --all --query "[].[id, scope, roleDefinitionName]" --output tsv |
    awk -F'\t' -v re="/resourcegroups/($(printf '%s' "$group_re" | tr 'A-Z' 'a-z'))(/|\$)" -v p="$PREFIX-" \
      'tolower($2) ~ re || index($3, p) == 1 {print $1}')"
  for id in $assignments; do
    echo "  role assignment $id"
    try az role assignment delete --ids "$id"
  done
fi

for ws_group in $groups; do
  for ws in $(az monitor log-analytics workspace list --resource-group "$ws_group" --query "[?starts_with(name, '$PREFIX-')].name" --output tsv); do
    echo "  workspace $ws (forced, so it is not kept soft-deleted)"
    try az monitor log-analytics workspace delete --resource-group "$ws_group" --workspace-name "$ws" --force true --yes
  done
done

# The vaults, named now, because the group delete takes them out of the lists.
vaults="$(for g in $groups; do az keyvault list --resource-group "$g" --query "[?starts_with(name, '$PREFIX-')].name" --output tsv; done)"

for g in $groups; do
  echo "  resource group $g and everything in it"
  try az group delete --name "$g" --yes --no-wait
done
for g in $groups; do
  az group wait --name "$g" --deleted --timeout 3600 >/dev/null 2>&1 || true
done

for v in $vaults; do
  echo "  purge vault $v"
  try az keyvault purge --name "$v" --location "$LOCATION"
done

# Custom roles, once nothing is assigned to them.
for attempt in 1 2 3; do
  roles="$(az role definition list --custom-role-only true --query "[?starts_with(roleName, '$PREFIX-')].name" --output tsv)"
  [ -n "$roles" ] || break
  for r in $roles; do
    echo "  role definition $r"
    az role definition delete --name "$r" >/dev/null 2>&1 || true
  done
  sleep 15
done

watcher_record="$KEEP/watcher.txt"
if [ -f "$watcher_record" ] && [ "$(cat "$watcher_record")" = absent ]; then
  wid="$(az network watcher list --query "[?name=='$WATCHER'].id" --output tsv)"
  if [ -n "$wid" ]; then
    echo "  $WATCHER (made by the estate's virtual network)"
    try az resource delete --ids "$wid"
  fi
elif [ ! -f "$watcher_record" ]; then
  echo "  $WATCHER left alone: no $watcher_record to say whether the estate made it"
fi

# What is left. Resource Graph lags deletes, so only ARM reads count here.
leftovers() {
  az group list --query "[?starts_with(name, '$PREFIX-') || starts_with(name, 'Quillfield-') || tags.demo == '$TAG'].['resource group', name]" --output tsv
  az resource list --tag "demo=$TAG" --query '[].["resource", id]' --output tsv
  az network watcher flow-log list --location "$LOCATION" --query "[?starts_with(name, '$PREFIX-')].['flow log', id]" --output tsv 2>/dev/null || true
  az keyvault list-deleted --query "[?starts_with(name, '$PREFIX-')].['soft-deleted vault', name]" --output tsv
  az monitor log-analytics workspace list-deleted-workspaces --query "[?starts_with(name, '$PREFIX-')].['soft-deleted workspace', id]" --output tsv
  az role definition list --custom-role-only true --query "[?starts_with(roleName, '$PREFIX-')].['role definition', name]" --output tsv
  az role assignment list --all --query "[?starts_with(roleDefinitionName, '$PREFIX-')].['role assignment', id]" --output tsv
  if [ -f "$watcher_record" ] && [ "$(cat "$watcher_record")" = absent ]; then
    az network watcher list --query "[?name=='$WATCHER'].['network watcher', id]" --output tsv
  fi
}

echo
left=""
for attempt in 1 2 3 4 5 6; do
  left="$(leftovers | sed '/^$/d' | sort -u)"
  [ -z "$left" ] && break
  if [ "$attempt" -lt 6 ]; then
    echo "Still listed, checking again in 20s ($attempt/6)"
    sleep 20
  fi
done

if [ -n "$left" ]; then
  echo "teardown: these are still there:" >&2
  printf '%s\n' "$left" | sed 's/^/  /' >&2
  echo "teardown: $FAILURES deletes failed; run teardown.sh again, or remove these by hand" >&2
  exit 1
fi
echo "Nothing tagged demo=$TAG or named $PREFIX-* is left. NetworkWatcherRG is untouched."
