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
