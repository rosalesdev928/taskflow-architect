data "aws_availability_zones" "available" {
  state = "available"
}

data "aws_ec2_managed_prefix_list" "cloudfront" {
  name = "com.amazonaws.global.cloudfront.origin-facing"
}

locals {
  name  = "taskflow-${var.environment}"
  zones = toset(["0", "1"])
  # One NAT gateway is a single point of failure; one per zone doubles its cost.
  nat_zones = var.high_availability ? local.zones : toset(["0"])
}

resource "aws_vpc" "main" {
  cidr_block           = "10.20.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = local.name }
}

# Nothing uses it, so it allows nothing.
resource "aws_default_security_group" "default" {
  vpc_id = aws_vpc.main.id
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id
}

# Only the NAT gateways live here. No service has a public address.
resource "aws_subnet" "public" {
  for_each          = local.zones
  vpc_id            = aws_vpc.main.id
  availability_zone = data.aws_availability_zones.available.names[each.key]
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, each.key)
  tags              = { Name = "${local.name}-public-${each.key}" }
}

resource "aws_subnet" "services" {
  for_each          = local.zones
  vpc_id            = aws_vpc.main.id
  availability_zone = data.aws_availability_zones.available.names[each.key]
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, each.key + 10)
  tags              = { Name = "${local.name}-services-${each.key}" }
}

# Without a route to the internet.
resource "aws_subnet" "data" {
  for_each          = local.zones
  vpc_id            = aws_vpc.main.id
  availability_zone = data.aws_availability_zones.available.names[each.key]
  cidr_block        = cidrsubnet(aws_vpc.main.cidr_block, 8, each.key + 20)
  tags              = { Name = "${local.name}-data-${each.key}" }
}

resource "aws_eip" "nat" {
  for_each   = local.nat_zones
  domain     = "vpc"
  depends_on = [aws_internet_gateway.main]
}

resource "aws_nat_gateway" "main" {
  for_each      = local.nat_zones
  subnet_id     = aws_subnet.public[each.key].id
  allocation_id = aws_eip.nat[each.key].id
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }
}

resource "aws_route_table_association" "public" {
  for_each       = local.zones
  subnet_id      = aws_subnet.public[each.key].id
  route_table_id = aws_route_table.public.id
}

resource "aws_route_table" "services" {
  for_each = local.zones
  vpc_id   = aws_vpc.main.id
  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.main[var.high_availability ? each.key : "0"].id
  }
}

resource "aws_route_table_association" "services" {
  for_each       = local.zones
  subnet_id      = aws_subnet.services[each.key].id
  route_table_id = aws_route_table.services[each.key].id
}

# Free, and image layers come from S3: most of the traffic avoids the NAT gateway.
resource "aws_vpc_endpoint" "s3" {
  vpc_id          = aws_vpc.main.id
  service_name    = "com.amazonaws.${var.region}.s3"
  route_table_ids = [for table in aws_route_table.services : table.id]
}

# One group per component. Each rule below is an arrow of the diagram.
resource "aws_security_group" "component" {
  for_each    = toset(["alb", "api", "relay", "worker", "setup", "postgres", "redis", "rabbitmq"])
  name        = "${local.name}-${each.key}"
  description = "TaskFlow ${each.key}"
  vpc_id      = aws_vpc.main.id
}

locals {
  connections = {
    alb-api         = { from = "alb", to = "api", port = 3001 }
    api-postgres    = { from = "api", to = "postgres", port = 5432 }
    api-redis       = { from = "api", to = "redis", port = 6379 }
    relay-postgres  = { from = "relay", to = "postgres", port = 5432 }
    relay-rabbitmq  = { from = "relay", to = "rabbitmq", port = 5671 }
    worker-postgres = { from = "worker", to = "postgres", port = 5432 }
    worker-rabbitmq = { from = "worker", to = "rabbitmq", port = 5671 }
    setup-postgres  = { from = "setup", to = "postgres", port = 5432 }
  }
}

resource "aws_vpc_security_group_ingress_rule" "connection" {
  for_each                     = local.connections
  security_group_id            = aws_security_group.component[each.value.to].id
  referenced_security_group_id = aws_security_group.component[each.value.from].id
  ip_protocol                  = "tcp"
  from_port                    = each.value.port
  to_port                      = each.value.port
}

resource "aws_vpc_security_group_egress_rule" "connection" {
  for_each                     = local.connections
  security_group_id            = aws_security_group.component[each.value.from].id
  referenced_security_group_id = aws_security_group.component[each.value.to].id
  ip_protocol                  = "tcp"
  from_port                    = each.value.port
  to_port                      = each.value.port
}

# To pull images, read secrets and write logs.
resource "aws_vpc_security_group_egress_rule" "aws_apis" {
  for_each          = toset(["api", "relay", "worker", "setup"])
  security_group_id = aws_security_group.component[each.key].id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_vpc_security_group_ingress_rule" "cloudfront" {
  security_group_id = aws_security_group.component["alb"].id
  prefix_list_id    = data.aws_ec2_managed_prefix_list.cloudfront.id
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
}
