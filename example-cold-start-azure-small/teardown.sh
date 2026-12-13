#!/usr/bin/env bash
# Delete everything setup.sh made, without any state.
#
#   bash teardown.sh --subscription <guid>
#
# Finds the estate by its demo=cs1 tag together with the cs1- name prefix. It
# removes the role assignments under the group, force-deletes the Log
# Analytics workspace (a plain delete leaves it soft-deleted for 14 days,
# holding its name), then deletes the resource group and waits. Ends by
# listing groups, tagged resources, soft-deleted workspaces and role
# assignments with a cs1 scope; exit 1, naming each, if anything is left.
# Resource providers that setup.sh registered stay registered.
set -euo pipefail

PREFIX="cs1"
GROUP="$PREFIX-rg"

usage() {
  echo "usage: bash teardown.sh --subscription <guid>" >&2
  exit 2
}

SUBSCRIPTION=""
while [ $# -gt 0 ]; do
  case "$1" in
    --subscription) SUBSCRIPTION="${2:-}"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

command -v az >/dev/null || { echo "teardown: az is not on PATH" >&2; exit 2; }

current="$(az account show --query id --output tsv)"
echo "subscription: $current ($(az account show --query name --output tsv))"
if [ -z "$SUBSCRIPTION" ]; then
  echo "teardown: pass --subscription $current to confirm this is the subscription to use" >&2
  exit 2
fi
if [ "$SUBSCRIPTION" != "$current" ]; then
  echo "teardown: --subscription $SUBSCRIPTION does not match the az login's subscription $current" >&2
  exit 2
fi

FAILURES=0
try() {
  if ! "$@" >/dev/null; then
    echo "  failed: $*" >&2
    FAILURES=$((FAILURES + 1))
  fi
}

# A group counts only with both the name prefix and the tag. A group with one
# of them is reported at the end and left alone.
groups="$(az group list --tag "demo=$PREFIX" --query "[?starts_with(name, '$PREFIX-')].name" --output tsv)"

echo
echo "Removing"
for g in $groups; do
  echo "  role assignments under $g"
  for id in $(az role assignment list --all --query "[?contains(scope, '/resourceGroups/$g/')].id" --output tsv); do
    echo "    $id"
    try az role assignment delete --ids "$id"
  done
  for ws in $(az monitor log-analytics workspace list --resource-group "$g" \
    --query "[?starts_with(name, '$PREFIX-')].name" --output tsv); do
    echo "  workspace $ws (forced, so it is not kept soft-deleted)"
    try az monitor log-analytics workspace delete --resource-group "$g" --workspace-name "$ws" --force true --yes
  done
  echo "  resource group $g and everything in it"
  try az group delete --name "$g" --yes
done
[ -n "$groups" ] || echo "  nothing: no group named $PREFIX-* tagged demo=$PREFIX"

# What is left. Resource Graph lags deletes, so only ARM reads count here.
leftovers() {
  az group list --query "[?starts_with(name, '$PREFIX-') || tags.demo == '$PREFIX'].['resource group', name]" --output tsv
  az resource list --tag "demo=$PREFIX" --query '[].["resource", id]' --output tsv
  az resource list --query "[?starts_with(name, '$PREFIX-') || starts_with(name, '$PREFIX')].['resource', id]" --output tsv |
    grep -i "/resourceGroups/$GROUP/" || true
  az monitor log-analytics workspace list-deleted-workspaces \
    --query "[?starts_with(name, '$PREFIX-')].['soft-deleted workspace', id]" --output tsv
  az role assignment list --all --query "[?contains(scope, '/resourceGroups/$GROUP')].['role assignment', id]" --output tsv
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
echo "Nothing tagged demo=$PREFIX or named $PREFIX-* is left."
