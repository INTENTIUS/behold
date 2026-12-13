locals {
  name = "qfl-${var.env}"
}

resource "aws_vpc" "main" {
  cidr_block           = var.vpc_cidr
  enable_dns_support   = true
  enable_dns_hostnames = true

  tags = {
    Name = "${local.name}-vpc"
  }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id

  tags = {
    Name = "${local.name}-igw"
  }
}

module "public_subnets" {
  source = "../vendor/modules/subnet-tier"

  name   = "${local.name}-public"
  vpc_id = aws_vpc.main.id
  subnets = {
    a = { az = "${var.region}a", cidr = cidrsubnet(var.vpc_cidr, 8, 0) }
    b = { az = "${var.region}b", cidr = cidrsubnet(var.vpc_cidr, 8, 1) }
  }
  map_public_ip_on_launch = true
}

module "private_subnets" {
  source = "../vendor/modules/subnet-tier"

  name   = "${local.name}-private"
  vpc_id = aws_vpc.main.id
  subnets = {
    a = { az = "${var.region}a", cidr = cidrsubnet(var.vpc_cidr, 8, 10) }
    b = { az = "${var.region}b", cidr = cidrsubnet(var.vpc_cidr, 8, 11) }
  }
}

resource "aws_route" "public_internet" {
  route_table_id         = module.public_subnets.route_table_id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id             = aws_internet_gateway.main.id
}

resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.main.id
  service_name      = "com.amazonaws.${var.region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids = [
    module.public_subnets.route_table_id,
    module.private_subnets.route_table_id,
  ]

  tags = {
    Name = "${local.name}-s3-endpoint"
  }
}

resource "aws_network_acl" "private" {
  vpc_id     = aws_vpc.main.id
  subnet_ids = values(module.private_subnets.subnet_ids)

  ingress {
    rule_no    = 100
    protocol   = "-1"
    action     = "allow"
    cidr_block = var.vpc_cidr
    from_port  = 0
    to_port    = 0
  }

  ingress {
    rule_no    = 200
    protocol   = "tcp"
    action     = "allow"
    cidr_block = "0.0.0.0/0"
    from_port  = 1024
    to_port    = 65535
  }

  egress {
    rule_no    = 100
    protocol   = "-1"
    action     = "allow"
    cidr_block = "0.0.0.0/0"
    from_port  = 0
    to_port    = 0
  }

  tags = {
    Name = "${local.name}-private-acl"
  }
}

resource "aws_security_group" "internal" {
  name        = "${local.name}-internal"
  description = "Traffic between services inside the VPC"
  vpc_id      = aws_vpc.main.id

  tags = {
    Name = "${local.name}-internal"
  }
}

resource "aws_vpc_security_group_ingress_rule" "internal_from_vpc" {
  security_group_id = aws_security_group.internal.id
  description       = "Anything from inside the VPC"
  ip_protocol       = "-1"
  cidr_ipv4         = var.vpc_cidr
}

resource "aws_vpc_security_group_egress_rule" "internal_out" {
  security_group_id = aws_security_group.internal.id
  description       = "Anything out"
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

# The older standalone rule resource, kept beside the newer rule resources
# above. The group itself declares no inline rules.
resource "aws_security_group_rule" "internal_postgres_in" {
  type              = "ingress"
  security_group_id = aws_security_group.internal.id
  description       = "Postgres from inside the VPC"
  protocol          = "tcp"
  from_port         = 5432
  to_port           = 5432
  cidr_blocks       = [var.vpc_cidr]
}

resource "aws_security_group_rule" "internal_https_out" {
  type              = "egress"
  security_group_id = aws_security_group.internal.id
  description       = "HTTPS out"
  protocol          = "tcp"
  from_port         = 443
  to_port           = 443
  cidr_blocks       = ["0.0.0.0/0"]
}
