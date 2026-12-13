# Small cold-start estate on Kubernetes

One Terraform root, ten Kubernetes objects in one namespace, no modules, no
charts and no CRDs. Its `cloud` block points at a hosted platform that no
longer answers, so the state is gone and the objects are live in a local kind
cluster.

| Address | What it is | Import id |
| --- | --- | --- |
| `kubernetes_namespace_v1.tracker` | namespace `qfl-tracker` | `qfl-tracker` |
| `kubernetes_service_account_v1.api` | identity the API runs as | `qfl-tracker/tracker-api` |
| `kubernetes_config_map_v1.settings` | carrier endpoints, poll interval | `qfl-tracker/tracker-settings` |
| `kubernetes_secret_v1.partner_token` | carrier API token, from a sensitive variable | `qfl-tracker/partner-token` |
| `kubernetes_deployment_v1.api` | the API, two replicas of the pause image | `qfl-tracker/tracker-api` |
| `kubernetes_service_v1.api` | ClusterIP service | `qfl-tracker/tracker-api` |
| `kubernetes_ingress_v1.api` | route for `track.quillfield.example`; no controller, so it is stored and never served | `qfl-tracker/tracker-api` |
| `kubernetes_role_v1.read_settings` | read the ConfigMap and Secret | `qfl-tracker/read-settings` |
| `kubernetes_role_binding_v1.api` | binds the service account to the role | `qfl-tracker/tracker-api` |
| `kubernetes_network_policy_v1.api` | only the `ingress` namespace may reach the API | `qfl-tracker/tracker-api-ingress` |

The service account, deployment, service, ingress and role binding share one
name, `tracker-api`, across five kinds.

Every object carries `app.kubernetes.io/part-of = quillfield`,
`quillfield.example.com/team = tracking` and `demo = qfl-k8s-small`. The
provider reads the kubeconfig context in `var.kube_context`, which defaults to
`kind-qfl-coldstart`. No credential is in the code.

## The seven neighbours

Setup leaves seven more objects in the namespace. Controllers made them and
no block declares them:

| Object | Made by | Owner reference | Carries the estate's labels |
| --- | --- | --- | --- |
| ReplicaSet `tracker-api-<hash>` | deployment controller | Deployment | yes |
| Pod `tracker-api-<hash>-<id>`, two | replicaset controller | ReplicaSet | yes |
| EndpointSlice `tracker-api-<id>` | endpoint-slice controller | Service | yes |
| Endpoints `tracker-api` | endpoints controller | none | yes |
| ServiceAccount `default` | service-account controller | none | no |
| ConfigMap `kube-root-ca.crt` | root-CA publisher | none | no |

A walk pairs the ten, lists these seven as controller-made, and offers no
`generate` for them. Five of the seven copy the estate's labels from the
template or the Service, so a label match alone claims objects no block
declares.

## Run it

```
bash setup.sh [--keep-state <dir>]
bash teardown.sh
```

`setup.sh` creates the kind cluster `qfl-coldstart` (context
`kind-qfl-coldstart`) from the node image named in the script, then applies
the root from a temporary copy with a local backend, waits for the rollout and
prints what exists. It names the context on every call and refuses unless the
context answers as the node `qfl-coldstart-control-plane` on a loopback
address, and refuses if the cluster or the namespace already exists. The
estate folder stays stateless.

`teardown.sh` runs `kind delete cluster --name qfl-coldstart`, lists what it
removed, and exits 1 naming the cluster, container or kubeconfig context if
any of them remains. No other cluster is touched.

Tools: kind, kubectl, terraform and docker on the path. The node image is the
default of kind v0.32.0 (`kindest/node:v1.36.1`, digest in `setup.sh`). Setup
pulls it and the `hashicorp/kubernetes` provider (3.3.0) if they are not
cached; nothing else leaves the machine.

## Answer key

`setup.sh` copies the throwaway state to `<dir>/k8s-small.tfstate`; without
`--keep-state` the directory is `${TMPDIR:-/tmp}/qfl-coldstart-key`. It never
lands inside this folder.

A walk is scored against it on three counts:

- Pairing: each of the ten addresses in the key, with the id in its
  `instances[0].attributes.id`, appears in the walk's result with that
  import id. `jq -r '.resources[] | "\(.type).\(.name) \(.instances[0].attributes.id)"' k8s-small.tfstate`
  prints the ten pairs.
- Neighbours: the seven objects above are reported as controller-made, none
  as live with no code, and none gets a `generate`.
- Plan: with the key as state, `terraform plan` in a copy of this folder
  (backend overridden to a local file, `partner_token` set to the value in `setup.sh`)
  shows no changes. The walk's
  own imported state is held to the same plan.

## Cost

Nothing. One kind node on the local Docker daemon, about 2 GB of memory while
it runs, and no cloud account.
