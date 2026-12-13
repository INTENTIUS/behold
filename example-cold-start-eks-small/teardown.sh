#!/usr/bin/env bash
# Delete everything setup.sh made, and what EKS made for it, without any state.
#
#   bash teardown.sh --account <12-digit account id>
#
# Order: the Kubernetes namespace (and everything in it), the node group, the
# cluster, the OIDC provider, the IAM roles, the cluster's log group, the
# bucket and queue, then the VPC once EKS has released its network
# interfaces and security groups. Finds things by the cse1- names, the
# demo=cse1 tag and EKS's own eks:cluster-name tag. Ends by listing whatever
# is left; exit 1 if anything is.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REGION="us-east-2"
PREFIX="cse1"
CLUSTER="cse1-cluster"
NAMESPACE="cse1-tracker"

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

for tool in aws kubectl; do
  command -v "$tool" >/dev/null || { echo "teardown: $tool is not on PATH" >&2; exit 2; }
done
# shellcheck source=../example-cold-start-estate/lib.sh
. "$HERE/../example-cold-start-estate/lib.sh"
export AWS_REGION="$REGION" AWS_DEFAULT_REGION="$REGION" AWS_PAGER=""

caller_account="$(aws sts get-caller-identity --query Account --output text)"
caller_arn="$(aws sts get-caller-identity --query Arn --output text)"
echo "account:  $caller_account ($caller_arn)"
echo "region:   $REGION"

if [ -z "$ACCOUNT" ]; then
  echo "teardown: pass --account $caller_account to confirm this is the account to use" >&2
  exit 2
fi
if [ "$ACCOUNT" != "$caller_account" ]; then
  echo "teardown: --account $ACCOUNT does not match the credentials' account $caller_account" >&2
  exit 2
fi

FAILURES=0
try() {
  if ! "$@" >/dev/null; then
    echo "  failed: $*" >&2
    FAILURES=$((FAILURES + 1))
  fi
}

lines() {
  tr '\t' '\n' | sed '/^None$/d; /^$/d'
}

cluster_exists() {
  [ -n "$(aws eks list-clusters --query "clusters[?@=='$CLUSTER']" --output text)" ]
}

echo
echo "Kubernetes namespace $NAMESPACE"
if cluster_exists && [ "$(aws eks describe-cluster --name "$CLUSTER" --query cluster.status --output text)" = ACTIVE ]; then
  KUBECONFIG_FILE="$(mktemp "${TMPDIR:-/tmp}/cse1-kubeconfig.XXXXXX")"
  aws eks update-kubeconfig --name "$CLUSTER" --kubeconfig "$KUBECONFIG_FILE" --alias "$CLUSTER" >/dev/null
  KC=(kubectl --kubeconfig "$KUBECONFIG_FILE" --context "$CLUSTER")
  if "${KC[@]}" get namespace "$NAMESPACE" >/dev/null 2>&1; then
    echo "  deleting, with everything in it"
    try "${KC[@]}" delete namespace "$NAMESPACE" --wait=true --timeout=300s
  else
    echo "  not there"
  fi
  # Anything else carrying the estate's label, cluster-wide.
  "${KC[@]}" get all,configmaps,secrets,serviceaccounts,roles,rolebindings -A -l "demo=$PREFIX" -o name 2>/dev/null | sed 's/^/  still labelled: /' || true
else
  echo "  no active cluster $CLUSTER: nothing to delete inside it"
fi

echo "EKS node groups"
if cluster_exists; then
  for ng in $(aws eks list-nodegroups --cluster-name "$CLUSTER" --query nodegroups --output text | lines); do
    echo "  $ng"
    try aws eks delete-nodegroup --cluster-name "$CLUSTER" --nodegroup-name "$ng"
  done
  for ng in $(aws eks list-nodegroups --cluster-name "$CLUSTER" --query nodegroups --output text | lines); do
    echo "  waiting for $ng to go (several minutes)"
    try aws eks wait nodegroup-deleted --cluster-name "$CLUSTER" --nodegroup-name "$ng"
  done
fi

echo "EKS cluster"
if cluster_exists; then
  echo "  $CLUSTER (about ten minutes)"
  try aws eks delete-cluster --name "$CLUSTER"
  try aws eks wait cluster-deleted --name "$CLUSTER"
else
  echo "  not there"
fi

echo "IAM OIDC providers"
for arn in $(aws iam list-open-id-connect-providers --query 'OpenIDConnectProviderList[].Arn' --output text | lines); do
  tag="$(aws iam list-open-id-connect-provider-tags --open-id-connect-provider-arn "$arn" \
    --query "Tags[?Key=='demo'].Value | [0]" --output text)"
  if [ "$tag" = "$PREFIX" ]; then
    echo "  $arn"
    try aws iam delete-open-id-connect-provider --open-id-connect-provider-arn "$arn"
  fi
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
  for profile in $(aws iam list-instance-profiles-for-role --role-name "$role" \
    --query 'InstanceProfiles[].InstanceProfileName' --output text | lines); do
    try aws iam remove-role-from-instance-profile --instance-profile-name "$profile" --role-name "$role"
  done
  echo "  $role"
  try aws iam delete-role --role-name "$role"
done

echo "CloudWatch log groups"
for group in $(aws logs describe-log-groups --log-group-name-prefix "/aws/eks/$CLUSTER/" \
  --query 'logGroups[].logGroupName' --output text | lines); do
  echo "  $group"
  try aws logs delete-log-group --log-group-name "$group"
done

echo "SQS queues"
for url in $(aws sqs list-queues --queue-name-prefix "$PREFIX-" --query 'QueueUrls' --output text | lines); do
  echo "  ${url##*/}"
  try aws sqs delete-queue --queue-url "$url"
done

echo "S3 buckets"
for bucket in $(aws s3api list-buckets --query "Buckets[?starts_with(Name, '$PREFIX-')].Name" --output text | lines); do
  echo "  $bucket"
  aws s3api list-objects-v2 --bucket "$bucket" --query 'Contents[].Key' --output text | lines |
    while read -r key; do try aws s3api delete-object --bucket "$bucket" --key "$key"; done
  try aws s3api delete-bucket --bucket "$bucket"
done

echo "VPC"
for vpc in $(aws ec2 describe-vpcs --filters "Name=tag:demo,Values=$PREFIX" --query 'Vpcs[].VpcId' --output text | lines); do
  echo "  $vpc: waiting for EKS to release its network interfaces"
  for _ in $(seq 1 30); do
    enis="$(aws ec2 describe-network-interfaces --filters "Name=vpc-id,Values=$vpc" \
      --query 'NetworkInterfaces[].NetworkInterfaceId' --output text | lines)"
    [ -z "$enis" ] && break
    sleep 20
  done
  for eni in $(aws ec2 describe-network-interfaces --filters "Name=vpc-id,Values=$vpc" "Name=status,Values=available" \
    --query 'NetworkInterfaces[].NetworkInterfaceId' --output text | lines); do
    echo "  network interface $eni"
    try aws ec2 delete-network-interface --network-interface-id "$eni"
  done
  for sg in $(aws ec2 describe-security-groups --filters "Name=vpc-id,Values=$vpc" \
    --query "SecurityGroups[?GroupName!='default'].GroupId" --output text | lines); do
    echo "  security group $sg"
    try aws ec2 delete-security-group --group-id "$sg"
  done
  for igw in $(aws ec2 describe-internet-gateways --filters "Name=attachment.vpc-id,Values=$vpc" \
    --query 'InternetGateways[].InternetGatewayId' --output text | lines); do
    echo "  internet gateway $igw"
    try aws ec2 detach-internet-gateway --internet-gateway-id "$igw" --vpc-id "$vpc"
    try aws ec2 delete-internet-gateway --internet-gateway-id "$igw"
  done
  for subnet in $(aws ec2 describe-subnets --filters "Name=vpc-id,Values=$vpc" \
    --query 'Subnets[].SubnetId' --output text | lines); do
    echo "  subnet $subnet"
    try aws ec2 delete-subnet --subnet-id "$subnet"
  done
  for rt in $(aws ec2 describe-route-tables --filters "Name=vpc-id,Values=$vpc" \
    --query 'RouteTables[?!(Associations[?Main])].RouteTableId' --output text | lines); do
    echo "  route table $rt"
    try aws ec2 delete-route-table --route-table-id "$rt"
  done
  echo "  vpc $vpc"
  try aws ec2 delete-vpc --vpc-id "$vpc"
done

# What is left, checked against each service.
leftovers() {
  cluster_exists && echo "eks cluster $CLUSTER"
  aws resourcegroupstaggingapi get-resources --tag-filters "Key=demo,Values=$PREFIX" \
    --query 'ResourceTagMappingList[].ResourceARN' --output text | lines | grep -v '^arn:aws:eks:' | real_arns
  aws iam list-roles --query "Roles[?starts_with(RoleName, '$PREFIX-')].Arn" --output text | lines
  for arn in $(aws iam list-open-id-connect-providers --query 'OpenIDConnectProviderList[].Arn' --output text | lines); do
    [ "$(aws iam list-open-id-connect-provider-tags --open-id-connect-provider-arn "$arn" \
      --query "Tags[?Key=='demo'].Value | [0]" --output text)" = "$PREFIX" ] && echo "oidc provider $arn"
  done
  aws ec2 describe-vpcs --filters "Name=tag:demo,Values=$PREFIX" --query 'Vpcs[].VpcId' --output text | lines | sed 's/^/vpc /'
  aws ec2 describe-instances --filters "Name=tag:eks:cluster-name,Values=$CLUSTER" \
    "Name=instance-state-name,Values=pending,running,stopping,stopped,shutting-down" \
    --query 'Reservations[].Instances[].InstanceId' --output text | lines | sed 's/^/instance /'
  aws ec2 describe-volumes --filters "Name=tag:eks:cluster-name,Values=$CLUSTER" \
    --query 'Volumes[].VolumeId' --output text | lines | sed 's/^/volume /'
  aws ec2 describe-volumes --filters "Name=tag-key,Values=kubernetes.io/cluster/$CLUSTER" \
    --query 'Volumes[].VolumeId' --output text | lines | sed 's/^/volume /'
  aws ec2 describe-launch-templates --filters "Name=tag:eks:cluster-name,Values=$CLUSTER" \
    --query 'LaunchTemplates[].LaunchTemplateId' --output text | lines | sed 's/^/launch template /'
  aws autoscaling describe-auto-scaling-groups \
    --query "AutoScalingGroups[?Tags[?Key=='eks:cluster-name' && Value=='$CLUSTER']].AutoScalingGroupName" \
    --output text | lines | sed 's/^/auto scaling group /'
  aws ec2 describe-security-groups --filters "Name=tag:aws:eks:cluster-name,Values=$CLUSTER" \
    --query 'SecurityGroups[].GroupId' --output text | lines | sed 's/^/security group /'
  aws logs describe-log-groups --log-group-name-prefix "/aws/eks/$CLUSTER/" \
    --query 'logGroups[].logGroupName' --output text | lines | sed 's/^/log group /'
  aws s3api list-buckets --query "Buckets[?starts_with(Name, '$PREFIX-')].Name" --output text | lines | sed 's/^/s3 bucket /'
  aws sqs list-queues --queue-name-prefix "$PREFIX-" --query 'QueueUrls' --output text | lines | sed 's/^/sqs queue /'
  aws elbv2 describe-load-balancers --query "LoadBalancers[?starts_with(LoadBalancerName, 'k8s-') || contains(LoadBalancerName, '$PREFIX')].LoadBalancerArn" \
    --output text | lines | sed 's/^/load balancer /'
  return 0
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

if [ -n "$left" ]; then
  echo "teardown: these are still there:" >&2
  printf '%s\n' "$left" | sed 's/^/  /' >&2
  echo "teardown: $FAILURES deletes failed; run teardown.sh again, or remove these by hand" >&2
  exit 1
fi
echo "Nothing tagged demo=$PREFIX, named $PREFIX-* or made by EKS for $CLUSTER is left."
