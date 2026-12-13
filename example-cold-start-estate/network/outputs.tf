output "vpc_id" {
  value = aws_vpc.main.id
}

output "vpc_cidr" {
  value = aws_vpc.main.cidr_block
}

output "public_subnet_ids" {
  value = module.public_subnets.subnet_ids
}

output "private_subnet_ids" {
  value = module.private_subnets.subnet_ids
}

output "internal_security_group_id" {
  value = aws_security_group.internal.id
}

output "s3_endpoint_id" {
  value = aws_vpc_endpoint.s3.id
}
