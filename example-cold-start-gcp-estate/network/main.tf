locals {
  name = "qfl-${var.env}"

  apis = ["compute.googleapis.com", "dns.googleapis.com"]

  # Instances in these tiers carry one of these network tags.
  internal_tag = "qfl-internal"
  private_tag  = "qfl-private"
  public_tag   = "qfl-public"
}

resource "google_project_service" "this" {
  for_each = toset(local.apis)

  service            = each.key
  disable_on_destroy = false
}

resource "google_compute_network" "main" {
  name                    = "${local.name}-vpc"
  auto_create_subnetworks = false
  routing_mode            = "REGIONAL"

  depends_on = [google_project_service.this]
}

module "public_subnets" {
  source = "../vendor/modules/subnet-tier"

  name    = "${local.name}-public"
  network = google_compute_network.main.id
  region  = var.region
  subnets = {
    a = { cidr = cidrsubnet(var.vpc_cidr, 8, 0) }
    b = { cidr = cidrsubnet(var.vpc_cidr, 8, 1) }
  }
}

module "private_subnets" {
  source = "../vendor/modules/subnet-tier"

  name    = "${local.name}-private"
  network = google_compute_network.main.id
  region  = var.region
  subnets = {
    a = { cidr = cidrsubnet(var.vpc_cidr, 8, 2) }
    b = { cidr = cidrsubnet(var.vpc_cidr, 8, 3) }
  }
  private_google_access = true
  nat                   = true
}

# The network's own system route to the internet gateway stays in place.
# This one has the same destination, for instances tagged qfl-public.
resource "google_compute_route" "public_internet" {
  name             = "${local.name}-public-internet"
  network          = google_compute_network.main.id
  dest_range       = "0.0.0.0/0"
  next_hop_gateway = "default-internet-gateway"
  priority         = 900
  tags             = [local.public_tag]
}

# Private zone for googleapis.com, so private subnets reach Google's APIs on
# the restricted virtual IPs.
resource "google_dns_managed_zone" "googleapis" {
  name        = "${local.name}-googleapis"
  dns_name    = "googleapis.com."
  description = "Private zone for Google APIs"
  visibility  = "private"

  private_visibility_config {
    networks {
      network_url = google_compute_network.main.id
    }
  }

  depends_on = [google_project_service.this]
}

resource "google_dns_record_set" "private_googleapis" {
  managed_zone = google_dns_managed_zone.googleapis.name
  name         = "private.googleapis.com."
  type         = "A"
  ttl          = 300
  rrdatas      = ["199.36.153.8", "199.36.153.9", "199.36.153.10", "199.36.153.11"]
}

resource "google_dns_record_set" "googleapis_wildcard" {
  managed_zone = google_dns_managed_zone.googleapis.name
  name         = "*.googleapis.com."
  type         = "CNAME"
  ttl          = 300
  rrdatas      = ["private.googleapis.com."]
}

resource "google_compute_firewall" "internal" {
  name      = "${local.name}-internal"
  network   = google_compute_network.main.id
  direction = "INGRESS"
  priority  = 1000

  source_ranges = [var.vpc_cidr]
  target_tags   = [local.internal_tag]

  allow {
    protocol = "all"
  }
}

resource "google_compute_firewall" "egress_all" {
  name      = "${local.name}-egress-all"
  network   = google_compute_network.main.id
  direction = "EGRESS"
  priority  = 1000

  destination_ranges = ["0.0.0.0/0"]

  allow {
    protocol = "all"
  }
}

resource "google_compute_firewall" "deny_public_ssh" {
  name      = "${local.name}-deny-public-ssh"
  network   = google_compute_network.main.id
  direction = "INGRESS"
  priority  = 900

  source_ranges = ["0.0.0.0/0"]
  target_tags   = [local.private_tag]

  deny {
    protocol = "tcp"
    ports    = ["22"]
  }

  log_config {
    metadata = "EXCLUDE_ALL_METADATA"
  }
}
