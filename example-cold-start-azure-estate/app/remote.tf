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

data "terraform_remote_state" "identity" {
  backend = "remote"

  config = {
    hostname     = "platform.example.com"
    organization = "quillfield"
    workspaces = {
      name = "identity-${var.env}"
    }
  }
}

data "terraform_remote_state" "data" {
  backend = "remote"

  config = {
    hostname     = "platform.example.com"
    organization = "quillfield"
    workspaces = {
      name = "data-${var.env}"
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

data "terraform_remote_state" "observability" {
  backend = "remote"

  config = {
    hostname     = "platform.example.com"
    organization = "quillfield"
    workspaces = {
      name = "observability-${var.env}"
    }
  }
}
