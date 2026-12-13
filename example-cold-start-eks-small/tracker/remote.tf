data "terraform_remote_state" "cluster" {
  backend = "remote"

  config = {
    hostname     = "platform.example.com"
    organization = "quillfield"
    workspaces = {
      name = "eks-small-cluster"
    }
  }
}

data "aws_eks_cluster" "main" {
  name = data.terraform_remote_state.cluster.outputs.cluster_name
}
