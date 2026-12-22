// behold#1308: a policy that quotes a sensitive value in its message, to show behold replaces it.
import { deny, policy, warn } from "@intentius/chant/plan-policy";

interface Change {
  address: string;
  type: string;
  change: { after: Record<string, unknown> | null };
}

export default policy("no-plain-password", (plan) =>
  ((plan as { resource_changes?: Change[] }).resource_changes ?? []).flatMap((r) =>
    r.type === "local_sensitive_file"
      ? [deny(`${r.address} writes ${String(r.change.after?.content)}`, r.address)]
      : r.type === "local_file"
        ? [warn(`${r.address} is world-readable`, { resource: r.address, rule: "file-mode" })]
        : [],
  ),
);
