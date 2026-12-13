#!/usr/bin/env bash
# Delete everything setup.sh made, without any state.
#
#   bash teardown.sh --account <12-digit account id> \
#     [--records s3://<bucket> --estate <name> [--estate <name> ...]]
#
# Finds the estate by its demo=qfl tag (Resource Groups Tagging API), by the
# qfl- name prefix for IAM and anything the tagging API misses, and deletes it
# in dependency order with plain aws commands. Untaggable pieces (route table
# associations, bucket policies, subscriptions, policy attachments and the
# rest) go with the resource they hang off. With --records, it also deletes
# tofu-records/<estate>/ and tofu-outputs/<estate>/ in that bucket for each
# --estate, and nothing else there. Ends by listing whatever is left; exit 1 if
# anything really is. A KMS key cannot be deleted at once: it is scheduled for
# deletion with the 7-day minimum window, and a key in that state counts as
# removed. Its alias is deleted. The tagging API keeps listing deleted resources for a
# long time, so each listed ARN is checked against its own service first.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REGION="us-east-2"
PREFIX="qfl"

usage() {
  echo "usage: bash teardown.sh --account <account-id> [--records s3://bucket --estate <name>...]" >&2
  exit 2
}

ACCOUNT=""
RECORDS=""
ESTATES=()
while [ $# -gt 0 ]; do
  case "$1" in
    --account) ACCOUNT="${2:-}"; shift 2 ;;
    --records) RECORDS="${2:-}"; shift 2 ;;
    --estate) ESTATES+=("${2:-}"); shift 2 ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

if [ -n "$RECORDS" ]; then
  case "$RECORDS" in
    s3://?*) ;;
    *) echo "teardown: --records takes s3://<bucket>" >&2; exit 2 ;;
  esac
  if [ "${#ESTATES[@]}" -eq 0 ]; then
    echo "teardown: --records needs at least one --estate" >&2
    exit 2
  fi
fi
if [ "${#ESTATES[@]}" -gt 0 ] && [ -z "$RECORDS" ]; then
  echo "teardown: --estate needs --records s3://<bucket>" >&2
  exit 2
fi
for estate in ${ESTATES[@]+"${ESTATES[@]}"}; do
  case "$estate" in
    ""|*/*|.|..) echo "teardown: bad estate name '$estate'" >&2; exit 2 ;;
  esac
done

command -v aws >/dev/null || { echo "teardown: aws is not on PATH" >&2; exit 2; }
# shellcheck source=lib.sh
. "$HERE/lib.sh"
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

# Print each value of a text-output aws query on its own line, without "None".
lines() {
  tr '\t' '\n' | sed '/^None$/d; /^$/d'
}

tagged_arns() {
  aws resourcegroupstaggingapi get-resources \
    --tag-filters "Key=demo,Values=$PREFIX" \
    --query 'ResourceTagMappingList[].ResourceARN' --output text | lines
}

TAGGED="$(tagged_arns)"

# ARNs of one service and resource type, e.g. arns_of sns "" or arns_of lambda function.
arns_of() {
  local service="$1" type="$2"
  if [ -z "$type" ]; then
    printf '%s\n' "$TAGGED" | grep "^arn:[^:]*:$service:" || true
  else
    printf '%s\n' "$TAGGED" | grep "^arn:[^:]*:$service:[^:]*:[^:]*:${type}[:/]" || true
  fi
}

ec2_ids() {
  local what="$1" query="$2" flag="--filters"
  # describe-flow-logs spells it --filter.
  [ "$what" = "flow-logs" ] && flag="--filter"
  aws ec2 "describe-$what" "$flag" "Name=tag:demo,Values=$PREFIX" --query "$query" --output text | lines
}

# Delete every object version and delete marker in a bucket, under a prefix if given.
empty_versions() {
  local bucket="$1" prefix="${2:-}" kind key version
  local args=(--bucket "$bucket")
  [ -n "$prefix" ] && args+=(--prefix "$prefix")
  for kind in Versions DeleteMarkers; do
    aws s3api list-object-versions "${args[@]}" \
      --query "${kind}[].[Key,VersionId]" --output text |
      while IFS=$'\t' read -r key version; do
        if [ -z "$key" ] || [ "$key" = "None" ]; then
          continue
        fi
        try aws s3api delete-object --bucket "$bucket" --key "$key" --version-id "$version"
      done
  done
}

echo
echo "EventBridge rules"
for arn in $(arns_of events rule); do
  rule="${arn##*/}"
  targets="$(aws events list-targets-by-rule --rule "$rule" --query 'Targets[].Id' --output text | lines)"
  if [ -n "$targets" ]; then
    # shellcheck disable=SC2086
    try aws events remove-targets --rule "$rule" --ids $targets
  fi
  echo "  $rule"
  try aws events delete-rule --name "$rule"
done

echo "SNS topics and their subscriptions"
for arn in $(arns_of sns ""); do
  for sub in $(aws sns list-subscriptions-by-topic --topic-arn "$arn" --query 'Subscriptions[].SubscriptionArn' --output text | lines); do
    case "$sub" in arn:*) try aws sns unsubscribe --subscription-arn "$sub" ;; esac
  done
  echo "  ${arn##*:}"
  try aws sns delete-topic --topic-arn "$arn"
done

echo "Lambda functions"
for arn in $(arns_of lambda function); do
  name="${arn##*:function:}"
  echo "  $name"
  try aws lambda delete-function --function-name "${name%%:*}"
done

echo "Step Functions state machines"
for arn in $(arns_of states stateMachine); do
  echo "  ${arn##*:}"
  try aws stepfunctions delete-state-machine --state-machine-arn "$arn"
done

# SQS queues by tag and by name prefix (the stage and prod outboxes included).
qfl_queue_urls() {
  aws sqs list-queues --queue-name-prefix "$PREFIX-" --query 'QueueUrls' --output text | lines
}

echo "SQS queues"
{
  for arn in $(arns_of sqs ""); do
    aws sqs get-queue-url --queue-name "${arn##*:}" --query QueueUrl --output text 2>/dev/null || true
  done
  qfl_queue_urls
} | sed '/^None$/d; /^$/d' | sort -u | while read -r url; do
  echo "  ${url##*/}"
  try aws sqs delete-queue --queue-url "$url"
done

echo "VPC flow logs"
for id in $(ec2_ids flow-logs 'FlowLogs[].FlowLogId'); do
  echo "  $id"
  try aws ec2 delete-flow-logs --flow-log-ids "$id"
done

echo "CloudWatch log groups"
{
  for arn in $(arns_of logs log-group); do
    name="${arn#*:log-group:}"
    printf '%s\n' "${name%:\*}"
  done
  for prefix in "/$PREFIX-" "/aws/lambda/$PREFIX-"; do
    aws logs describe-log-groups --log-group-name-prefix "$prefix" \
      --query 'logGroups[].logGroupName' --output text | lines
  done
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

echo "DynamoDB tables"
for arn in $(arns_of dynamodb table); do
  echo "  ${arn##*/}"
  try aws dynamodb delete-table --table-name "${arn##*/}"
done

echo "ECR repositories"
for arn in $(arns_of ecr repository); do
  echo "  ${arn#*:repository/}"
  try aws ecr delete-repository --repository-name "${arn#*:repository/}" --force
done

# Buckets named $PREFIX-* that carry demo=$PREFIX themselves. The name alone
# is not enough: a bucket of the same prefix that the estate did not make (a
# records bucket, say) is left alone.
qfl_buckets() {
  local bucket
  for bucket in $(aws s3api list-buckets --query "Buckets[?starts_with(Name, '$PREFIX-')].Name" --output text | lines); do
    if [ "$(aws s3api get-bucket-tagging --bucket "$bucket" --query "TagSet[?Key=='demo'].Value | [0]" --output text 2>/dev/null)" = "$PREFIX" ]; then
      printf '%s\n' "$bucket"
    fi
  done
}

echo "S3 buckets"
{
  for arn in $(arns_of s3 ""); do
    printf '%s\n' "${arn##*:}"
  done
  qfl_buckets
} | sort -u | while read -r bucket; do
  echo "  $bucket"
  empty_versions "$bucket"
  try aws s3api delete-bucket --bucket "$bucket"
done

echo "Launch templates"
for id in $(ec2_ids launch-templates 'LaunchTemplates[].LaunchTemplateId'); do
  echo "  $id"
  try aws ec2 delete-launch-template --launch-template-id "$id"
done

echo "VPC endpoints"
endpoints="$(ec2_ids vpc-endpoints "VpcEndpoints[?State!='deleted' && State!='Deleted'].VpcEndpointId")"
for id in $endpoints; do
  echo "  $id"
  try aws ec2 delete-vpc-endpoints --vpc-endpoint-ids "$id"
done
if [ -n "$endpoints" ]; then
  for _ in $(seq 1 30); do
    left="$(ec2_ids vpc-endpoints "VpcEndpoints[?State!='deleted' && State!='Deleted'].VpcEndpointId")"
    [ -z "$left" ] && break
    sleep 5
  done
fi

echo "Security groups"
groups="$(ec2_ids security-groups 'SecurityGroups[].GroupId')"
# Revoke every rule first, so no group still references another when it is deleted.
for id in $groups; do
  ingress="$(aws ec2 describe-security-group-rules --filters "Name=group-id,Values=$id" \
    --query 'SecurityGroupRules[?!IsEgress].SecurityGroupRuleId' --output text | lines)"
  egress="$(aws ec2 describe-security-group-rules --filters "Name=group-id,Values=$id" \
    --query 'SecurityGroupRules[?IsEgress].SecurityGroupRuleId' --output text | lines)"
  # shellcheck disable=SC2086
  [ -z "$ingress" ] || try aws ec2 revoke-security-group-ingress --group-id "$id" --security-group-rule-ids $ingress
  # shellcheck disable=SC2086
  [ -z "$egress" ] || try aws ec2 revoke-security-group-egress --group-id "$id" --security-group-rule-ids $egress
done
for id in $groups; do
  echo "  $id"
  try aws ec2 delete-security-group --group-id "$id"
done

echo "Subnets"
for id in $(ec2_ids subnets 'Subnets[].SubnetId'); do
  echo "  $id"
  try aws ec2 delete-subnet --subnet-id "$id"
done

echo "Route tables"
for id in $(ec2_ids route-tables 'RouteTables[].RouteTableId'); do
  for assoc in $(aws ec2 describe-route-tables --route-table-ids "$id" \
    --query 'RouteTables[].Associations[?!Main].RouteTableAssociationId' --output text | lines); do
    try aws ec2 disassociate-route-table --association-id "$assoc"
  done
  echo "  $id"
  try aws ec2 delete-route-table --route-table-id "$id"
done

echo "Network ACLs"
for id in $(ec2_ids network-acls 'NetworkAcls[?!IsDefault].NetworkAclId'); do
  echo "  $id"
  try aws ec2 delete-network-acl --network-acl-id "$id"
done

echo "Internet gateways"
for id in $(ec2_ids internet-gateways 'InternetGateways[].InternetGatewayId'); do
  for vpc in $(aws ec2 describe-internet-gateways --internet-gateway-ids "$id" \
    --query 'InternetGateways[].Attachments[].VpcId' --output text | lines); do
    try aws ec2 detach-internet-gateway --internet-gateway-id "$id" --vpc-id "$vpc"
  done
  echo "  $id"
  try aws ec2 delete-internet-gateway --internet-gateway-id "$id"
done

echo "VPCs"
for id in $(ec2_ids vpcs 'Vpcs[].VpcId'); do
  echo "  $id"
  try aws ec2 delete-vpc --vpc-id "$id"
done

echo "KMS aliases and keys (keys are scheduled for deletion, 7-day minimum window)"
for alias in $(aws kms list-aliases --query "Aliases[?starts_with(AliasName, 'alias/$PREFIX-')].AliasName" --output text | lines); do
  echo "  $alias"
  try aws kms delete-alias --alias-name "$alias"
done
for arn in $(arns_of kms key); do
  state="$(aws kms describe-key --key-id "$arn" --query 'KeyMetadata.KeyState' --output text 2>/dev/null || true)"
  case "$state" in
    PendingDeletion|PendingReplicaDeletion|"") continue ;;
  esac
  echo "  ${arn##*/}"
  try aws kms schedule-key-deletion --key-id "$arn" --pending-window-in-days 7
done

echo "IAM instance profiles"
for profile in $(aws iam list-instance-profiles \
  --query "InstanceProfiles[?starts_with(InstanceProfileName, '$PREFIX-')].InstanceProfileName" --output text | lines); do
  for role in $(aws iam get-instance-profile --instance-profile-name "$profile" \
    --query 'InstanceProfile.Roles[].RoleName' --output text | lines); do
    try aws iam remove-role-from-instance-profile --instance-profile-name "$profile" --role-name "$role"
  done
  echo "  $profile"
  try aws iam delete-instance-profile --instance-profile-name "$profile"
done

echo "IAM roles"
for role in $(aws iam list-roles --query "Roles[?starts_with(RoleName, '$PREFIX-')].RoleName" --output text | lines); do
  for profile in $(aws iam list-instance-profiles-for-role --role-name "$role" \
    --query 'InstanceProfiles[].InstanceProfileName' --output text | lines); do
    try aws iam remove-role-from-instance-profile --instance-profile-name "$profile" --role-name "$role"
  done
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

echo "IAM policies"
for arn in $(aws iam list-policies --scope Local \
  --query "Policies[?starts_with(PolicyName, '$PREFIX-')].Arn" --output text | lines); do
  for version in $(aws iam list-policy-versions --policy-arn "$arn" \
    --query 'Versions[?!IsDefaultVersion].VersionId' --output text | lines); do
    try aws iam delete-policy-version --policy-arn "$arn" --version-id "$version"
  done
  echo "  ${arn##*/}"
  try aws iam delete-policy --policy-arn "$arn"
done

if [ -n "$RECORDS" ]; then
  bucket="${RECORDS#s3://}"
  bucket="${bucket%%/*}"
  echo "Records in $bucket"
  for estate in "${ESTATES[@]}"; do
    for prefix in "tofu-records/$estate/" "tofu-outputs/$estate/"; do
      echo "  $prefix"
      empty_versions "$bucket" "$prefix"
    done
  done
fi

# What is left. The tagging API can list a resource for a long while after it
# is deleted, so each tagged ARN is checked against its own service (lib.sh)
# and only the ones that really exist count. Stale listings are tallied in
# STALE_FILE. A non-empty answer is rechecked before it counts.
STALE_FILE="$(mktemp "${TMPDIR:-/tmp}/qfl-teardown-stale.XXXXXX")"
export STALE_FILE
leftovers() {
  : >"$STALE_FILE"
  tagged_arns | real_arns
  aws iam list-roles --query "Roles[?starts_with(RoleName, '$PREFIX-')].Arn" --output text | lines
  aws iam list-instance-profiles \
    --query "InstanceProfiles[?starts_with(InstanceProfileName, '$PREFIX-')].Arn" --output text | lines
  aws iam list-policies --scope Local \
    --query "Policies[?starts_with(PolicyName, '$PREFIX-')].Arn" --output text | lines
  qfl_buckets | sed 's/^/s3 bucket /'
  aws kms list-aliases --query "Aliases[?starts_with(AliasName, 'alias/$PREFIX-')].AliasName" --output text |
    lines | sed 's/^/kms alias /'
  for prefix in "/$PREFIX-" "/aws/lambda/$PREFIX-"; do
    aws logs describe-log-groups --log-group-name-prefix "$prefix" \
      --query 'logGroups[].logGroupName' --output text | lines | sed 's/^/log group /'
  done
  aws ssm describe-parameters \
    --parameter-filters "Key=Name,Option=BeginsWith,Values=/$PREFIX-" \
    --query 'Parameters[].Name' --output text | lines | sed 's/^/parameter /'
  qfl_queue_urls | sed 's/^/sqs queue /'
  if [ -n "$RECORDS" ]; then
    for estate in "${ESTATES[@]}"; do
      for prefix in "tofu-records/$estate/" "tofu-outputs/$estate/"; do
        aws s3api list-object-versions --bucket "$bucket" --prefix "$prefix" \
          --query '[Versions[].Key, DeleteMarkers[].Key][]' --output text | lines |
          sed "s#^#s3://$bucket/#"
      done
    done
  fi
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
