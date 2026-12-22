import { InternetGateway, Subnet, VPCGatewayAttachment, Vpc } from "@intentius/chant-lexicon-aws";
import { prodTags } from "./tags";

export const vpc = new Vpc({
  CidrBlock: "10.60.0.0/16",
  EnableDnsHostnames: true,
  EnableDnsSupport: true,
  Tags: prodTags,
});

export const gateway = new InternetGateway({
  Tags: prodTags,
});

export const gatewayAttachment = new VPCGatewayAttachment({
  VpcId: vpc.VpcId,
  InternetGatewayId: gateway.InternetGatewayId,
});

export const publicA = new Subnet({
  VpcId: vpc.VpcId,
  CidrBlock: "10.60.0.0/24",
  AvailabilityZone: "us-east-1a",
  Tags: prodTags,
});

export const publicB = new Subnet({
  VpcId: vpc.VpcId,
  CidrBlock: "10.60.1.0/24",
  AvailabilityZone: "us-east-1b",
  Tags: prodTags,
});
