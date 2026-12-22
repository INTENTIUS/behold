import { KMSAlias, KmsKey, LogGroup, ManagedPolicy, Role } from "@intentius/chant-lexicon-aws";
import { platformTags } from "./tags";

export const shopKey = new KmsKey({
  Description: "The platform key: buckets, queues and log groups.",
  PendingWindowInDays: 14,
  EnableKeyRotation: true,
  Tags: platformTags,
});

export const shopAlias = new KMSAlias({
  AliasName: "alias/shop-prod",
  TargetKeyId: shopKey.KeyId,
});

export const audit = new LogGroup({
  LogGroupName: "/shop-prod/audit",
  RetentionInDays: 90,
  KmsKeyId: shopKey.Arn,
  Tags: platformTags,
});

const boundaryDocument = {
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Action: ["s3:GetObject", "s3:PutObject", "sqs:*", "logs:PutLogEvents"],
      Resource: [
        "arn:aws:s3:::shop-prod-*",
        "arn:aws:sqs:*:*:shop-prod-*",
        "arn:aws:logs:*:*:log-group:/service/shop-prod-*",
      ],
    },
  ],
};

// The permissions boundary every role in the shop carries.
export const boundary = new ManagedPolicy({
  ManagedPolicyName: "shop-prod-boundary",
  Description: "Ceiling for every role in the shop.",
  PolicyDocument: boundaryDocument,
});

const codebuildTrust = {
  Version: "2012-10-17",
  Statement: [{ Effect: "Allow", Principal: { Service: "codebuild.amazonaws.com" }, Action: "sts:AssumeRole" }],
};

export const deploy = new Role({
  RoleName: "shop-prod-deploy",
  AssumeRolePolicyDocument: codebuildTrust,
  PermissionsBoundary: boundary.PolicyArn,
  Tags: platformTags,
});
