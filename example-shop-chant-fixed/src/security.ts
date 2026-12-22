import { SecurityGroup } from "@intentius/chant-lexicon-aws";
import { vpc } from "./network";
import { prodTags } from "./tags";

// Only 443 is open to the internet.
const edgeIngress = [
  { Description: "HTTPS", IpProtocol: "tcp", FromPort: 443, ToPort: 443, CidrIp: "0.0.0.0/0" },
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
