import { SecurityGroup } from "@intentius/chant-lexicon-aws";
import { vpc } from "./network";
import { prodTags } from "./tags";

// Planted fault: port 8080 is open to the internet. Only 443 should be.
const edgeIngress = [
  { Description: "HTTPS", IpProtocol: "tcp", FromPort: 443, ToPort: 443, CidrIp: "0.0.0.0/0" },
  { Description: "Debug listener", IpProtocol: "tcp", FromPort: 8080, ToPort: 8080, CidrIp: "0.0.0.0/0" },
];

export const edge = new SecurityGroup({
  GroupName: "shop-prod-edge",
  GroupDescription: "What the internet may reach.",
  VpcId: vpc.VpcId,
  SecurityGroupIngress: edgeIngress,
  Tags: prodTags,
});

const serviceIngress = [
  { Description: "HTTPS from inside the network", IpProtocol: "tcp", FromPort: 443, ToPort: 443, CidrIp: "10.60.0.0/16" },
];

export const service = new SecurityGroup({
  GroupName: "shop-prod-service",
  GroupDescription: "What the network itself may reach.",
  VpcId: vpc.VpcId,
  SecurityGroupIngress: serviceIngress,
  Tags: prodTags,
});
