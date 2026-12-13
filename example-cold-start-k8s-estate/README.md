# Quillfield's Terraform, on Kubernetes

Quillfield is a small freight company. This is the part of its infrastructure
repository that runs on Kubernetes. Seven teams each own one folder. Every
folder ran on the hosted platform through a `cloud` block. The platform held
the state and some variable values. Folders read each other's outputs through
it.

Quillfield kept this repository and its kubeconfig. The platform is gone.
Everything below still runs in the cluster.

The code uses `hashicorp/kubernetes` (3.3.0) and `hashicorp/helm` (3.3.0), plus
`hashicorp/tls` (4.4.2) and `hashicorp/random` (3.9.1) for three generated
values. Credentials are never in the code: they come from the kubeconfig.

## Folders

| Folder | Team | What it holds | Reads from | Provider context from |
|---|---|---|---|---|
| `platform` | platform | Four namespaces, a quota and a limit range in three of them, a priority class, the read-only ClusterRole and its binding, the `ShipmentRoute` CRD, the shared `kube-public/qfl-cluster-info` ConfigMap | nothing | `var.kube_context` |
| `access` | security | The CI deployer's service account and token Secret, the deployer ClusterRole, one RoleBinding per app namespace | `platform` | `platform` output |
| `edge` | platform | The ingress-nginx chart, and the default TLS Secret from a self-signed key | `platform` | `platform` output |
| `orders` | orders | The orders API (from the `service` module), its Ingress, autoscaler, disruption budget, settings, webhook signing Secret, Role, RoleBinding and a CronJob | `platform`, `edge` | `platform` output |
| `shipments` | integrations | A StatefulSet cache with its Service, ConfigMap and NetworkPolicy, two `ShipmentRoute` custom resources, keys added to the shared ConfigMap | `platform` | `platform` output |
| `observability` | sre | The metrics-server chart in `kube-system`, a dashboard service account and its ClusterRoleBinding, alert rules | `platform`, `edge` | `platform` output |
| `notifications` | comms | One namespace and, for email, sms and push, a ConfigMap and a sender Deployment. Deployed twice, as stage and prod | nothing | `var.kube_context` |

Every read is a `terraform_remote_state` data source with the `remote` backend,
pointing at the upstream workspace on the hosted platform. Five folders set
`config_context` in their `kubernetes` and `helm` provider blocks from
`data.terraform_remote_state.platform.outputs.kube_context`. None of them can
plan until the platform state answers.

The orders code pulls `platform.example.com/quillfield/service/kubernetes` from
the platform's registry. `modules/service` is the source the platform
published it from.

The workspaces held these variable values. None has a default here.

- `kube_context` for `platform` and `notifications`
- `env` for every folder

The notifications `cloud` block selects workspaces by the tag
`k8s-notifications`. Two carried it: `k8s-notifications-stage` and
`k8s-notifications-prod`. Each passed `-var-file=stage.tfvars` or
`-var-file=prod.tfvars` through `TF_CLI_ARGS_plan` and `TF_CLI_ARGS_apply`.
Both files are committed. They differ in `env` (so in the namespace,
`qfl-stage-notify` or `qfl-prod-notify`) and in the daily send limits. The two
deployments hold the same seven addresses; the namespace tells them apart. In
each namespace a ConfigMap and a Deployment share every name.

Every object carries `app.kubernetes.io/part-of = quillfield`,
`quillfield.example.com/team`, `quillfield.example.com/env` and
`demo = qfl-k8s`. Every name starts with `qfl-`. The workloads run the pause
image, which every kind node already has, so no workload image is pulled.

The estate holds 62 resources in state.

| Folder | In state |
|---|---|
| `platform` | 15 |
| `access` | 6 |
| `edge` | 4 |
| `orders` | 12 |
| `shipments` | 7 |
| `observability` | 4 |
| `notifications` | 7 per deployment, 14 |

Three of them exist only in state: `tls_private_key.default`,
`tls_self_signed_cert.default` and `random_password.webhook_signing`. One,
`kubernetes_config_map_v1_data.cluster_info`, the provider cannot import. Two
are Helm releases.

## Standing it up and taking it down

```sh
bash setup.sh [--keep-state <dir>]
bash teardown.sh
```

`setup.sh` creates the kind cluster `qfl-coldstart-big` (context
`kind-qfl-coldstart-big`) from the node image in `lib.sh`. It refuses any other
`--context`, refuses if the cluster exists, and checks that the context
answers as the node `qfl-coldstart-big-control-plane` on a loopback address.
Terraform and Helm get a kubeconfig cut down to that one context, so no
provider block can reach another cluster in `~/.kube/config`.

It copies each folder to a temporary directory outside the repository and adds
an override per copy.

- The `cloud` block becomes a local backend.
- Each remote state read points at the upstream copy's local state.
- The registry module block is rewritten to `modules/service`.

It applies the six single-workspace folders in the order of the table, waits
for the CRD to be established after `platform`, and creates one Job from the
CronJob by hand after `orders`. The notifications code is applied twice from
two copies with their own local state, one with `stage.tfvars` and one with
`prod.tfvars`. Two objects are then made by hand: `qfl-orders/qfl-orders-legacy`,
labelled `tofu-estate=billing-prod` (another estate's), and a changed value of
the label `quillfield.example.com/team` on `qfl-orders/qfl-orders-settings`,
as a hand edit or an older `kubectl apply` would leave it. Last it prints the
state's resource count per folder and deletes the temporary directory.
`QFL_KEEP_WORK=1` keeps it.

`--keep-state <dir>` (default `${TMPDIR:-/tmp}/qfl-coldstart-big-key`) is where
the state files are copied first, as `<folder>.tfstate` and
`notifications.stage.tfstate` and `notifications.prod.tfstate`. They never land
in this folder.

`teardown.sh` runs `kind delete cluster --name qfl-coldstart-big`, then lists
what remains: the cluster, its node container, its kubeconfig context. It exits
1 naming each if anything is left. No other cluster is touched.

Tools: kind v0.32.x, kubectl, terraform, docker and jq on the path. The node
image is the default of kind v0.32.0 (`kindest/node:v1.36.1`, digest in
`lib.sh`). Setup pulls it, the four providers, the charts `ingress-nginx`
4.15.1 (from `https://kubernetes.github.io/ingress-nginx`) and
`metrics-server` 3.14.0 (from `https://kubernetes-sigs.github.io/metrics-server/`),
and the images those charts run. Nothing else leaves the machine. The node
needs about 2 GB of memory.

## Where the walk starts

After `setup.sh` the cluster holds the whole estate and nothing owns it. No
object carries a `tofu-*` label or annotation. No state file exists in this
folder. The walk starts in a fresh clone of it, with the kubeconfig and no
access to the hosted platform. The listing is
`behold index kubernetes --context kind-qfl-coldstart-big --cluster qfl-coldstart-big`,
and with `--regions <namespace>` for one namespace.

## What the cluster holds that no block declares

Controllers and the two charts made these. The listing sees all of them.

| Where | Objects | Made by |
|---|---|---|
| `qfl-orders` (12) | ReplicaSet, 2 Pods, EndpointSlice, Endpoints, the manual Job and its Pod, 2 PodMetrics, `default` ServiceAccount, `kube-root-ca.crt`; and `qfl-orders-legacy`, made by hand | deployment, replicaset, endpoint and job controllers, metrics-server, the namespace controllers |
| `qfl-shipments` (8) | the StatefulSet's Pod, its ControllerRevision, PVC `cache-qfl-route-cache-0`, EndpointSlice, Endpoints, PodMetrics, `default` ServiceAccount, `kube-root-ca.crt` | statefulset and endpoint controllers; the PVC has no owner reference |
| `qfl-stage-notify`, `qfl-prod-notify` (11 each) | 3 ReplicaSets, 3 Pods, 3 PodMetrics, `default` ServiceAccount, `kube-root-ca.crt` | deployment and replicaset controllers |
| `qfl-ci`, `qfl-observability` (2 each) | `default` ServiceAccount, `kube-root-ca.crt` | namespace controllers |
| `ingress-nginx` (18) | the chart's Deployment, ReplicaSet, Pod, 2 Services, 2 EndpointSlices, 2 Endpoints, ConfigMap, ServiceAccount, Role, RoleBinding, PodMetrics, the release Secret `sh.helm.release.v1.ingress-nginx.v1`, the hook Secret `ingress-nginx-admission`, `default` ServiceAccount, `kube-root-ca.crt` | the chart; deployment and endpoint controllers |
| `kube-system` (10) | metrics-server's Deployment, ReplicaSet, Pod, Service, EndpointSlice, Endpoints, ServiceAccount, RoleBinding, PodMetrics, and its release Secret | the chart |
| cluster scope (10) | Namespace `ingress-nginx`; APIService `v1beta1.metrics.k8s.io`; ClusterRoles `ingress-nginx`, `system:metrics-server`, `system:metrics-server-aggregated-reader`; ClusterRoleBindings `ingress-nginx`, `metrics-server:system:auth-delegator`, `system:metrics-server`; IngressClass `nginx`; ValidatingWebhookConfiguration `ingress-nginx-admission` | the two charts, and Helm's `create_namespace` |

Of the 46 undeclared objects in the estate's own namespaces, 34 carry the
estate's labels (`demo = qfl-k8s`): they copy them from a pod template, a
Service, a CronJob or a StatefulSet. A match on labels alone claims them, and
claims `qfl-orders-legacy` with them. The Namespace `ingress-nginx` carries
only `name = ingress-nginx`. The `default` ServiceAccounts and
`kube-root-ca.crt` carry no estate label.

The hook Secret `ingress-nginx-admission` has no annotation, label or owner
reference. The release Secret carries only Helm's own labels. The chart's
ReplicaSet copies the `meta.helm.sh/release-name` annotation from its
Deployment; the Pod does not.

## What the walk should find

| Address | What was lost | What consumes it |
|---|---|---|
| `random_password.webhook_signing` | The signing secret given to partners | `kubernetes_secret_v1.webhook_signing` (its `signing_key`) |
| `tls_private_key.default`, `tls_self_signed_cert.default` | The key and the certificate | `kubernetes_secret_v1.default_tls` (`tls.key`, `tls.crt`) |
| `kubernetes_config_map_v1_data.cluster_info` | Which keys `shipments` wrote to `kube-public/qfl-cluster-info` | nothing; the provider rejects `import` |
| `helm_release.ingress_nginx`, `helm_release.metrics_server` | `repository`, `timeout` and the `values` argument | the cluster's release, found by its `sh.helm.release.v1.<name>.v1` Secret |

The three generated values are read back from the Secrets, not made again.
Importing a release by `namespace/name` and planning shows an in-place update
that adds `repository` and `values`, resets `timeout` from 300 to 600 and
re-renders the chart. Applying it is a `helm upgrade`: a second revision.

`qfl-cluster-info` belongs to `platform`. `shipments` adds keys to it as field
manager `qfl-shipments`; `platform` holds the rest as `ignore_changes = [data]`.
Only `platform` may import it.

## Answer key

`setup.sh` copies the throwaway state to `<dir>`. A walk is scored against it
on three counts.

- Pairing: each address in a key, with the id in its
  `instances[].attributes.id`, appears in the walk's result with that import
  id. `jq -r '.resources[] | select(.mode=="managed") | "\(.type).\(.name) \(.instances[].attributes.id // "-")"' <folder>.tfstate`
  prints them.
- Neighbours: the undeclared objects above are reported as controller-made or
  Helm's, none as live with no code, and none gets a `generate`.
  `qfl-orders-legacy` is refused for its `tofu-estate` label.
- Plan: with a key as state, `terraform plan` in a copy of its folder (backend
  and remote state overridden to local files, the workspace variables set as in
  `setup.sh`) shows no changes, with one exception. `orders` shows the hand-set
  label on `qfl-orders-settings` returning to `orders`.

## Cost

Nothing. One kind node on the local Docker daemon, and no cloud account.
