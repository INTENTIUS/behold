import { describe, expect, it } from "vitest";
import { auditMarks, placeAudit } from "./audit-place.js";
import { auditLimits, byTier } from "./audit-panel.js";

const f = (o) => ({ checkId: "X", severity: "warning", message: "", file: "web.yaml", lexicon: "k8s", ...o });
const DEPLOYMENT = { id: "root/root/deploymentWeb", kind: "K8s::Apps::Deployment" };
const SERVICE = { id: "root/root/serviceWeb", kind: "K8s::Core::Service" };

describe("placeAudit", () => {
  it("tells two manifests of one name apart by the kind the message names", () => {
    expect(placeAudit(f({ entity: "web", message: 'Service "web" has an unnamed port' }), [DEPLOYMENT, SERVICE])).toEqual({ node: SERVICE.id });
  });
  it("marks no card when several fit equally, and says so", () => {
    expect(placeAudit(f({ entity: "web", message: "no kind named" }), [DEPLOYMENT, SERVICE])).toEqual({ why: "2 cards on the graph are named web" });
  });
  it("finds a Terraform address in the root its file names, and inside a stacked card", () => {
    const nodes = [
      { id: "shop/prod/aws_s3_bucket.b", kind: "aws_s3_bucket", attrs: { root: "prod" } },
      { id: "shop/dev/aws_s3_bucket.b", kind: "aws_s3_bucket", attrs: { root: "dev" } },
      { id: "shop/prod/aws_sqs_queue ×2", kind: "aws_sqs_queue", attrs: { _stackOf: [{ id: "shop/prod/module.a/aws_sqs_queue.work" }, { id: "shop/prod/module.b/aws_sqs_queue.work" }] } },
    ];
    expect(placeAudit(f({ lexicon: "terraform", file: "envs/prod", entity: "envs.prod/aws_s3_bucket.b" }), nodes)).toEqual({ node: "shop/prod/aws_s3_bucket.b" });
    expect(placeAudit(f({ lexicon: "terraform", file: "envs/prod", entity: "envs.prod/module.b/aws_sqs_queue.work" }), nodes)).toEqual({ node: "shop/prod/aws_sqs_queue ×2" });
  });
  it("gives a finding with no card its reason", () => {
    expect(placeAudit(f({ entity: "Queue", lexicon: "aws" }), [DEPLOYMENT]).why).toBe("no card on the graph is Queue");
    expect(placeAudit(f({ file: "." }), [DEPLOYMENT]).why).toBe("the finding is about the folder, not one resource");
  });
  it("gathers a card's findings and every finding's place in order", () => {
    const m = auditMarks({ findings: [f({ entity: "gone" }), f({ entity: "web", message: "Deployment" })] }, [DEPLOYMENT]);
    expect(Object.keys(m.cards)).toEqual([DEPLOYMENT.id]);
    expect(m.places.map((p) => !!p.node)).toEqual([false, true]);
  });
});

describe("the Audit tab's text", () => {
  it("groups by tier, errors first", () => {
    const g = byTier([f({ tier: "report-only" }), f({ tier: "merge-worthy" }), f({ tier: "merge-worthy", severity: "error" })]);
    expect(g.map((x) => x.title)).toEqual(["Fix these", "Worth knowing"]);
    expect(g[0].items.map((x) => x.i)).toEqual([2, 1]);
  });
  it("says what was not audited", () => {
    expect(auditLimits({ unclaimed: [{ path: "a", lexicon: "fly" }], truncated: { limit: 5 } })).toEqual(["1 file not audited: no checks here for fly.", "The audit stopped at 5 files."]);
  });
});
