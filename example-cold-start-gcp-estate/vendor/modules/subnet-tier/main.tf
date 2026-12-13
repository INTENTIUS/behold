# Vendored copy of platform.example.com/quillfield/subnet-tier/google 1.4.0.
# The network root is applied before anything else, so it does not read
# modules from the platform's registry.

variable "name" {
  type = string
}

variable "network" {
  type = string
}

variable "region" {
  type = string
}

variable "subnets" {
  type = map(object({
    cidr = string
  }))
}

variable "private_google_access" {
  type    = bool
  default = false
}

# One router and NAT gateway for the tier's subnetworks.
variable "nat" {
  type    = bool
  default = false
}

resource "google_compute_subnetwork" "this" {
  for_each = var.subnets

  name                     = "${var.name}-${each.key}"
  region                   = var.region
  network                  = var.network
  ip_cidr_range            = each.value.cidr
  private_ip_google_access = var.private_google_access
}

resource "google_compute_router" "this" {
  count = var.nat ? 1 : 0

  name    = "${var.name}-router"
  region  = var.region
  network = var.network
}

resource "google_compute_router_nat" "this" {
  count = var.nat ? 1 : 0

  name                               = "${var.name}-nat"
  router                             = google_compute_router.this[0].name
  region                             = var.region
  nat_ip_allocate_option             = "AUTO_ONLY"
  source_subnetwork_ip_ranges_to_nat = "LIST_OF_SUBNETWORKS"

  dynamic "subnetwork" {
    for_each = google_compute_subnetwork.this

    content {
      name                    = subnetwork.value.id
      source_ip_ranges_to_nat = ["ALL_IP_RANGES"]
    }
  }
}

output "subnet_ids" {
  value = { for key, subnet in google_compute_subnetwork.this : key => subnet.id }
}

output "subnet_self_links" {
  value = { for key, subnet in google_compute_subnetwork.this : key => subnet.self_link }
}
