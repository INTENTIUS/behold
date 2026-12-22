import { Ref } from "@intentius/chant-lexicon-aws";
import { publicA, publicB } from "./network";
import { boundary, shopKey } from "./platform";
import { edge, service } from "./security";
import { Service } from "./service";
import { artifacts, uploads } from "./storage";

// checkout takes the shop's uploads and is reached from the internet.
//
// Planted fault: it passes no `queueKmsKeyArn`, so its work queue is stored
// unencrypted.
export const checkout = Service({
  name: "shop-prod-checkout",
  image: "111122223333.dkr.ecr.us-east-1.amazonaws.com/shop/checkout:1.0.0",
  subnetIds: [publicA.SubnetId, publicB.SubnetId],
  securityGroupIds: [edge.GroupId, service.GroupId],
  dataBucket: Ref(uploads),
  boundaryArn: boundary.PolicyArn,
  kmsKeyArn: shopKey.Arn,
});

// catalog is the clean one: internal, and every part of it under the platform key.
export const catalog = Service({
  name: "shop-prod-catalog",
  image: "111122223333.dkr.ecr.us-east-1.amazonaws.com/shop/catalog:1.0.0",
  subnetIds: [publicA.SubnetId, publicB.SubnetId],
  securityGroupIds: [service.GroupId],
  dataBucket: Ref(artifacts),
  boundaryArn: boundary.PolicyArn,
  kmsKeyArn: shopKey.Arn,
  queueKmsKeyArn: shopKey.Arn,
});
