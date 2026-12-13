#!/usr/bin/env bash
# Stand up the small Cloudflare estate in a real account, then forget the
# state.
#
#   bash setup.sh --account <account id> --zone <zone name> [--keep-state <dir>]
#
# The root is copied to <dir>/work, outside the repository, and applied there
# with stock terraform. A generated standup_override.tf in the copy replaces
# the cloud block with a local backend whose file is the answer key,
# <dir>/small.tfstate (default ${TMPDIR:-/tmp}/cs1-cloudflare-key). The estate
# folder is never written to. The zone must already be in the account; its
# DNS records and rulesets are recorded in <dir> before anything is written,
# and only cs1- labels of it are created. Credentials come from the environment:
# CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. The answer key holds two
# secrets (the service token's client secret and the tunnel secret), so keep
# the folder private.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PREFIX="cs1"

usage() {
  echo "usage: bash setup.sh --account <account id> --zone <zone name> [--keep-state <dir>]" >&2
  exit 2
}

ACCOUNT=""
ZONE=""
KEEP="${TMPDIR:-/tmp}/cs1-cloudflare-key"
while [ $# -gt 0 ]; do
  case "$1" in
    --account) ACCOUNT="${2:-}"; shift 2 ;;
    --zone) ZONE="${2:-}"; shift 2 ;;
    --keep-state) KEEP="${2:-}"; [ -n "$KEEP" ] || usage; shift 2 ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

for tool in curl jq openssl terraform; do
  command -v "$tool" >/dev/null || { echo "setup: $tool is not on PATH" >&2; exit 2; }
done
: "${CLOUDFLARE_API_TOKEN:?setup: set CLOUDFLARE_API_TOKEN}"
: "${CLOUDFLARE_ACCOUNT_ID:?setup: set CLOUDFLARE_ACCOUNT_ID}"

# Ids are never printed; show the first six characters.
mask() { printf '%s...' "${1:0:6}"; }
echo "account:  $(mask "$CLOUDFLARE_ACCOUNT_ID") (CLOUDFLARE_ACCOUNT_ID)"

if [ -z "$ACCOUNT" ]; then
  echo "setup: pass --account with the id in CLOUDFLARE_ACCOUNT_ID to confirm this is the account to use" >&2
  exit 2
fi
if [ "$ACCOUNT" != "$CLOUDFLARE_ACCOUNT_ID" ]; then
  echo "setup: --account $(mask "$ACCOUNT") does not match CLOUDFLARE_ACCOUNT_ID" >&2
  exit 2
fi
[ -n "$ZONE" ] || { echo "setup: --zone is required (a zone in this account, such as example.com)" >&2; usage; }

case "$(cd "$(dirname "$KEEP/x")" 2>/dev/null && pwd || true)/" in
  "$HERE"/*) echo "setup: --keep-state must be outside the estate folder" >&2; exit 2 ;;
esac

API="https://api.cloudflare.com/client/v4/accounts/$ACCOUNT"
cf() {
  curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$API/$1" \
    || { echo "setup: GET $1 failed (token scope?)" >&2; return 1; }
}

ROOT="https://api.cloudflare.com/client/v4"
cfz() {
  curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$ROOT/zones/$ZID/$1" \
    || { echo "setup: GET zones/$(mask "$ZID")/$1 failed (token scope?)" >&2; return 1; }
}

# The zone must be in this account.
ZID="$(curl -fsS -G -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$ROOT/zones" \
  --data-urlencode "name=$ZONE" --data-urlencode "account.id=$ACCOUNT" | jq -r '.result[0].id // empty')" \
  || { echo "setup: cannot list zones (token scope?)" >&2; exit 1; }
if [ -z "$ZID" ]; then
  echo "setup: zone $ZONE is not in account $(mask "$ACCOUNT")" >&2
  exit 1
fi
echo "zone:     $ZONE ($(mask "$ZID"), $(curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$ROOT/zones/$ZID" | jq -r '.result.status + ", " + .result.plan.name'))"

# Names in each product, one per line.
scripts()  { cf workers/scripts | jq -r '.result[].id'; }
kv()       { cf storage/kv/namespaces | jq -r '.result[].title'; }
d1()       { cf d1/database | jq -r '.result[].name'; }
queues()   { cf queues | jq -r '.result[].queue_name'; }
buckets()  { cf r2/buckets | jq -r '.result.buckets[].name'; }
groups()   { cf access/groups | jq -r '.result[].name'; }
tokens()   { cf access/service_tokens | jq -r '.result[].name'; }
lists()    { cf rules/lists | jq -r '.result[].name'; }
tunnels()  { cf 'cfd_tunnel?is_deleted=false' | jq -r '.result[].name'; }

# Zone objects made by an earlier stand-up: cs1- labels, Worker routes to
# cs1-, rulesets and Access applications named cs1-.
zone_cs1() {
  cfz 'dns_records?per_page=500' | jq -r '.result[] | select(.name | test("^_?cs1-")) | "\(.type) \(.name)"'
  cfz workers/routes | jq -r '.result[] | select(.pattern | startswith("cs1-")) | "route \(.pattern)"'
  cfz rulesets | jq -r '.result[] | select(.kind == "zone" and (.name | startswith("cs1-"))) | "ruleset \(.name)"'
  cf access/apps | jq -r '.result[] | select(.name | startswith("cs1-")) | "app \(.name)"'
}

# Refuse if anything from an earlier stand-up is still there.
existing="$(zone_cs1 | sed 's/^/zone /')"
[ -z "$existing" ] || existing="$existing"$'\n'

for product in scripts kv d1 queues buckets groups tokens lists tunnels; do
  names="$("$product")" || exit 1
  hit="$(printf '%s\n' "$names" | grep "^$PREFIX[-_]" || true)"
  [ -z "$hit" ] || existing="$existing$(printf '%s\n' "$hit" | sed "s/^/$product /")"$'\n'
done
if [ -n "$existing" ]; then
  echo "setup: objects named $PREFIX-* already exist:" >&2
  printf '%s' "$existing" | sed 's/^/  /' >&2
  echo "setup: run teardown.sh --zone $ZONE first" >&2
  exit 1
fi

mkdir -p "$KEEP/work"
KEEP="$(cd "$KEEP" && pwd)"
WORK="$KEEP/work"
# What was in the account before: teardown checks it is all still there.
{
  scripts | sed 's/^/script /'
  cf storage/kv/namespaces | jq -r '.result[] | "kv \(.id) \(.title)"'
} >"$KEEP/preexisting.txt"
echo "before:   $(grep -c '^script ' "$KEEP/preexisting.txt") Workers and $(grep -c '^kv ' "$KEEP/preexisting.txt") KV namespaces already in the account, left alone"

# The zone's own records and rulesets, before anything is written. The ledger
# (preexisting-zone.txt) has type and name; the JSON has what teardown
# compares byte for byte afterwards.
cfz 'dns_records?per_page=500' \
  | jq -S '[.result[] | {type, name, content, proxied, ttl}] | sort_by(.type, .name, .content)' >"$KEEP/preexisting-dns.json"
cfz rulesets | jq -S '[.result[] | {name, kind, phase}] | sort_by(.phase, .name)' >"$KEEP/preexisting-rulesets.json"
{
  jq -r '.[] | "dns \(.type) \(.name)"' "$KEEP/preexisting-dns.json"
  jq -r '.[] | "ruleset \(.kind) \(.phase)"' "$KEEP/preexisting-rulesets.json"
} >"$KEEP/preexisting-zone.txt"
echo "before:   $(jq length "$KEEP/preexisting-dns.json") DNS records and $(jq length "$KEEP/preexisting-rulesets.json") rulesets in $ZONE, left alone (listed in $KEEP/preexisting-zone.txt)"

# Copy the root's .tf files and the Worker source only; local terraform state
# or caches stay behind.
cp "$HERE"/*.tf "$HERE"/worker.js "$WORK/"
cat >"$WORK/standup_override.tf" <<OVERRIDE
# Generated by setup.sh for the stand-up only. Never committed.
terraform {
  backend "local" {
    path = "$KEEP/small.tfstate"
  }
}
OVERRIDE

export TF_IN_AUTOMATION=1
export TF_VAR_account_id="$ACCOUNT"
export TF_VAR_zone_name="$ZONE"
# Throwaway values for the two sensitive variables.
TF_VAR_partner_token="$PREFIX-$(openssl rand -hex 12)"
TF_VAR_tunnel_secret="$(openssl rand -base64 32)"
export TF_VAR_partner_token TF_VAR_tunnel_secret

terraform -chdir="$WORK" init -input=false -no-color >"$KEEP/init.log" 2>&1 || {
  cat "$KEEP/init.log" >&2
  echo "setup: terraform init failed" >&2
  exit 1
}
# R2 holds a deleted bucket's name for a minute, so a stand-up right after a
# teardown can fail on the bucket. One retry after 70s covers it; the other
# resources are already in state and are not made twice.
apply() { terraform -chdir="$WORK" apply -input=false -auto-approve -no-color >"$KEEP/apply.log" 2>&1; }
if ! apply; then
  echo "setup: apply failed once; retrying after 70s"
  sleep 70
  if ! apply; then
    # The log can quote ids; show the error lines only.
    grep -E 'Error|error|message' "$KEEP/apply.log" | sed -e "s/$ACCOUNT/$(mask "$ACCOUNT")/g" -e "s/$ZID/$(mask "$ZID")/g" >&2 || true
    echo "setup: apply failed; run teardown.sh to remove what was made" >&2
    exit 1
  fi
fi

echo
echo "Created:"
terraform -chdir="$WORK" state list | grep -v '^data\.' | sed 's/^/  /'
echo
echo "Applied. The answer key is $KEEP/small.tfstate"
echo "It holds the service token's client secret and the tunnel secret."
