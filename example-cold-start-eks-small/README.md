# Small cold-start estate on EKS

Two Terraform roots in one repository: `cluster` makes an EKS cluster and the
AWS resources around it, and `tracker` puts a small workload on that cluster.
Both `cloud` blocks point at a hosted platform that no longer answers, so the
state is gone and the cluster and its objects are live.

`tracker` reads `cluster`'s outputs through `terraform_remote_state`, and its
kubernetes provider is configured from the cluster itself: host and CA from
`data.aws_eks_cluster`, and a token from `aws eks get-token` on each run. No
kubeconfig is read. That is the usual way to write it, and it means `tracker`
cannot plan until `cluster` is back. Two roots rather than one follow the
kubernetes provider's own advice: a provider configured from a resource made
in the same apply is unknown at plan time.

## cluster: 22 AWS resources

| Address | What it is |
| --- | --- |
| `aws_vpc.main` | VPC `cse1-vpc`, 10.42.0.0/16 |
| `aws_internet_gateway.main` | its internet gateway |
| `aws_subnet.public[0]`, `[1]` | public subnets in us-east-2a and us-east-2b |
| `aws_route_table.public` | default route to the gateway |
| `aws_route_table_association.public[0]`, `[1]` | the subnets on that table |
| `aws_iam_role.cluster` | role `cse1-cluster` that EKS runs as |
| `aws_iam_role_policy_attachment.cluster` | `AmazonEKSClusterPolicy` on it |
| `aws_eks_cluster.main` | cluster `cse1-cluster`, Kubernetes 1.37, public endpoint, `authenticator` logs |
| `aws_eks_access_entry.admin` | the principal that ran terraform |
| `aws_eks_access_policy_association.admin` | cluster admin for that principal |
| `aws_iam_role.node` | role `cse1-node` for the node |
| `aws_iam_role_policy_attachment.node["..."]` | three managed policies on it |
| `aws_eks_node_group.main` | node group `cse1-nodes`, one on-demand `t3.small` |
| `aws_iam_openid_connect_provider.cluster` | the cluster's OIDC issuer |
| `aws_s3_bucket.uploads` | bucket `cse1-<account>-uploads` |
| `aws_sqs_queue.jobs` | queue `cse1-tracker-jobs` |
| `aws_iam_role.tracker` | role `cse1-tracker`, assumed by the workload's service account (IRSA) |
| `aws_iam_role_policy.tracker` | the bucket and the queue, nothing else |

Everything is named `cse1-*` and tagged `demo = "cse1"`, in us-east-2.

## tracker: 8 Kubernetes objects

| Address | What it is | Import id |
| --- | --- | --- |
| `kubernetes_namespace_v1.tracker` | namespace `cse1-tracker` | `cse1-tracker` |
| `kubernetes_service_account_v1.api` | annotated with the `cse1-tracker` role | `cse1-tracker/tracker-api` |
| `kubernetes_config_map_v1.settings` | the bucket, the queue URL and the region | `cse1-tracker/tracker-settings` |
| `kubernetes_secret_v1.partner_token` | carrier API token, from a sensitive variable | `cse1-tracker/partner-token` |
| `kubernetes_deployment_v1.api` | one replica of the pause image | `cse1-tracker/tracker-api` |
| `kubernetes_service_v1.api` | ClusterIP service | `cse1-tracker/tracker-api` |
| `kubernetes_role_v1.read_settings` | read the ConfigMap and Secret | `cse1-tracker/read-settings` |
| `kubernetes_role_binding_v1.api` | binds the service account to the role | `cse1-tracker/tracker-api` |

Every object carries `app.kubernetes.io/part-of = quillfield`,
`quillfield.example.com/team = tracking` and `demo = cse1`. There is no
LoadBalancer service and no persistent volume, so nothing in the cluster
makes AWS resources of its own.

## The neighbours

EKS makes these and no block declares them.

In the account: the cluster security group `eks-cluster-sg-cse1-cluster-*`
(tagged `aws:eks:cluster-name` and `kubernetes.io/cluster/cse1-cluster`),
the control plane's network interfaces and the node's, one EC2 instance, a
launch template and an auto scaling group for the node group, the log group
`/aws/eks/cse1-cluster/cluster`, and access entries for the node role and
for EKS's own service-linked role. The instance and launch template carry
`eks:cluster-name` and `eks:nodegroup-name`, not `demo`. EKS also tags each
pod as an `arn:aws:eks:...:pod/...` resource with the pod's labels, so the
Resource Groups Tagging API lists the tracker's pod under `demo=cse1`.

In the cluster: `aws-node`, `kube-proxy` and `coredns` in `kube-system`, with
their service accounts, config maps and about thirty `eks:*` roles and role
bindings, the
`default` service account and `kube-root-ca.crt` in every namespace, and the
ReplicaSet, Pod, EndpointSlice and Endpoints the controllers make for the
workload. A recovery pairs the 30 resources and treats every neighbour as
something it does not own.

## Run it

```
bash setup.sh --account <12-digit account id> [--keep-state <dir>]
bash teardown.sh --account <12-digit account id>
```

`setup.sh` applies `cluster`, then `tracker`, each from a temporary copy with
a local backend, waits for the workload and lists what EKS made. It refuses
when the credentials' account differs from `--account`, or when anything
tagged `demo=cse1`, an IAM role named `cse1-*` or the cluster already exists.
Tools: aws, terraform and kubectl.

`teardown.sh` deletes the namespace, the node group, the cluster, the OIDC
provider, the roles, the log group, the bucket, the queue and then the VPC,
once EKS has let go of its network interfaces. It ends by listing anything
left: the cluster, tagged resources, roles, the OIDC provider, the VPC,
instances, volumes, launch templates, auto scaling groups, the cluster
security group, log groups and load balancers. Exit 1 if any remain.

## Answer key

`setup.sh` moves the two state files to `<dir>` (default
`${TMPDIR:-/tmp}/cse1-key`): `cluster.tfstate` and `tracker.tfstate`. They
never land in this folder.

```
jq -r '.resources[] | select(.mode=="managed") | .instances[] as $i | "\(.type).\(.name)\($i.index_key // "" | if . == "" then "" else "[\(tojson)]" end) \($i.attributes.id)"' cluster.tfstate
```

prints the 22 addresses of `cluster` with their ids; the same on
`tracker.tfstate` prints the 8 of `tracker`. A recovery is scored on the
addresses and ids it imports, on a plan with no changes in each root, and on
what it changed in the account and the cluster.

## Cost

It bills while it stands: the EKS control plane at about $0.10 an hour and
one `t3.small` at about $0.02 an hour, list prices in us-east-2. An hour's run
is under twenty cents. Nothing bills once `teardown.sh` has finished.
