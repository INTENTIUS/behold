# shellcheck shell=bash
# Sourced by setup.sh and teardown.sh; not run on its own.
#
# The Resource Groups Tagging API keeps listing a resource for minutes to
# hours after it is deleted. arn_status asks the owning service directly
# (read-only calls) whether a listed ARN is still there.

_NOT_FOUND='NotFound|NoSuchBucket|DoesNotExist|NonExistent|does not exist|Not Found|404'

# _probe <aws args...>: sets PROBE_OUT and PROBE_STATE, one of
#   ok (the call worked), gone (the service said not found), error (anything else).
_probe() {
  local rc=0
  PROBE_OUT="$(aws "$@" 2>&1 </dev/null)" || rc=$?
  if [ "$rc" -eq 0 ]; then
    PROBE_STATE=ok
  elif printf '%s' "$PROBE_OUT" | grep -Eq "$_NOT_FOUND"; then
    PROBE_STATE=gone
  else
    PROBE_STATE=error
  fi
}

# _verdict <value>: print exists or gone from the last _probe. An empty or
# "None" value from a working call means gone; a call that failed for another
# reason (permissions, throttling) counts as existing, so nothing is dropped
# on a guess.
_verdict() {
  case "$PROBE_STATE" in
    gone) echo gone ;;
    error) echo exists ;;
    *)
      case "$1" in
        ""|None|deleted|Deleted|deleting|Deleting|DELETING|PendingDeletion|PendingReplicaDeletion) echo gone ;;
        *) echo exists ;;
      esac
      ;;
  esac
}

# arn_status <arn>: print exists, gone or unverified (a type this does not know).
arn_status() {
  local arn="$1" region service rest type id
  IFS=: read -r _ _ service region _ rest <<<"$arn"
  [ -n "$region" ] || region="${REGION:-us-east-2}"
  local r=(--region "$region")
  case "$service" in
    ec2)
      type="${rest%%/*}"
      id="${rest#*/}"
      case "$type" in
        vpc) _probe ec2 describe-vpcs "${r[@]}" --vpc-ids "$id" --query 'Vpcs[0].VpcId' --output text ;;
        subnet) _probe ec2 describe-subnets "${r[@]}" --subnet-ids "$id" --query 'Subnets[0].SubnetId' --output text ;;
        route-table) _probe ec2 describe-route-tables "${r[@]}" --route-table-ids "$id" --query 'RouteTables[0].RouteTableId' --output text ;;
        internet-gateway) _probe ec2 describe-internet-gateways "${r[@]}" --internet-gateway-ids "$id" --query 'InternetGateways[0].InternetGatewayId' --output text ;;
        network-acl) _probe ec2 describe-network-acls "${r[@]}" --network-acl-ids "$id" --query 'NetworkAcls[0].NetworkAclId' --output text ;;
        security-group) _probe ec2 describe-security-groups "${r[@]}" --group-ids "$id" --query 'SecurityGroups[0].GroupId' --output text ;;
        security-group-rule) _probe ec2 describe-security-group-rules "${r[@]}" --security-group-rule-ids "$id" --query 'SecurityGroupRules[0].SecurityGroupRuleId' --output text ;;
        vpc-endpoint) _probe ec2 describe-vpc-endpoints "${r[@]}" --vpc-endpoint-ids "$id" --query 'VpcEndpoints[0].State' --output text ;;
        vpc-flow-log) _probe ec2 describe-flow-logs "${r[@]}" --flow-log-ids "$id" --query 'FlowLogs[0].FlowLogId' --output text ;;
        launch-template) _probe ec2 describe-launch-templates "${r[@]}" --launch-template-ids "$id" --query 'LaunchTemplates[0].LaunchTemplateId' --output text ;;
        *) echo unverified; return ;;
      esac
      _verdict "$PROBE_OUT"
      ;;
    s3)
      id="${arn#arn:*:s3:::}"
      case "$id" in
        */*) echo unverified; return ;;
      esac
      _probe s3api head-bucket --bucket "$id"
      _verdict x
      ;;
    sqs)
      _probe sqs get-queue-url "${r[@]}" --queue-name "${arn##*:}" --query QueueUrl --output text
      _verdict "$PROBE_OUT"
      ;;
    sns)
      _probe sns get-topic-attributes "${r[@]}" --topic-arn "$arn" --query 'Attributes.TopicArn' --output text
      _verdict "$PROBE_OUT"
      ;;
    lambda)
      case "$rest" in
        function:*) ;;
        *) echo unverified; return ;;
      esac
      id="${rest#function:}"
      _probe lambda get-function-configuration "${r[@]}" --function-name "${id%%:*}" --query FunctionName --output text
      _verdict "$PROBE_OUT"
      ;;
    states)
      case "$rest" in
        stateMachine:*) ;;
        *) echo unverified; return ;;
      esac
      _probe stepfunctions describe-state-machine "${r[@]}" --state-machine-arn "$arn" --query status --output text
      _verdict "$PROBE_OUT"
      ;;
    dynamodb)
      case "$rest" in
        table/*) ;;
        *) echo unverified; return ;;
      esac
      id="${rest#table/}"
      _probe dynamodb describe-table "${r[@]}" --table-name "${id%%/*}" --query 'Table.TableStatus' --output text
      _verdict "$PROBE_OUT"
      ;;
    ecr)
      case "$rest" in
        repository/*) ;;
        *) echo unverified; return ;;
      esac
      _probe ecr describe-repositories "${r[@]}" --repository-names "${rest#repository/}" --query 'repositories[0].repositoryName' --output text
      _verdict "$PROBE_OUT"
      ;;
    logs)
      case "$rest" in
        log-group:*) ;;
        *) echo unverified; return ;;
      esac
      id="${rest#log-group:}"
      id="${id%:\*}"
      _probe logs describe-log-groups "${r[@]}" --log-group-name-prefix "$id" --query "logGroups[?logGroupName=='$id'].logGroupName | [0]" --output text
      _verdict "$PROBE_OUT"
      ;;
    ssm)
      case "$rest" in
        parameter/*) ;;
        *) echo unverified; return ;;
      esac
      id="${rest#parameter}"
      _probe ssm get-parameter "${r[@]}" --name "$id" --query 'Parameter.Name' --output text
      _verdict "$PROBE_OUT"
      ;;
    kms)
      # A key scheduled for deletion counts as gone: it can no longer be used
      # and stops billing.
      case "$rest" in
        key/*) ;;
        *) echo unverified; return ;;
      esac
      _probe kms describe-key "${r[@]}" --key-id "$arn" --query 'KeyMetadata.KeyState' --output text
      _verdict "$PROBE_OUT"
      ;;
    events)
      case "$rest" in
        rule/*) ;;
        *) echo unverified; return ;;
      esac
      id="${rest#rule/}"
      case "$id" in
        */*) _probe events describe-rule "${r[@]}" --event-bus-name "${id%%/*}" --name "${id#*/}" --query Name --output text ;;
        *) _probe events describe-rule "${r[@]}" --name "$id" --query Name --output text ;;
      esac
      _verdict "$PROBE_OUT"
      ;;
    *) echo unverified ;;
  esac
}

# real_arns: read ARNs on stdin, print the ones that still exist. A type this
# does not know is kept and printed as "<arn> (unverified)". Stale ARNs go
# to the file named by STALE_FILE, if set, one per line.
real_arns() {
  local arn status
  while read -r arn; do
    [ -n "$arn" ] || continue
    status="$(arn_status "$arn")"
    case "$status" in
      gone) [ -z "${STALE_FILE:-}" ] || printf '%s\n' "$arn" >>"$STALE_FILE" ;;
      unverified) printf '%s (unverified)\n' "$arn" ;;
      *) printf '%s\n' "$arn" ;;
    esac
  done
}
