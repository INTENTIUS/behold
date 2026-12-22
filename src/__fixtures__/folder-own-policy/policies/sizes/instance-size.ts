// An instance size rule a person might write: the sizes come from a helper in a subdirectory.
import { deny, policy } from "@intentius/chant-lexicon-terraform/plan-policy";
import { ALLOWED_SIZES } from "./lib/sizes.ts";

export default policy("instance-size", (plan) =>
  plan
    .creates("aws_instance")
    .filter((r) => !ALLOWED_SIZES.includes(String(r.after.instance_type)))
    .map((r) => deny(`${r.address} is ${String(r.after.instance_type)}; use one of ${ALLOWED_SIZES.join(", ")}`, r)),
);
