data "terraform_remote_state" "network" {
  backend = "remote"

  config = {
    hostname     = "platform.example.com"
    organization = "quillfield"
    workspaces = {
      name = "network-${var.env}"
    }
  }
}

data "terraform_remote_state" "messaging" {
  backend = "remote"

  config = {
    hostname     = "platform.example.com"
    organization = "quillfield"
    workspaces = {
      name = "messaging-${var.env}"
    }
  }
}
