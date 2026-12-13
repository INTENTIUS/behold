#!/usr/bin/env bash
# Delete everything setup.sh made, without any state.
#
#   bash teardown.sh --account <12-digit account id>
#
# Finds the estate by its demo=cs1 tag (Resource Groups Tagging API) and by
# the cs1- name prefix, and deletes it with plain aws commands. The bucket
# settings (public access block, versioning) and the role's inline
# policy go with the resource they hang off. Ends by listing whatever is
# left; exit 1 if anything really is.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REGION="us-east-2"
PREFIX="cs1"

usage() {
  echo "usage: bash teardown.sh --account <account-id>" >&2
  exit 2
}

ACCOUNT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --account) ACCOUNT="${2:-}"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

command -v aws >/dev/null || { echo "teardown: aws is not on PATH" >&2; exit 2; }
# shellcheck source=../example-cold-start-estate/lib.sh
. "$HERE/../example-cold-start-estate/lib.sh"
export AWS_REGION="$REGION" AWS_DEFAULT_REGION="$REGION" AWS_PAGER=""

caller_account="$(aws sts get-caller-identity --query Account --output text)"
caller_arn="$(aws sts get-caller-identity --query Arn --output text)"
configured_region="$(aws configure get region 2>/dev/null || true)"
echo "account:  $caller_account ($caller_arn)"
echo "region:   $REGION (profile default: ${configured_region:-none})"

if [ -z "$ACCOUNT" ]; then
  echo "teardown: pass --account $caller_account to confirm this is the account to use" >&2
  exit 2
fi
if [ "$ACCOUNT" != "$caller_account" ]; then
  echo "teardown: --account $ACCOUNT does not match the credentials' account $caller_account" >&2
  exit 2
fi

FAILURES=0
# Run one delete; report and carry on if it fails, so one stuck resource does
# not leave the rest behind. The final listing says what is left.
try() {
  if ! "$@" >/dev/null; then
    echo "  failed: $*" >&2
    FAILURES=$((FAILURES + 1))
  fi
}

lines() {
  tr '\t' '\n' | sed '/^None$/d; /^$/d'
}

tagged_arns() {
  aws resourcegroupstaggingapi get-resources \
    --tag-filters "Key=demo,Values=$PREFIX" \
    --query 'ResourceTagMappingList[].ResourceARN' --output text | lines
}

TAGGED="$(tagged_arns)"

# ARNs of one service and resource type, e.g. arns_of sns "" or arns_of ssm parameter.
arns_of() {
  local service="$1" type="$2"
  if [ -z "$type" ]; then
    printf '%s\n' "$TAGGED" | grep "^arn:[^:]*:$service:" || true
  else
    printf '%s\n' "$TAGGED" | grep "^arn:[^:]*:$service:[^:]*:[^:]*:${type}[:/]" || true
  fi
}

# Delete every object version and delete marker in a bucket.
empty_versions() {
  local bucket="$1" kind key version
  for kind in Versions DeleteMarkers; do
    aws s3api list-object-versions --bucket "$bucket" \
      --query "${kind}[].[Key,VersionId]" --output text |
      while IFS=$'\t' read -r key version; do
        if [ -z "$key" ] || [ "$key" = "None" ]; then
          continue
        fi
        try aws s3api delete-object --bucket "$bucket" --key "$key" --version-id "$version"
      done
  done
}

cs1_queue_urls() {
  aws sqs list-queues --queue-name-prefix "$PREFIX-" --query 'QueueUrls' --output text | lines
}

echo
echo "SNS topics"
for arn in $(arns_of sns ""); do
  echo "  ${arn##*:}"
  try aws sns delete-topic --topic-arn "$arn"
done

echo "SQS queues"
{
  for arn in $(arns_of sqs ""); do
    aws sqs get-queue-url --queue-name "${arn##*:}" --query QueueUrl --output text 2>/dev/null || true
  done
  cs1_queue_urls
} | sed '/^None$/d; /^$/d' | sort -u | while read -r url; do
  echo "  ${url##*/}"
  try aws sqs delete-queue --queue-url "$url"
done

echo "CloudWatch log groups"
{
  for arn in $(arns_of logs log-group); do
    name="${arn#*:log-group:}"
    printf '%s\n' "${name%:\*}"
  done
  aws logs describe-log-groups --log-group-name-prefix "/$PREFIX-" \
    --query 'logGroups[].logGroupName' --output text | lines
} | sort -u | while read -r group; do
  echo "  $group"
  try aws logs delete-log-group --log-group-name "$group"
done

echo "SSM parameters"
{
  for arn in $(arns_of ssm parameter); do
    printf '/%s\n' "${arn#*:parameter/}"
  done
  aws ssm describe-parameters \
    --parameter-filters "Key=Name,Option=BeginsWith,Values=/$PREFIX-" \
    --query 'Parameters[].Name' --output text | lines
} | sort -u | while read -r param; do
  echo "  $param"
  try aws ssm delete-parameter --name "$param"
done

echo "S3 buckets"
{
  for arn in $(arns_of s3 ""); do
    printf '%s\n' "${arn##*:}"
  done
  aws s3api list-buckets --query "Buckets[?starts_with(Name, '$PREFIX-')].Name" --output text | lines
} | sort -u | while read -r bucket; do
  echo "  $bucket"
  empty_versions "$bucket"
  try aws s3api delete-bucket --bucket "$bucket"
done

echo "IAM roles"
for role in $(aws iam list-roles --query "Roles[?starts_with(RoleName, '$PREFIX-')].RoleName" --output text | lines); do
  for policy in $(aws iam list-attached-role-policies --role-name "$role" \
    --query 'AttachedPolicies[].PolicyArn' --output text | lines); do
    try aws iam detach-role-policy --role-name "$role" --policy-arn "$policy"
  done
  for policy in $(aws iam list-role-policies --role-name "$role" --query 'PolicyNames' --output text | lines); do
    try aws iam delete-role-policy --role-name "$role" --policy-name "$policy"
  done
  echo "  $role"
  try aws iam delete-role --role-name "$role"
done

# What is left. The tagging API can list a resource for a long while after it
# is deleted, so each tagged ARN is checked against its own service (lib.sh)
# and only the ones that really exist count. A non-empty answer is rechecked
# before it counts.
STALE_FILE="$(mktemp "${TMPDIR:-/tmp}/cs1-teardown-stale.XXXXXX")"
export STALE_FILE
leftovers() {
  : >"$STALE_FILE"
  tagged_arns | real_arns
  aws iam list-roles --query "Roles[?starts_with(RoleName, '$PREFIX-')].Arn" --output text | lines
  aws s3api list-buckets --query "Buckets[?starts_with(Name, '$PREFIX-')].Name" --output text |
    lines | sed 's/^/s3 bucket /'
  aws logs describe-log-groups --log-group-name-prefix "/$PREFIX-" \
    --query 'logGroups[].logGroupName' --output text | lines | sed 's/^/log group /'
  aws ssm describe-parameters \
    --parameter-filters "Key=Name,Option=BeginsWith,Values=/$PREFIX-" \
    --query 'Parameters[].Name' --output text | lines | sed 's/^/parameter /'
  cs1_queue_urls | sed 's/^/sqs queue /'
}

echo
left=""
for attempt in 1 2 3 4 5 6; do
  left="$(leftovers)"
  [ -z "$left" ] && break
  if [ "$attempt" -lt 6 ]; then
    echo "Still listed, checking again in 20s ($attempt/6)"
    sleep 20
  fi
done

stale="$(sort -u "$STALE_FILE" | sed '/^$/d' | wc -l | tr -d ' ')"
if [ "$stale" -gt 0 ]; then
  echo "Ignored $stale listings from the tagging API for resources that no longer exist."
fi

if [ -n "$left" ]; then
  echo "teardown: these are still there:" >&2
  printf '%s\n' "$left" | sed 's/^/  /' >&2
  echo "teardown: $FAILURES deletes failed; run teardown.sh again, or remove these by hand" >&2
  exit 1
fi
echo "Nothing tagged demo=$PREFIX or named $PREFIX-* is left."
