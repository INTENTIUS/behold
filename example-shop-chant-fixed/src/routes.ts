import { EC2Route, RouteTable, SubnetRouteTableAssociation } from "@intentius/chant-lexicon-aws";
import { gateway, gatewayAttachment, publicA, publicB, vpc } from "./network";
import { prodTags } from "./tags";

export const publicRoutes = new RouteTable({
  VpcId: vpc.VpcId,
  Tags: prodTags,
});

export const publicDefault = new EC2Route(
  {
    RouteTableId: publicRoutes.RouteTableId,
    DestinationCidrBlock: "0.0.0.0/0",
    GatewayId: gateway.InternetGatewayId,
  },
  { DependsOn: [gatewayAttachment] },
);

export const publicAssociationA = new SubnetRouteTableAssociation({
  SubnetId: publicA.SubnetId,
  RouteTableId: publicRoutes.RouteTableId,
});

export const publicAssociationB = new SubnetRouteTableAssociation({
  SubnetId: publicB.SubnetId,
  RouteTableId: publicRoutes.RouteTableId,
});
