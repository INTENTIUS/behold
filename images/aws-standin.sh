#!/bin/sh
# behold's stand-in for aws and aws-iam-authenticator in the behold image,
# which carries neither. It answers the EKS sign-in a kubeconfig or a
# kubernetes provider's exec block runs:
#   aws eks get-token --cluster-name <name> [--region <r>] [--profile <p>] [--role-arn <arn>]
#   aws-iam-authenticator token -i <name> [-r <role>] [--region <r>]
# behold makes the token with the AWS credentials in the container
# (AWS_* variables, a mounted ~/.aws, a web identity token file) and prints
# the ExecCredential the AWS tool prints. It sits last on PATH, so an AWS
# tool mounted earlier on PATH runs in its place.
exec behold eks-token "$(basename "$0")" "$@"
