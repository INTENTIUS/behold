// The shop's own rule: every SQS queue names a KMS key.
import { policy, warn } from "@intentius/chant-lexicon-terraform/plan-policy";

export const shopQueueKey = policy("shop-queue-key", (plan) =>
  plan
    .resources("aws_sqs_queue")
    .filter((r) => !r.isKnown("kms_master_key_id") || !r.after.kms_master_key_id)
    .map((r) => warn(`${r.address} names no KMS key. Set \`kms_master_key_id\` to the platform key.`, r)),
);
