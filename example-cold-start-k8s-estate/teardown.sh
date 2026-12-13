#!/usr/bin/env bash
# Delete the kind cluster setup.sh made, and only that.
#
#   bash teardown.sh
#
# Runs `kind delete cluster --name qfl-coldstart-big`, which removes the node
# container with everything in it, then lists what remains: the cluster, its
# node container, and its context in the kubeconfig. kind removes the context
# itself. Exit 1, naming each, if anything is left. No other cluster, context
# or container is touched.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"
qfl_need kind docker kubectl

echo "kind:     $(kind version)"
echo "Removing"
if kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
  echo "  kind cluster $CLUSTER"
  echo "  node container $CLUSTER-control-plane"
  echo "  both Helm releases, the CRD and every namespace the estate made, with the cluster"
  kind delete cluster --name "$CLUSTER"
else
  echo "  nothing: kind has no cluster named $CLUSTER"
fi

left=""
if kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
  left="$left"$'\n'"kind cluster $CLUSTER"
fi
if docker ps -a --filter "label=io.x-k8s.kind.cluster=$CLUSTER" --format '{{.Names}}' | grep -q .; then
  left="$left"$'\n'"container $(docker ps -a --filter "label=io.x-k8s.kind.cluster=$CLUSTER" --format '{{.Names}}' | paste -sd, -)"
fi
if kubectl config get-contexts -o name 2>/dev/null | grep -qx "$CONTEXT"; then
  left="$left"$'\n'"kubeconfig context $CONTEXT"
fi

echo
if [ -n "$left" ]; then
  echo "teardown: these are still there:" >&2
  printf '%s\n' "$left" | sed '/^$/d; s/^/  /' >&2
  exit 1
fi
echo "Nothing named $CLUSTER is left."
