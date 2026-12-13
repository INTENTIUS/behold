#!/usr/bin/env bash
# Delete everything setup.sh made, without any state.
#
#   bash teardown.sh --account <account id> --zone <zone name> [--keep-state <dir>]
#
# Finds the estate by the cs1- name prefix (cs1_ for lists, which allow no hyphen) in each product and deletes it
# through the API. In the zone that is DNS records whose name starts with cs1-
# or _cs1-, Worker custom domains and R2 custom domains on cs1- hosts, Worker routes to a cs1- host, rulesets named cs1- and Access
# applications named cs1-. Nothing else is touched: a name that does not start
# with cs1- is never deleted, and the zone itself is never deleted. Ends by asking each product what is left, and checks
# that the Workers and KV namespaces setup.sh saw before (in
# <dir>/preexisting.txt) are still there, and that the zone's own DNS records
# (<dir>/preexisting-dns.json) are unchanged in type, name, content, proxied
# and ttl. Exit 1 and the names if anything
# with the prefix is left or anything from before is missing.
set -euo pipefail

PREFIX="cs1"

usage() {
  echo "usage: bash teardown.sh --account <account id> --zone <zone name> [--keep-state <dir>]" >&2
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

for tool in curl jq; do
  command -v "$tool" >/dev/null || { echo "teardown: $tool is not on PATH" >&2; exit 2; }
done
: "${CLOUDFLARE_API_TOKEN:?teardown: set CLOUDFLARE_API_TOKEN}"
: "${CLOUDFLARE_ACCOUNT_ID:?teardown: set CLOUDFLARE_ACCOUNT_ID}"

mask() { printf '%s...' "${1:0:6}"; }
echo "account:  $(mask "$CLOUDFLARE_ACCOUNT_ID") (CLOUDFLARE_ACCOUNT_ID)"

if [ -z "$ACCOUNT" ]; then
  echo "teardown: pass --account with the id in CLOUDFLARE_ACCOUNT_ID to confirm this is the account to use" >&2
  exit 2
fi
if [ "$ACCOUNT" != "$CLOUDFLARE_ACCOUNT_ID" ]; then
  echo "teardown: --account $(mask "$ACCOUNT") does not match CLOUDFLARE_ACCOUNT_ID" >&2
  exit 2
fi

[ -n "$ZONE" ] || { echo "teardown: --zone is required" >&2; usage; }

ROOT="https://api.cloudflare.com/client/v4"
ZID="$(curl -fsS -G -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$ROOT/zones" \
  --data-urlencode "name=$ZONE" --data-urlencode "account.id=$ACCOUNT" | jq -r '.result[0].id // empty')" \
  || { echo "teardown: cannot list zones (token scope?)" >&2; exit 1; }
[ -n "$ZID" ] || { echo "teardown: zone $ZONE is not in account $(mask "$ACCOUNT")" >&2; exit 1; }
echo "zone:     $ZONE ($(mask "$ZID"))"

API="https://api.cloudflare.com/client/v4/accounts/$ACCOUNT"
cf()  { curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$API/$1"; }
del() { curl -fsS -X DELETE -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$API/$1" >/dev/null; }

cfz()  { curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$ROOT/zones/$ZID/$1"; }
delz() { curl -fsS -X DELETE -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "$ROOT/zones/$ZID/$1" >/dev/null; }

FAILURES=0
# Run one delete; report and carry on if it fails, so one stuck resource does
# not leave the rest behind. The final listing says what is left.
try() {
  if ! "$@" 2>/dev/null; then
    echo "  failed: ${*:1:2}" >&2
    FAILURES=$((FAILURES + 1))
  fi
}

# "<id> <name>" lines for the names that start with the prefix.
scripts()  { cf workers/scripts | jq -r --arg p "$PREFIX-" '.result[] | select(.id | startswith($p)) | "\(.id) \(.id)"'; }
kv()       { cf storage/kv/namespaces | jq -r --arg p "$PREFIX-" '.result[] | select(.title | startswith($p)) | "\(.id) \(.title)"'; }
d1()       { cf d1/database | jq -r --arg p "$PREFIX-" '.result[] | select(.name | startswith($p)) | "\(.uuid) \(.name)"'; }
queues()   { cf queues | jq -r --arg p "$PREFIX-" '.result[] | select(.queue_name | startswith($p)) | "\(.queue_id) \(.queue_name)"'; }
buckets()  { cf r2/buckets | jq -r --arg p "$PREFIX-" '.result.buckets[] | select(.name | startswith($p)) | "\(.name) \(.name)"'; }
groups()   { cf access/groups | jq -r --arg p "$PREFIX-" '.result[] | select(.name | startswith($p)) | "\(.id) \(.name)"'; }
tokens()   { cf access/service_tokens | jq -r --arg p "$PREFIX-" '.result[] | select(.name | startswith($p)) | "\(.id) \(.name)"'; }
lists()    { cf rules/lists | jq -r --arg p "${PREFIX}_" '.result[] | select(.name | startswith($p)) | "\(.id) \(.name)"'; }
tunnels()  { cf 'cfd_tunnel?is_deleted=false' | jq -r --arg p "$PREFIX-" '.result[] | select(.name | startswith($p)) | "\(.id) \(.name)"'; }

# Zone objects, "<id> <name>" lines.
dns()      { cfz 'dns_records?per_page=500' | jq -r '.result[] | select(.name | test("^_?cs1-")) | "\(.id) \(.type)/\(.name)"'; }
routes()   { cfz workers/routes | jq -r '.result[] | select(.pattern | startswith("cs1-")) | "\(.id) \(.pattern)"'; }
rulesets() { cfz rulesets | jq -r '.result[] | select(.kind == "zone" and (.name | startswith("cs1-"))) | "\(.id) \(.name)"'; }
wdomains() { cf workers/domains | jq -r '.result[] | select(.hostname | startswith("cs1-")) | "\(.id) \(.hostname)"'; }
rdomains() { cf r2/buckets/cs1-data/domains/custom 2>/dev/null | jq -r '.result.domains[]? | select(.domain | startswith("cs1-")) | "\(.domain) \(.domain)"' || true; }
apps()     { cf access/apps | jq -r '.result[] | select(.name | startswith("cs1-")) | "\(.id) \(.name)"'; }
policies() { cf access/policies | jq -r '.result[] | select(.name | startswith("cs1-")) | "\(.id) \(.name)"'; }

# Each product: heading, lister, delete path with %s for the id.
each() { # heading lister path-format
  echo "$1"
  local line id name
  while read -r id name; do
    [ -n "$id" ] || continue
    echo "  $name"
    # shellcheck disable=SC2059
    try del "$(printf "$3" "$id")"
  done < <("$2")
}

# The zone first: Access application, route, ruleset, then the records.
each "Access applications" apps 'access/apps/%s'
echo "Worker routes"
while read -r id name; do [ -n "$id" ] || continue; echo "  $name"; try delz "workers/routes/$id"; done < <(routes)
echo "Zone rulesets"
while read -r id name; do [ -n "$id" ] || continue; echo "  $name"; try delz "rulesets/$id"; done < <(rulesets)
# Custom domains own a DNS record each; deleting the domain removes it.
echo "Worker custom domains"
while read -r id name; do [ -n "$id" ] || continue; echo "  $name"; try del "workers/domains/$id"; done < <(wdomains)
echo "R2 custom domains"
while read -r id name; do [ -n "$id" ] || continue; echo "  $name"; try del "r2/buckets/cs1-data/domains/custom/$id"; done < <(rdomains)
echo "DNS records"
while read -r id name; do [ -n "$id" ] || continue; echo "  $name"; try delz "dns_records/$id"; done < <(dns)
each "Access policies" policies 'access/policies/%s'

# Queue consumers go first, so the queues and the Worker are free to delete.
echo "Queue consumers"
while read -r qid qname; do
  [ -n "$qid" ] || continue
  for cid in $(cf "queues/$qid/consumers" | jq -r '.result[].consumer_id'); do
    echo "  on $qname"
    try del "queues/$qid/consumers/$cid"
  done
done < <(queues)

each "Workers (cron trigger and workers.dev setting go with the script)" scripts 'workers/scripts/%s'
each "Queues" queues 'queues/%s'
each "KV namespaces" kv 'storage/kv/namespaces/%s'
each "D1 databases" d1 'd1/database/%s'
each "R2 buckets" buckets 'r2/buckets/%s'
each "Access groups" groups 'access/groups/%s'
each "Access service tokens" tokens 'access/service_tokens/%s'
each "Lists" lists 'rules/lists/%s'
each "Tunnels" tunnels 'cfd_tunnel/%s'

echo
left=""
for attempt in 1 2 3 4 5 6; do
  left=""
  for product in apps routes rulesets wdomains rdomains dns policies scripts queues kv d1 buckets groups tokens lists tunnels; do
    found="$("$product" | cut -d' ' -f2-)" || { echo "teardown: cannot list $product" >&2; exit 1; }
    [ -z "$found" ] || left="$left$(printf '%s\n' "$found" | sed "s/^/$product /")"$'\n'
  done
  [ -z "$left" ] && break
  if [ "$attempt" -lt 6 ]; then
    echo "Still listed, checking again in 10s ($attempt/6)"
    sleep 10
  fi
done

# Per product: none left with the prefix.
for product in apps routes rulesets wdomains rdomains dns policies scripts queues kv d1 buckets groups tokens lists tunnels; do
  if printf '%s' "$left" | grep -q "^$product "; then
    echo "  $product: LEFT"
  else
    echo "  $product: none with $PREFIX-"
  fi
done

# What was there before must still be there.
missing=""
if [ -f "$KEEP/preexisting.txt" ]; then
  now_scripts="$(cf workers/scripts | jq -r '.result[].id')"
  now_kv="$(cf storage/kv/namespaces | jq -r '.result[].id')"
  while read -r kind id rest; do
    case "$kind" in
      script) printf '%s\n' "$now_scripts" | grep -qx "$id" || missing="$missing  Worker $id"$'\n' ;;
      kv)     printf '%s\n' "$now_kv" | grep -qx "$id" || missing="$missing  KV namespace $rest"$'\n' ;;
    esac
  done <"$KEEP/preexisting.txt"
  if [ -z "$missing" ]; then
    echo "  before: $(grep -c '^script ' "$KEEP/preexisting.txt") Workers and $(grep -c '^kv ' "$KEEP/preexisting.txt") KV namespaces still there"
  fi
else
  echo "  before: $KEEP/preexisting.txt not found, so the earlier Workers and KV namespaces were not compared" >&2
fi

# The zone's own records must be what setup.sh saw.
changed=""
if [ -f "$KEEP/preexisting-dns.json" ]; then
  now="$(cfz 'dns_records?per_page=500' | jq -S '[.result[] | {type, name, content, proxied, ttl}] | sort_by(.type, .name, .content)')"
  if [ "$now" = "$(cat "$KEEP/preexisting-dns.json")" ]; then
    echo "  before: $(jq length "$KEEP/preexisting-dns.json") DNS records in $ZONE unchanged (type, name, content, proxied, ttl)"
  else
    changed="the DNS records of $ZONE differ from $KEEP/preexisting-dns.json"
  fi
else
  echo "  before: $KEEP/preexisting-dns.json not found, so the zone's records were not compared" >&2
fi

status=0
if [ -n "$changed" ]; then
  echo "teardown: $changed" >&2
  status=1
fi
if [ -n "$left" ]; then
  echo "teardown: these are still there:" >&2
  printf '%s' "$left" | sed 's/^/  /' >&2
  echo "teardown: $FAILURES deletes failed; run teardown.sh again, or remove these by hand" >&2
  status=1
fi
if [ -n "$missing" ]; then
  echo "teardown: these were in the account before and are gone:" >&2
  printf '%s' "$missing" >&2
  status=1
fi
[ "$status" -eq 0 ] || exit 1

cat <<NOTE

Nothing named $PREFIX-* is left.

Cloudflare keeps some things after deletion:
  - A deleted tunnel stays listed with a deleted_at time under
    cfd_tunnel?is_deleted=true. A new tunnel with the same name is a new one.
  - A deleted R2 bucket's name is blocked for a minute, then free.
  - The zone stays, with the records it had before.
  - The Access organisation, the workers.dev subdomain and R2 itself stay on.
NOTE
