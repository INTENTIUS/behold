import { Bucket, Ref, S3BucketPolicy } from "@intentius/chant-lexicon-aws";
import { shopKey } from "./platform";
import { prodTags } from "./tags";

const underPlatformKey = {
  ServerSideEncryptionConfiguration: [
    { ServerSideEncryptionByDefault: { SSEAlgorithm: "aws:kms", KMSMasterKeyID: shopKey.Arn } },
  ],
};

const versioned = { Status: "Enabled" };

const allBlocked = {
  BlockPublicAcls: true,
  BlockPublicPolicy: true,
  IgnorePublicAcls: true,
  RestrictPublicBuckets: true,
};

export const artifacts = new Bucket({
  BucketName: "shop-prod-artifacts",
  VersioningConfiguration: versioned,
  PublicAccessBlockConfiguration: allBlocked,
  BucketEncryption: underPlatformKey,
  Tags: prodTags,
});

const artifactsName = Ref(artifacts);

const denyInsecureTransport = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "DenyInsecureTransport",
      Effect: "Deny",
      Principal: "*",
      Action: "s3:*",
      Resource: ["arn:aws:s3:::shop-prod-artifacts", "arn:aws:s3:::shop-prod-artifacts/*"],
      Condition: { Bool: { "aws:SecureTransport": "false" } },
    },
  ],
};

export const artifactsPolicy = new S3BucketPolicy({
  Bucket: artifactsName,
  PolicyDocument: denyInsecureTransport,
});

export const uploads = new Bucket({
  BucketName: "shop-prod-uploads",
  PublicAccessBlockConfiguration: allBlocked,
  BucketEncryption: underPlatformKey,
  Tags: prodTags,
});

const uploadsName = Ref(uploads);

const denyInsecureUploads = {
  Version: "2012-10-17",
  Statement: [
    {
      Sid: "DenyInsecureTransport",
      Effect: "Deny",
      Principal: "*",
      Action: "s3:*",
      Resource: ["arn:aws:s3:::shop-prod-uploads", "arn:aws:s3:::shop-prod-uploads/*"],
      Condition: { Bool: { "aws:SecureTransport": "false" } },
    },
  ],
};

export const uploadsPolicy = new S3BucketPolicy({
  Bucket: uploadsName,
  PolicyDocument: denyInsecureUploads,
});
