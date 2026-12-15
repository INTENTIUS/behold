// behold#1273: the cold-start result as a deck of pages. Facts in, HTML out; no browser.
import { describe, expect, it } from "vitest";
import { COLD_START_PAGE_FILE, FOLLOW_UP_CODES, NEXT_TOOL, TERRAGUCCI_LINK, coldStartPage, deckView, followUps, gainedMarkers, nextToolBand, otherChanges, placeWord, reportView, resourceWords, whenText, planYourselfLines, planShowsWords } from "./cold-start-page.js";

const ACCT = "123456789012";
const WHEN = "2026-12-12T10:20:00Z";
const plan = (o = {}) => ({ at: "2026-12-12T10:12:00Z", imports: 0, add: 0, change: 0, destroy: 0, noChanges: true, afterImport: true, ...o });
const unit = (root, declared, o = {}) => ({ root, declared, matched: declared, handMatched: 0, generated: [], plan: plan(), appliedAt: "2026-12-12T10:00:00Z", acceptedChanges: [], stateTarget: `s3://qf-state/${root}${o.deployment ? `/${o.deployment}` : ""}/terraform.tfstate`, left: [], ...o });
const nodesOf = (root, n) => Array.from({ length: n }, (_, i) => ({ address: `aws_thing.${root}_${i}`, root, source: "engine", ownership: "" }));
const key = (s) => `cloud/aws/${ACCT}/us-east-1/AWS::Res::Thing/${s}`;

/** Three folders, one deployed twice: net 3, app 2, notify 2 as stage and prod. 9 resources. */
function stateFacts(over = {}) {
  return {
    files: { name: "quillfield", roots: [{ dir: "net" }, { dir: "app" }, { dir: "notify" }], declared: { unmapped: [], regions: ["us-east-1"] }, nodes: [...nodesOf("net", 3), ...nodesOf("app", 2), ...nodesOf("notify", 2)] },
    graph: {
      sources: [{ source: "index", scopeKey: `cloud/aws/${ACCT}/ab12cd`, indexVersion: "20261212T101500Z-ab12cd34ef56.json", nodes: 12, coverage: { declaredUnlisted: [] } }],
      pairing: [{ root: "net", report: { index: { regions: ["us-east-1"] }, paired: [{ address: "aws_thing.net_0", id: "vpc-0", native_id: "vpc-0abc" }], owned: [] } }],
    },
    diff: { diff: { nodes: { added: [], removed: [], changed: [] } }, tagChanges: [] },
    run: {
      ending: "state",
      account: ACCT,
      regions: ["us-east-1"],
      firstListing: { at: "2026-12-12T09:40:00Z", resources: 12 },
      secondListing: { at: "2026-12-12T10:15:00Z", resources: 12 },
      units: [unit("net", 3), unit("app", 2), unit("notify", 2, { deployment: "stage" }), unit("notify", 2, { deployment: "prod" })],
    },
    ...over,
  };
}

function tagsFacts() {
  const f = stateFacts();
  const units = f.run.units.map(({ stateTarget: _s, ...u }) => u);
  const tagChanges = Array.from({ length: 9 }, (_, i) => ({ key: key(`r-${i}`), added: [{ tag: "tofu-estate", after: "quillfield" }, { tag: "tofu-address", after: `a.${i}` }], removed: [], changed: [] }));
  return { ...f, run: { ...f.run, ending: "stateless", units }, diff: { diff: { nodes: { added: [], removed: [], changed: tagChanges.map((t) => ({ key: t.key, properties: [{ path: "attrs.Tags[0]" }] })) } }, tagChanges } };
}

const text = (html) => html.replace(/<style>[\s\S]*?<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");
const pageOf = (html, name) => {
  const at = html.indexOf(`data-page="${name}"`);
  if (at < 0) return "";
  const end = html.indexOf("</section>", at);
  return html.slice(at, end);
};
const cells = (html) => [...pageOf(html, "before-after").matchAll(/<div class="l" data-row="(\w+)">[^<]*<\/div><div class="b"><span class="big">([^<]*)<\/span>(?:<span class="small">([^<]*)<\/span>)?<\/div><div class="a \w+"><span class="big">([^<]*)<\/span>(?:<span class="small">([^<]*)<\/span>)?/g)].map((m) => [m[1], m[2], m[4], m[5] || ""]);
const status = (html) => /data-status="(\w+)">[\s\S]*?<span>([^<]+)<\/span>/.exec(html).slice(1);
const accountLine = (html) => /data-closing="account-line">[\s\S]*?<\/svg><span>([\s\S]*?)<\/span><\/p>/.exec(html)[1].replace(/<[^>]+>/g, "");

describe("the cold-start report deck: what run5 showed", () => {
  const local = () => {
    const f = stateFacts();
    f.run.units = f.run.units.map((u) => ({ ...u, stateTarget: `${u.root}/terraform${u.deployment ? `.${u.deployment}` : ""}.tfstate`, state: { backend: "local", serial: 1, resources: u.declared, locking: "none" } }));
    return f;
  };

  it("says local state files are local files, with what to do, and no bucket", () => {
    const html = coldStartPage(local(), WHEN);
    const rely = text(pageOf(html, "rely"));
    expect(rely).toMatch(/The state files are local files in the repository folder\. Move them to a backend with versioning and locking\. Page \d+\./);
    expect(rely).not.toContain("bucket");
    const where = text(pageOf(html, "where"));
    expect(where).toContain("local file");
    expect(where).not.toContain("versioning unknown");
  });

  it("names the updates that changed no value, each kind in its own sentence, with why", () => {
    const f = local();
    f.run.units[1] = { ...f.run.units[1], acceptedChanges: [{ address: "aws_sqs_queue.q", attributes: ["tags"], kind: "quiet", why: "tags.team repeats the provider's default tags" }], applied: { import: 2, add: 0, change: 1, destroy: 0 } };
    const t = text(pageOf(coldStartPage(f, WHEN), "accepted"));
    // A record with no kind reads as the kind that claims less.
    expect(t).toContain("1 update keeps every value your live resources report; the provider still runs its update, so the cloud may record a new modification time.");
    expect(t).toContain("aws_sqs_queue.q app tags.team repeats the provider's default tags");
    expect(t).not.toMatch(/writes? nothing/);
    f.run.units[1] = { ...f.run.units[1], acceptedChanges: [{ address: "aws_ssm_parameter.p", attributes: ["value"], kind: "quiet", quietKind: "state", why: "only how state marks a value's sensitivity changes" }] };
    expect(text(pageOf(coldStartPage(f, WHEN), "accepted"))).toContain("1 update changes how state marks a value's sensitivity; the apply records it in state and calls no provider.");
  });

  it("shows each value behold found and where, never a sensitive one's value", () => {
    const f = { ...local(), values: [{ name: "env", value: "prod", source: "the live aws_vpc.main" }, { name: "vpc_cidr", value: "10.40.0.0/16", source: "prod.tfvars" }, { name: "partner_api_token", source: "typed by you", sensitive: true, value: "s3cr3t" }] };
    const html = coldStartPage(f, WHEN);
    const t = text(pageOf(html, "values"));
    expect(t).toContain("Values behold found");
    expect(t).toContain("env prod the live aws_vpc.main");
    expect(t).toContain("vpc_cidr 10.40.0.0/16 prod.tfvars");
    expect(t).toContain("partner_api_token sensitive, not shown typed by you");
    expect(html).not.toContain("s3cr3t");
    expect(coldStartPage(local(), WHEN)).not.toContain("Values behold found");
  });

  it("counts changes a person accepted and an apply's own count, so nothing reads as unchanged", () => {
    const f = local();
    f.run.units[1] = { ...f.run.units[1], acceptedChanges: [{ address: "aws_sns_topic_subscription.s", attributes: ["confirmation_timeout_in_minutes"], kind: "unread" }], applied: { import: 2, add: 0, change: 2, destroy: 0 } };
    const html = coldStartPage(f, WHEN);
    expect(accountLine(html)).toBe("This recovery updated 1 more resource in place. 1 setting of aws_sns_topic_subscription.s was recorded in state only. Scans before and after show nothing else created, changed or deleted in us-east-1.");
    const acct = text(pageOf(html, "account"));
    expect(acct).toContain("Changed by this recovery's applies: 2 resources");
    expect(acct).toContain("1 resource app Updated in place by terraform apply. The settings were not recorded.");
  });

  it("lists a secret value overwritten first on page 2 and on the changes page, and never as nothing changed", () => {
    const f = local();
    f.run.units[1] = { ...f.run.units[1], acceptedChanges: [{ address: "aws_sqs_queue.q", attributes: ["delay_seconds"], kind: "real" }, { address: "aws_ssm_parameter.webhook_signing_secret", attributes: ["value"], kind: "overwrite" }] };
    const html = coldStartPage(f, WHEN);
    expect(accountLine(html)).toMatch(/^This recovery overwrote 1 live secret value\. 1 setting of aws_sqs_queue\.q was written to the account\./);
    const rely = text(pageOf(html, "rely"));
    expect(/data-follow="(\w+)"/.exec(pageOf(html, "rely"))[1]).toBe("overwritten");
    expect(rely).toMatch(/Secret value overwritten: aws_ssm_parameter\.webhook_signing_secret\. The live one is lost\. Give whatever read it the new value\. Page \d+\./);
    const accepted = text(pageOf(html, "accepted"));
    expect(accepted.indexOf("Secret value overwritten")).toBeLessThan(accepted.indexOf("Written to the account"));
    expect(accepted).toContain("aws_ssm_parameter.webhook_signing_secret app value");
    const acct = text(pageOf(html, "account"));
    expect(acct).toContain("aws_ssm_parameter.webhook_signing_secret app Secret value overwritten: value. The live one is lost.");
    expect(acct.indexOf("webhook_signing_secret")).toBeLessThan(acct.indexOf("aws_sqs_queue.q"));
  });

  it("puts one finding of many places in one row, and page 1 counts what page 2 shows", () => {
    const f = local();
    f.run.advice = ["app", "net"].map((r) => ({ code: "lock-file-not-committed", where: `${r}/.terraform.lock.hcl`, found: `Git holds no copy of ${r}/.terraform.lock.hcl.`, do: "Commit it." }));
    const html = coldStartPage(f, WHEN);
    const rely = pageOf(html, "rely");
    expect([...rely.matchAll(/data-advice="/g)].length).toBe(1);
    expect(text(rely)).toContain("Git holds no copy of app/.terraform.lock.hcl. The same in 1 more place. app/.terraform.lock.hcl, net/.terraform.lock.hcl");
    const follow = [...rely.matchAll(/data-follow="/g)].length;
    expect(reportView(f).followUps).toBe(`${follow} follow-up${follow === 1 ? "" : "s"} before you rely on this and 1 item under What to do next. See page 2.`);
  });

  it("does not put back a file the recovery made and removed again", () => {
    const f = local();
    f.written = [{ file: "notify/imports.prod.tf", how: "removed", by: "the plan that said no changes" }, { file: "notify/terraform.tf", how: "edited", by: "the backend edit" }];
    f.git = { repo: true, branch: "b", changes: [{ status: " M", file: "notify/terraform.tf" }] };
    const undo = pageOf(coldStartPage(f, WHEN), "undo");
    expect(undo).toContain("git checkout -- notify/terraform.tf");
    expect(undo).not.toContain("imports.prod.tf");
  });
});

describe("the cold-start report deck", () => {
  it("names the file an export writes", () => {
    expect(COLD_START_PAGE_FILE).toBe("cold-start.html");
  });

  it("keeps only the guide's own tags, per resource, and counts everything else as an account change", () => {
    const d = { diff: { nodes: { added: [{ key: "b-new" }], removed: [{ key: "c-gone" }], changed: [{ key: "a", properties: [{ path: "attrs.Size" }] }, { key: "t", properties: [{ path: "attrs.Tags[0]" }] }] } }, tagChanges: [{ key: "t", added: [{ tag: "tofu-estate", after: "x" }], removed: [], changed: [] }] };
    expect(gainedMarkers(d)).toEqual([{ key: "t", tags: [{ tag: "tofu-estate", value: "x" }] }]);
    expect(otherChanges(d)).toEqual([
      { key: "a", how: "changed", what: "changed: attrs.Size" },
      { key: "b-new", how: "added", what: "new in the account" },
      { key: "c-gone", how: "removed", what: "gone from the account" },
    ]);
  });

  it("names where a state lives in a word, and a listed resource in words", () => {
    expect(placeWord("s3://b/k")).toBe("S3");
    expect(placeWord("gs://b/k")).toBe("Cloud Storage");
    expect(placeWord("net/terraform.tfstate")).toBe("local files");
    expect(placeWord("")).toBe("");
    expect(whenText("2026-12-12T10:00:00Z")).toBe("2026-12-12 10:00 UTC");
    expect(resourceWords(`cloud/aws/${ACCT}/us-east-1/AWS::SQS::Queue/jobs-dlq`)).toBe("SQS Queue jobs-dlq");
  });

  it("state ending, fully proven: Recovered, and every cell equals the facts", () => {
    const html = coldStartPage(stateFacts(), WHEN);
    expect(status(html)).toEqual(["ok", "Recovered."]);
    expect(cells(html)).toEqual([
      ["state", "None", "4 of 4", "state files in S3"],
      ["resources", "0 of 9", "9 of 9", "in state"],
      ["plan", "No state", "No changes", ""],
    ]);
    expect(accountLine(html)).toBe("Scans before and after show nothing created, changed or deleted in us-east-1.");
    expect(html).toContain('<p class="line ok" data-closing="account-line">');
    expect(html).not.toContain('data-closing="safety"');
    const p1 = text(pageOf(html, "before-after"));
    expect(p1).toContain("quillfield");
    expect(p1).toContain("2026-12-12");
    expect(p1).toContain(`AWS ${ACCT}`);
  });

  it("state ending, matched but not yet imported: not finished, nothing tracked, and the wait is named", () => {
    const f = stateFacts();
    f.run.units = f.run.units.map((u) => ({ ...u, appliedAt: undefined, plan: plan({ imports: u.declared, noChanges: false, afterImport: false }) }));
    const html = coldStartPage(f, WHEN);
    expect(status(html)).toEqual(["warn", "Not finished. 9 of 9 resources are not in state yet."]);
    expect(cells(html)).toEqual([
      ["state", "None", "0 of 4", "state files"],
      ["resources", "0 of 9", "0 of 9", "in state"],
      ["plan", "No state", "0 of 4", "plans show no changes"],
    ]);
    expect(html).toContain('data-note="resources">9 wait for terraform apply.</span>');
    expect(pageOf(html, "folders")).toMatch(/data-unit="net">.*<td class="n" data-h="Resources">3<\/td>.*data-h="In state after">0 <span class="sub warn">not done<\/span>/);
    expect(pageOf(html, "folders")).toContain("3 to import");
    expect(pageOf(html, "next")).toContain("net: run terraform apply to import 3 resources. Then run terraform plan.");
  });

  it("tags ending, tags seen by the second listing: the tags are the recovery's own change, and the listing alone proves no folder", () => {
    const html = coldStartPage(tagsFacts(), WHEN);
    expect(status(html)).toEqual(["warn", "Not finished: 4 of 4 folders are open: net, app, notify (stage) and notify (prod)."]);
    expect(cells(html)[1]).toEqual(["resources", "0 of 9", "0 of 9", "managed"]);
    expect(accountLine(html)).toBe("This recovery added tags to 9 resources. Scans before and after show nothing else created, changed or deleted in us-east-1.");
    const acct = text(pageOf(html, "account"));
    expect(acct).toContain("Changed by this recovery's applies: 9");
    expect(acct).toContain("9 resources Tags added: tofu-address, tofu-estate");
    expect(acct).toContain("Not made by this recovery: 0");
    expect(acct).toContain("Nothing else changed.");
    expect(html).not.toContain('data-page="where"');
  });

  it("a listed object the first live read found gone, absent from the last listing too, is not made by this recovery nor by anyone during it: the count is 0, as Done says", () => {
    const f = tagsFacts();
    const gone = "gcp/example-project/global/monitoring.googleapis.com%2FAlertPolicy///monitoring.googleapis.com/projects/000000000000/alertPolicies/1";
    f.diff = { ...f.diff, diff: { nodes: { ...f.diff.diff.nodes, removed: [{ key: gone }] } } };
    f.graph.pairing.push({ root: "net", file: "net/pairs.jsonl", report: { paired: [], unclaimed: [{ node: gone, reason: "The provider's read of its import id found no object: the listing still held it, so no block pairs with it." }] } });
    expect(text(pageOf(coldStartPage(f, WHEN), "account"))).toContain("Not made by this recovery: 0");
  });

  it("says the engine's ownership rungs in one line, and nothing when it gave none", () => {
    const f = tagsFacts();
    delete f.run.secondListing;
    f.diff = null;
    expect(reportView(f).rows[1].note).not.toContain("Ownership");
    f.run.units[0].ownership = [
      { address: "aws_vpc.main", rung: "tag", reason: "" },
      { address: "aws_subnet.a", rung: "tag", reason: "" },
      { address: "aws_route.r", rung: "record", reason: "" },
      { address: "aws_iam_role_policy_attachment.x", rung: "none", reason: "the type carries no tags" },
    ];
    const note = reportView(f).rows[1].note;
    expect(note).toContain("2 by tag, 1 by record, 1 with no marker.");
    // The engine's words are their own lines in the row, never part of behold's note.
    expect(note).not.toContain("the type carries no tags");
    expect(reportView(f).rows[1].quotes).toEqual(["The engine's reason for each one with no marker:", "aws_iam_role_policy_attachment.x:", '"the type carries no tags"']);
  });

  it("tags ending without a second listing: nothing is tracked yet, and the account sentence is neutral", () => {
    const f = tagsFacts();
    delete f.run.secondListing;
    f.diff = null;
    const r = reportView(f);
    expect(r.status.word).toBe("Not finished: 4 of 4 folders are open: net, app, notify (stage) and notify (prod).");
    expect(r.rows[1].after.big).toBe("0 of 9");
    expect(r.rows[1].note).toBe("9 wait for their folder's release dry run and a plan with no changes.");
    expect(r.line).toEqual({ text: "The account was not scanned a second time.", tone: "none" });
  });

  it("something left: page 1 warns where not to apply, the account line is neutral, and no page contradicts", () => {
    const f = stateFacts();
    f.files.nodes.push(...nodesOf("app", 0));
    f.graph.pairing.push({ root: "app", file: "app/pairs.jsonl", report: { paired: [{ address: "aws_thing.app_0", nativeId: "fn-0", node: key("fn-0") }, { address: "aws_thing.app_1", nativeId: "fn-stale", node: key("fn-stale") }] } });
    f.run.units[1] = unit("app", 2, { matched: 1, plan: plan({ add: 1, noChanges: false }), left: [{ address: "aws_thing.app_1", why: "No function in the account has this name." }] });
    const html = coldStartPage(f, WHEN);
    expect(status(html)).toEqual(["warn", "Not finished. 2 of 9 resources are not in state yet."]);
    expect(text(pageOf(html, "before-after"))).toContain("Do not run terraform apply in app yet. A plan there would create 1 resource that may already exist.");
    expect(cells(html)[0]).toEqual(["state", "None", "3 of 4", "state files in S3"]);
    expect(cells(html)[1]).toEqual(["resources", "0 of 9", "7 of 9", "in state"]);
    expect(cells(html)[2]).toEqual(["plan", "No state", "3 of 4", "plans show no changes"]);
    expect(html).toContain('data-note="resources">1 is not linked to a live resource yet. 1 wait for a terraform plan that confirms the state.</span>');
    expect(html).toContain('<p class="line none" data-closing="account-line">');
    const p2 = pageOf(html, "folders");
    expect(p2).toMatch(/data-unit="app">.*data-h="In state after">0 <span class="sub warn">not done<\/span>.*1 to add <span class="sub warn">1 left<\/span>/);
    expect(p2).not.toMatch(/data-unit="net">.*not done/);
    // The state file page lists every deployment: page 1's count is a count of its rows.
    expect(text(pageOf(html, "where"))).toContain("app s3://qf-state/app/terraform.tfstate terraform plan shows changes");
    expect([...pageOf(html, "where").matchAll(/terraform plan shows no changes/g)]).toHaveLength(3);
    expect(text(pageOf(html, "where"))).toContain("3 of 4 state files are proven by a terraform plan that shows no changes.");
    // The resource list gives an id only to a resource with a match.
    const res = pageOf(html, "resources");
    expect(res).toMatch(/<td data-h="Address">aws_thing\.app_0<\/td>.*fn-0/);
    expect(res).toMatch(/<td data-h="Address">aws_thing\.app_1<\/td>.*no match/);
    expect(res).not.toContain("fn-stale");
    // Next: the safety line, the step, and the left row; no product.
    const next = text(pageOf(html, "next"));
    expect(next).toContain("Do not run terraform apply in app yet.");
    expect(next).toContain("app: 1 resource is not linked to a live resource. Each is listed below.");
    expect(next).toContain("aws_thing.app_1 app No function in the account has this name.");
  });

  it("counts an update that writes nothing apart from the account's changes", () => {
    const f = stateFacts();
    f.graph.pairing[0].report.paired.push({ address: "aws_thing.net_1", nativeId: "q-1", node: key("q-1") });
    f.run.units[0] = unit("net", 3, { acceptedChanges: [{ address: "aws_thing.net_1", attributes: ["tags"], kind: "quiet", why: "tags.owner repeats the provider's default tags" }, { address: "aws_thing.net_2", attributes: ["filename"], kind: "real" }] });
    f.diff = { diff: { nodes: { added: [], removed: [], changed: [] } }, tagChanges: [] };
    const acct = text(pageOf(coldStartPage(f, WHEN), "account"));
    expect(acct).toContain("Changed by this recovery's applies: 1 resource");
    expect(acct).toContain("1 update kept every value your live resources report; the provider still ran its update, so the cloud may have recorded a new modification time.");
    expect(acct).not.toMatch(/aws_thing\.net_1 net Recorded in state only/);
  });

  it("says each kind of update that changes no value in its own sentence, and nowhere that an update wrote nothing", () => {
    const f = stateFacts();
    f.graph.pairing[0].report.paired.push({ address: "aws_thing.net_1", nativeId: "q-1", node: key("q-1") }, { address: "aws_thing.net_2", nativeId: "q-2", node: key("q-2") });
    f.run.units[0] = unit("net", 3, { acceptedChanges: [{ address: "aws_thing.net_1", attributes: ["tags"], kind: "quiet", quietKind: "novalue", why: "tags.owner repeats the provider's default tags" }, { address: "aws_thing.net_2", attributes: ["password"], kind: "quiet", quietKind: "state", why: "only how state marks a value's sensitivity changes" }] });
    f.diff = { diff: { nodes: { added: [], removed: [], changed: [] } }, tagChanges: [] };
    const html = coldStartPage(f, WHEN);
    const acct = text(pageOf(html, "account"));
    expect(acct).toContain("1 update changed how state marks a value's sensitivity; the apply recorded it in state and called no provider. 1 update kept every value your live resources report; the provider still ran its update, so the cloud may have recorded a new modification time.");
    expect(text(html)).not.toMatch(/(wrote|writes?) nothing|changed nothing/);
  });

  it("on a cluster, the same sentences in the cluster's nouns: its objects and a new resource version, never the cloud's modification time", () => {
    const f = stateFacts();
    f.run.nouns = { scope: "cluster", place: "namespace" };
    f.graph.pairing[0].report.paired.push({ address: "aws_thing.net_1", nativeId: "q-1", node: key("q-1") });
    f.run.units[0] = unit("net", 3, { acceptedChanges: [{ address: "aws_thing.net_1", attributes: ["tags"], kind: "quiet", quietKind: "novalue", why: "tags.owner repeats the provider's default tags" }] });
    f.diff = { diff: { nodes: { added: [], removed: [], changed: [] } }, tagChanges: [] };
    const all = text(coldStartPage(f, WHEN));
    expect(all).toContain("1 update kept every value your live cluster objects report; the provider still ran its update, so the cluster may have recorded a new resource version.");
    expect(all).not.toMatch(/cloud may (have )?record|modification time/);
  });

  it("a folder deployed twice has two resources of one address: page 1, the account page and the changes page count each deployment's, and list both rows", () => {
    const f = stateFacts();
    const q = (address) => ({ address, attributes: ["tags"], kind: "quiet", quietKind: "novalue", why: "tags.owner repeats the provider's default tags" });
    f.run.units[0] = unit("net", 3, { acceptedChanges: [q("aws_thing.net_1")] });
    f.run.units[2] = unit("notify", 2, { deployment: "stage", acceptedChanges: [q("aws_thing.notify_0"), q("aws_thing.notify_1")] });
    f.run.units[3] = unit("notify", 2, { deployment: "prod", acceptedChanges: [q("aws_thing.notify_0"), q("aws_thing.notify_1")] });
    f.diff = { diff: { nodes: { added: [], removed: [], changed: [] } }, tagChanges: [] };
    const html = coldStartPage(f, WHEN);
    expect(text(pageOf(html, "before-after"))).toContain("5 settings of 5 resources kept every value");
    expect(text(pageOf(html, "account"))).toContain("5 updates kept every value");
    const changes = pageOf(html, "accepted");
    expect(text(changes)).toContain("5 updates keep every value");
    expect([...changes.matchAll(/<code>aws_thing\.notify_0<\/code>/g)]).toHaveLength(2);
    expect(changes).toMatch(/notify_0<\/code><\/td><td[^>]*>notify \(stage\)/);
    expect(changes).toMatch(/notify_0<\/code><\/td><td[^>]*>notify \(prod\)/);
  });

  it("one source for change counts: page 1, Account changes and Changes in this recovery agree", () => {
    const f = stateFacts();
    f.graph.pairing[0].report.paired.push({ address: "aws_thing.net_1", nativeId: "q-1", node: key("q-1") });
    f.run.units[0] = unit("net", 3, { acceptedChanges: [{ address: "aws_thing.net_1", attributes: ["redrive_allow_policy"], kind: "unread" }] });
    f.diff = {
      diff: {
        nodes: {
          added: [{ key: `cloud/aws/${ACCT}/us-east-1/AWS::S3::Bucket/scratch` }],
          removed: [],
          changed: [
            { key: key("q-1"), properties: [{ path: "attrs.RedriveAllowPolicy", before: null, after: "{}" }] },
            { key: `cloud/aws/${ACCT}/us-east-1/AWS::SQS::Queue/jobs-dlq`, properties: [{ path: "attrs.VisibilityTimeout", before: 30, after: 300 }, { path: "attrs.KmsMasterKeyId", before: "alias/a", after: "alias/b" }, { path: "attrs.Policy", after: { a: 1 }, before: { a: 2 } }] },
          ],
        },
      },
      tagChanges: [],
    };
    const html = coldStartPage(f, WHEN);
    expect(status(html)).toEqual(["bad", "Recovered. 2 changes in the account were not made by this recovery."]);
    expect(accountLine(html)).toBe("1 setting of aws_thing.net_1 was recorded in state only. It did not make the other 2 changes. Page 4 lists them.");
    const acct = text(pageOf(html, "account"));
    expect(acct).toContain("Changed by this recovery's applies: 1 resource");
    expect(acct).toContain("aws_thing.net_1 net Recorded in state only: redrive_allow_policy. The import could not read it back. Changed");
    expect(acct).toContain("Not made by this recovery: 2");
    expect(acct).toContain("2 changes in the account were not made by this recovery.");
    expect(acct).toContain("S3 Bucket scratch Created");
    // Old to new when the diff has scalars; a secret-looking name or an unsure value says only "changed".
    expect(acct).toContain("SQS Queue jobs-dlq VisibilityTimeout: 30 to 300 KmsMasterKeyId changed Policy changed");
    expect(acct).not.toContain("alias/");
    expect(acct).toContain("Nothing else changed.");
    expect(text(pageOf(html, "accepted"))).toContain("terraform apply set 1 setting on 1 resource from the code.");
  });

  it("an object the listing marks as the platform's own, made and removed between the scans, is said once on pages 1 and 4 and counts as no change this recovery did not make", () => {
    const f = stateFacts();
    const made = `cloud/aws/${ACCT}/us-east-1/AWS::WAFv2::RuleGroup/managed-new`;
    const gone = `cloud/aws/${ACCT}/us-east-1/AWS::WAFv2::RuleGroup/managed-old`;
    const why = "its kind is managed: the platform made it and keeps it";
    f.diff = { diff: { nodes: { added: [{ key: made }], removed: [{ key: gone }], changed: [] } }, tagChanges: [], platformMade: { [made]: why, [gone]: why } };
    const html = coldStartPage(f, WHEN);
    const LINE = "The platform itself made 1 resource and removed 1 between the two listings: managed-new, managed-old.";
    expect(status(html)).toEqual(["ok", "Recovered."]);
    expect(accountLine(html)).toContain(LINE);
    expect(accountLine(html)).toMatch(/show nothing else created, changed or deleted/);
    const acct = text(pageOf(html, "account"));
    expect(acct).toContain("Not made by this recovery: 0");
    expect(acct).toContain(LINE);
    expect(acct).not.toContain("Nothing else changed.");
    expect(text(pageOf(html, "next"))).not.toMatch(/Find out who made/);
    expect(text(html).split(LINE).length - 1).toBe(2);
    // Unmarked, the same two are changes this recovery did not make.
    const g = stateFacts();
    g.diff = { diff: f.diff.diff, tagChanges: [] };
    const other = coldStartPage(g, WHEN);
    expect(status(other)).toEqual(["bad", "Recovered. 2 changes in the account were not made by this recovery."]);
    expect(text(pageOf(other, "next"))).toContain("Find out who made the 2 changes listed under Account changes.");
  });

  it("one denominator: the resource total, the plans and the state files count deployments on every page", () => {
    const f = stateFacts();
    f.files.nodes.push({ address: "random_id.suffix", root: "app", source: "engine", ownership: "" });
    f.run.units[1] = unit("app", 3, { generated: [{ address: "random_id.suffix", course: "new" }] });
    const html = coldStartPage(f, WHEN);
    expect(cells(html)[1][2]).toBe("9 of 9");
    expect(pageOf(html, "folders")).toMatch(/<tfoot><tr><td data-h="">All<\/td><td class="n" data-h="Resources">9<\/td>/);
    expect(pageOf(html, "folders")).toContain("4 of 4 plans show no changes");
    expect(pageOf(html, "folders")).toContain("notify is deployed twice: stage and prod.");
    const res = pageOf(html, "resources");
    expect(text(res)).toContain("9 resources in 4 deployments.");
    expect(text(res)).toContain("Generated values are listed apart and not counted.");
    expect([...res.matchAll(/<td data-h="Address">aws_thing\./g)]).toHaveLength(9);
    expect(res).toMatch(/random_id\.suffix<\/td>.*Generated value, not counted/);
    expect([...res.matchAll(/<td data-h="Address">aws_thing\.notify_0<\/td><td data-h="Folder">notify<\/td><td data-h="Deployment">(\w+)<\/td>/g)].map((m) => m[1])).toEqual(["stage", "prod"]);
    // The first listing holds 12; the code's 9 were found; 3 are not in this code.
    expect(text(pageOf(html, "account"))).toContain("3 resources in the account are not in this code. Left untouched.");
  });

  it("says Done's own per-scope count of resources no code claims, one line per scope", () => {
    const f = stateFacts();
    f.run.notInCode = [{ where: "AWS account 123456789012", count: 68 }, { where: "Kubernetes cluster qfl", count: 1 }];
    const t = text(pageOf(coldStartPage(f, WHEN), "account"));
    expect(t).toContain("68 resources of the kinds this code uses in AWS account 123456789012 have no code in this repository. Left untouched.");
    expect(t).toContain("1 resource of the kinds this code uses in Kubernetes cluster qfl has no code in this repository. Left untouched.");
    expect(t).not.toContain("are not in this code");
  });

  it("says how the listed count adds up when the listing's bases are known: the code's own, the platform's, and those with no code", () => {
    const f = stateFacts();
    f.run.notInCode = [{ where: "Cloudflare account 00000000000000000000000000000000", count: 20, listed: 59, platform: 9 }, { where: "AWS account 123456789012", count: 2, listed: 5, platform: 0 }];
    const t = text(pageOf(coldStartPage(f, WHEN), "account"));
    expect(t).toContain("Of the 59 resources of the kinds this code uses in Cloudflare account 00000000000000000000000000000000, 30 are the code's own, 9 the platform made itself, and 20 have no code in this repository.");
    expect(t).toContain("Of the 5 resources of the kinds this code uses in AWS account 123456789012, 3 are the code's own and 2 have no code in this repository.");
  });

  it("names each scope's own listing counts when an account and a cluster were listed", () => {
    const f = stateFacts();
    f.run.scopeListings = [
      { where: "AWS account 123456789012", first: { at: "2026-12-13T08:53:00Z", resources: 98 }, second: { at: "2026-12-13T09:10:00Z", resources: 98 } },
      { where: "Kubernetes cluster qfl", first: { at: "2026-12-13T08:54:00Z", resources: 277 } },
    ];
    const t = text(pageOf(coldStartPage(f, WHEN), "account"));
    expect(t).toContain("98 resources in AWS account 123456789012 at 08:53 UTC");
    expect(t).toContain("277 resources in Kubernetes cluster qfl at 08:54 UTC");
    expect(t).not.toContain("375");
  });

  it("lists code terraform's generator wrote under the changes, and counts it in this code once its state is back", () => {
    const f = stateFacts();
    f.files.nodes.push({ address: "aws_sqs_queue.jobs", root: "net", source: "engine", ownership: "" });
    f.run.units[0] = unit("net", 4, { matched: 3, codeEdits: [{ kind: "generated_code", file: "net/generated.tf", address: "aws_sqs_queue.jobs", commit: "" }] });
    f.run.generatedCode = [{ root: "net", address: "aws_sqs_queue.jobs", file: "net/generated.tf", inState: true }];
    const html = coldStartPage(f, WHEN);
    expect(text(pageOf(html, "accepted"))).toContain("Code written by terraform's generator net/generated.tf aws_sqs_queue.jobs");
    expect(cells(html)[1][2]).toBe("10 of 10");
    expect(text(pageOf(html, "account"))).toContain("2 resources in the account are not in this code.");
    // Before a plan says no changes after it, the account still counts it as not in this code.
    f.run.generatedCode[0].inState = false;
    expect(text(pageOf(coldStartPage(f, WHEN), "account"))).toContain("3 resources in the account are not in this code.");
  });

  it("the account claim names its evidence, and claims no more than it proves", () => {
    const proven = text(pageOf(coldStartPage(stateFacts(), WHEN), "account"));
    expect(proven).toContain(`AWS ${ACCT}, us-east-1. Scanned at 09:40 UTC, before the first write. Scanned again at 10:15 UTC, after the last write.`);
    const f = stateFacts();
    f.run.units[0] = { ...f.run.units[0], appliedAt: undefined };
    const html = coldStartPage(f, WHEN);
    expect(text(pageOf(html, "account"))).toContain("Scanned at 09:40 and 10:15 UTC.");
    expect(accountLine(html)).toBe("Scans at 09:40 and 10:15 UTC show nothing created, changed or deleted in us-east-1.");
    // A listing after a write does not bracket it.
    const late = stateFacts();
    late.run.units[2] = { ...late.run.units[2], appliedAt: "2026-12-12T10:30:00Z" };
    expect(text(pageOf(coldStartPage(late, WHEN), "account"))).toContain("Scanned at 09:40 and 10:15 UTC.");
    // A region of the code that was not listed narrows the sentence.
    const part = stateFacts();
    part.files.declared.regions = ["us-east-1", "eu-west-1"];
    const ph = coldStartPage(part, WHEN);
    expect(accountLine(ph)).toBe("Scans before and after show nothing created, changed or deleted in us-east-1.");
    expect(text(pageOf(ph, "account"))).toContain("The code also uses eu-west-1. It was not scanned.");
  });

  it("the marks differ by shape: a tick, a clock, a triangle, a dash", () => {
    const ok = coldStartPage(stateFacts(), WHEN);
    expect(ok).toMatch(/data-status="ok"><svg[^>]*><circle[^>]*\/><path d="M7 12\.5/);
    const f = stateFacts();
    f.run.units[1] = unit("app", 2, { plan: plan({ add: 1, noChanges: false }), left: [{ address: "aws_thing.app_1", why: "x" }] });
    const warn = coldStartPage(f, WHEN);
    expect(warn).toMatch(/data-status="warn"><svg[^>]*><circle[^>]*\/><path d="M12 6\.8V12/);
    expect(warn).toMatch(/data-closing="account-line"><svg[^>]*><circle[^>]*\/><path d="M7\.5 12h9"/);
    expect(warn).toMatch(/data-closing="safety"><svg[^>]*><path d="M12 2\.8L22\.2 20\.5H1\.8Z"/);
  });

  it("undo names a provider lock file terraform's init rewrote, with the line that puts the committed one back", () => {
    const f = stateFacts({ written: [{ file: "net/.terraform.lock.hcl", how: "edited", by: "terraform's init rewrote the provider lock file" }], git: { repo: true, changes: [{ status: " M", file: "net/.terraform.lock.hcl" }] } });
    const t = text(pageOf(coldStartPage(f, WHEN), "undo"));
    expect(t).toContain("net: terraform's init rewrote the provider lock file. git checkout -- net/.terraform.lock.hcl puts the committed one back.");
    expect(t).toContain("net git checkout -- net/.terraform.lock.hcl");
  });

  it("undo lists every folder's line and says what it leaves", () => {
    const f = stateFacts({ written: [{ file: "net/backend.tf", how: "edited" }, { file: "net/imports.tf", how: "created" }, { file: "notify/imports.stage.tf", how: "created" }, { file: "notify/imports.prod.tf", how: "created" }, { file: "app/backend.tf", how: "edited" }], git: { repo: true } });
    f.run.units[0] = unit("net", 3, { acceptedChanges: [{ address: "aws_thing.net_1", attributes: ["policy"], kind: "unread" }] });
    const undo = pageOf(coldStartPage(f, WHEN), "undo");
    const t = text(undo);
    expect(t).toContain("net git checkout -- net/backend.tf net/imports.tf");
    expect(t).toContain("app git checkout -- app/backend.tf");
    expect(t).toContain("notify notify/imports.stage.tf notify/imports.prod.tf");
    expect(t).toContain("To put a folder back as it was, run its git line from the repository's top folder. Then delete each new file it lists.");
    expect(t).toContain("The undo leaves the 4 state files where they are: s3://qf-state/net/terraform.tfstate, s3://qf-state/app/terraform.tfstate, s3://qf-state/notify/stage/terraform.tfstate and s3://qf-state/notify/prod/terraform.tfstate.");
    expect(t).not.toContain("Account changes lists them.");
    expect(t).toContain("After the undo, Terraform loses track of these resources again.");
    expect(t.toLowerCase()).not.toContain("guide");
    const tags = tagsFacts();
    tags.written = [{ file: "net/pairs.jsonl", how: "created" }];
    expect(text(pageOf(coldStartPage(tags, WHEN), "undo"))).toContain("The tags on 9 resources.");
  });

  it("settings written say so plainly, with the previous value not recorded", () => {
    const f = stateFacts();
    f.run.units[0] = unit("net", 3, { acceptedChanges: [{ address: "aws_sqs_queue.q", attributes: ["redrive_allow_policy"], kind: "unread" }, { address: "aws_s3_bucket.b", attributes: ["acl"], kind: "real" }] });
    const t = text(pageOf(coldStartPage(f, WHEN), "accepted"));
    expect(t).toContain("Recorded in state only. The import could not read these back, so their old values are unknown.");
    expect(t).toContain("aws_sqs_queue.q net redrive_allow_policy not read not kept");
    expect(t).toContain("Written to the account. The account held a different value. Resource Folder Setting Old value New value aws_s3_bucket.b net acl not kept not kept");
    expect(t).not.toContain("Written again");
  });

  it("a value generated new beside a clean plan is explained where it appears", () => {
    const f = stateFacts();
    f.run.units[1] = unit("app", 2, { generated: [{ address: "random_id.suffix", course: "new" }, { address: "random_password.db", course: "import" }] });
    const t = text(pageOf(coldStartPage(f, WHEN), "generated"));
    expect(t).toContain("Generated values");
    expect(t).toContain("random_id.suffix app The live value did not change. State holds a new value. terraform plan shows no changes, so nothing that uses it changed.");
    expect(t).toContain("random_password.db app The live value did not change. State holds the old value, imported.");
  });

  it("page 1 carries the provenance in a small footer, and names no operator", () => {
    const html = coldStartPage(stateFacts(), WHEN);
    const p1 = pageOf(html, "before-after");
    expect(p1).toContain('<p class="prov" data-closing="footer">Written 2026-12-12 10:20 UTC by <code>behold export --cold-start</code> from listing <code>20261212T101500Z-ab12cd34ef56.json</code>. This report is a snapshot.</p>');
    expect(text(p1).toLowerCase()).not.toContain("operator");
  });

  it("prints with sheet numbers and a footer on every sheet; on a phone every table stacks with its column names", () => {
    const html = coldStartPage(stateFacts({ files: { ...stateFacts().files, name: 'q"</style>' } }), WHEN);
    expect(html).toContain('@bottom-right{content:"Page " counter(page) " of " counter(pages)');
    expect(html).toMatch(/@bottom-left\{content:"q\\22 \\3c \\2f style\\3e \. Terraform state recovery"/);
    expect(html.match(/<\/style>/g)).toHaveLength(1);
    expect(html).toContain(".p1,.p-rely,.p-folders,.p-account{break-before:page}.p1,.p-rely{break-after:page}");
    expect(html).toContain("thead{display:table-header-group}");
    // Every body cell of every table names its column for the stacked phone view.
    const tds = [...html.matchAll(/<td(?=[ >])[^>]*>/g)].map((m) => m[0]);
    expect(tds.length).toBeGreaterThan(20);
    expect(tds.filter((t) => !t.includes("data-h="))).toEqual([]);
  });

  it("the plan's Before shows what applying would have created, only when every unit recorded it", () => {
    const f = stateFacts();
    f.run.units = f.run.units.map((u) => ({ ...u, planBefore: { add: u.declared } }));
    expect(cells(coldStartPage(f, WHEN))[2]).toEqual(["plan", "Would create 9", "No changes", ""]);
    f.run.units[0] = { ...f.run.units[0], planBefore: undefined };
    expect(cells(coldStartPage(f, WHEN))[2]).toEqual(["plan", "No state", "No changes", ""]);
  });

  it("Next holds only this report's next steps, and no outcome carries a product", () => {
    const left = stateFacts();
    left.run.units[1] = unit("app", 2, { plan: plan({ add: 1, noChanges: false }), left: [{ address: "aws_thing.app_1", why: "x" }] });
    const changed = stateFacts({ diff: { diff: { nodes: { added: [{ key: key("new") }], removed: [], changed: [] } }, tagChanges: [] } });
    for (const f of [stateFacts(), tagsFacts(), left, changed, stateFacts({ run: undefined })]) {
      const html = coldStartPage(f, WHEN);
      expect(html.toLowerCase()).not.toContain("terragucci");
      expect(html).not.toContain(TERRAGUCCI_LINK);
      expect(html).not.toContain('data-closing="trailer"');
      // The tool's own name appears in the provenance line, and beside an apply it ran at the person's keypress.
      expect(text(html.replace(/<p class="prov"[\s\S]*?<\/p>/, "")).replace(/run by behold at your keypress/g, "").toLowerCase()).not.toContain("behold");
    }
    expect(text(pageOf(coldStartPage(stateFacts({ written: [{ file: "net/imports.tf", how: "created" }], git: { repo: true } }), WHEN), "next"))).toMatch(/Next Delete these files .* net\/imports\.tf .* Run terraform plan in each folder as usual\./);
    expect(text(pageOf(coldStartPage(changed, WHEN), "next"))).toContain("Find out who made the 1 change listed under Account changes.");
    expect(pageOf(coldStartPage(changed, WHEN), "next")).not.toContain("Run terraform plan in each folder as usual.");
  });

  it("keeps the product band's words for the panel, unchanged", () => {
    expect(NEXT_TOOL.title).toBe("Hand the next change to terragucci");
    expect(NEXT_TOOL.paragraphs).toEqual([
      "behold leaves every change in a terragucci repository to its pipeline. terragucci plans and applies in the CI you already run. It works with GitHub, GitLab and Forgejo.",
      "There is no service and no database to set up. Your state, plans and approvals stay in your git and your bucket.",
    ]);
    expect(NEXT_TOOL.linkText).toBe("Set up terragucci");
    expect(NEXT_TOOL.link).toBe(TERRAGUCCI_LINK);
    expect(nextToolBand()).toContain(`<a class="button" href="${TERRAGUCCI_LINK}">Set up terragucci</a>`);
  });

  it("the later pages appear only with content, and are numbered", () => {
    const plain = coldStartPage(stateFacts({ files: { ...stateFacts().files, nodes: [] } }), WHEN);
    for (const p of ["accepted", "generated", "hand", "undo", "resources"]) expect(plain).not.toContain(`data-page="${p}"`);
    const f = stateFacts({ written: [{ file: "net/backend.tf", how: "edited" }, { file: "net/imports.tf", how: "created" }], git: { repo: true } });
    f.run.units[0] = unit("net", 3, { handMatched: 2, generated: [{ address: "random_password.db", course: "import" }, { address: "random_id.x", course: "new" }], acceptedChanges: [{ address: "aws_sqs_queue.q", attributes: ["policy"], kind: "unread" }] });
    const html = coldStartPage(f, WHEN);
    expect([...html.matchAll(/data-page="([\w-]+)"/g)].map((m) => m[1])).toEqual(["before-after", "rely", "folders", "account", "accepted", "generated", "hand", "where", "undo", "resources", "next"]);
    expect(html).toContain("Page 10 of 11");
    expect(html).toContain("Page 11 of 11");
    expect(text(pageOf(html, "hand"))).toContain("Manual matches A person chose the live resource for 2 resources. The plan after the import confirms each object fits the code. It cannot tell apart objects the code describes identically. Folder Resources net 2");
    expect(pageOf(html, "resources")).toContain('<td data-h="Address">aws_thing.net_0</td><td data-h="Folder">net</td><td data-h="Deployment"></td><td data-h="ID" class="id">vpc-0abc</td>');
  });

  it("escapes what the repository names", () => {
    const evil = `aws_vpc.<x>"'&`;
    const f = stateFacts({ files: { name: `<b>"n"</b>`, roots: [], nodes: [{ address: evil, root: `f<"'>`, ownership: "" }] } });
    f.run.units = [unit(`f<"'>`, 1, { deployment: "<d>", left: [{ address: evil, why: "<why>" }], stateTarget: "s3://<b>/k" })];
    const html = coldStartPage(f, WHEN);
    expect(html).toContain("aws_vpc.&lt;x&gt;&quot;&#39;&amp;");
    expect(html).toContain("f&lt;&quot;&#39;&gt;");
    expect(html).toContain("&lt;b&gt;&quot;n&quot;&lt;/b&gt;: Terraform state recovery");
    expect(html).toContain("&lt;why&gt;");
    for (const raw of [evil, `<b>"n"</b>`, "<why>", "<d>", "s3://<b>/k"]) expect(html).not.toContain(raw);
  });

  it("page 1 uses none of the engine's or the products' words, apart from its provenance line", () => {
    const p1 = (f) => text(pageOf(coldStartPage(f, WHEN), "before-after").replace(/<p class="prov"[\s\S]*?<\/p>/, "")).toLowerCase();
    const left = stateFacts();
    left.run.units[1] = unit("app", 2, { plan: plan({ add: 1, noChanges: false }), left: [{ address: "aws_thing.app_1", why: "x" }] });
    for (const f of [stateFacts(), stateFacts({ run: undefined }), left]) for (const w of ["behold", "terragucci", "tag", "match", "pair", "estate", "root", "marker"]) expect(p1(f)).not.toContain(w);
    for (const w of ["behold", "terragucci", "match", "pair", "estate", "root", "marker"]) expect(p1(tagsFacts())).not.toContain(w);
  });

  it("loads nothing: no script, no link, no outside URL", () => {
    for (const f of [stateFacts(), tagsFacts(), stateFacts({ run: undefined })]) {
      const html = coldStartPage(f, WHEN);
      expect(html).not.toMatch(/<script|<link|<img|<iframe|<a\s|@import|url\(|\ssrc=/i);
      expect(html).not.toMatch(/https?:\/\//);
    }
  });

  it("prints only known fields: a secret-looking value in the facts never appears", () => {
    const SECRET = "AKIAIOSFODNN7EXAMPLE-wJalrXUtnFEMI";
    const f = stateFacts();
    f.run.units[0] = { ...f.run.units[0], password: SECRET, variables: { db_password: SECRET }, plan: { ...plan(), raw: SECRET } };
    f.run.token = SECRET;
    f.files.secret = SECRET;
    f.files.nodes[0] = { ...f.files.nodes[0], value: SECRET };
    f.diff = { diff: { nodes: { added: [], removed: [], changed: [{ key: key("db"), properties: [{ path: "attrs.MasterUserPassword", before: "old", after: SECRET }] }] } }, tagChanges: [] };
    const html = coldStartPage(f, WHEN);
    expect(html).not.toContain(SECRET);
    expect(text(pageOf(html, "account"))).toContain("MasterUserPassword changed");
  });

  it("uses plain punctuation: no em dash, curly quote or arrow", () => {
    for (const f of [stateFacts(), tagsFacts(), stateFacts({ run: undefined })]) expect(text(coldStartPage(f, WHEN))).not.toMatch(/[–—‘’“”←-⇿]/);
  });

  it("reportView gives the panel what page 1 shows", () => {
    const f = stateFacts();
    const r = reportView(f);
    expect(r).toMatchObject({ name: "quillfield", account: `AWS ${ACCT}`, ending: "state", status: { word: "Recovered.", tone: "ok" }, safety: "" });
    expect(r.rows.map((x) => x.after.big)).toEqual(["4 of 4", "9 of 9", "No changes"]);
    expect(reportView(deckView(f))).toEqual(r);
    expect(reportView({ ...f, ending: "stateless" }).ending).toBe("stateless");
  });

  it("a tag of the guide's own in the state ending is a change the recovery did not make", () => {
    const f = stateFacts({ diff: { diff: { nodes: { added: [], removed: [], changed: [{ key: key("k"), properties: [{ path: "attrs.Tags[0]" }] }] } }, tagChanges: [{ key: key("k"), added: [{ tag: "tofu-estate", after: "x" }], removed: [], changed: [] }] } });
    const r = reportView(f);
    expect(r.status).toMatchObject({ word: "Recovered. 1 change in the account was not made by this recovery.", tone: "bad" });
    expect(text(pageOf(coldStartPage(f, WHEN), "account"))).toContain("Thing k Tag tofu-estate added: x");
  });

  it("a folder deployed twice shows one row per deployment, named", () => {
    const html = coldStartPage(stateFacts(), WHEN);
    const p2 = pageOf(html, "folders");
    expect(p2).toContain('data-unit="notify (stage)"><td class="name" data-h="Folder">notify <span class="sub">stage</span>');
    expect(p2).toContain('data-unit="notify (prod)"><td class="name" data-h="Folder">notify <span class="sub">prod</span>');
    expect(pageOf(html, "where")).toContain("<code>s3://qf-state/notify/prod/terraform.tfstate</code>");
  });

  it("without run facts: the state ending proves nothing tracked, and says so", () => {
    const f = stateFacts({ run: undefined });
    const html = coldStartPage(f, WHEN);
    expect(status(html)).toEqual(["warn", "Not proven. No import is on record."]);
    expect(cells(html)).toEqual([
      ["state", "None", "No record", "of a new state"],
      ["resources", "0 of 7", "0 of 7", "in state"],
      ["plan", "No state", "No record", "of a plan"],
    ]);
    expect(html).toContain('data-note="resources">6 are not linked to a live resource yet. 1 of 7 found in the account.</span>');
    expect(text(pageOf(html, "next"))).toContain("aws_thing.app_0 app No match is on record.");
    expect(accountLine(html)).toBe("Two scans show nothing created, changed or deleted in us-east-1.");
    expect(html).toContain('<p class="line none" data-closing="account-line">');
    expect(pageOf(html, "account")).toContain('<span class="n">12</span><span class="k">resources of every kind in the latest scan');
  });
  // The expert's review: what a Terraform-core reader and a corporate audience need.
  /** The state fixture with every optional fact the run record can carry. */
  function fullFacts() {
    const f = stateFacts();
    f.run.units[0] = unit("net", 3, {
      how: { config: 1, tag: 1, hand: 1 },
      handMatched: 1,
      codeEdits: [{ kind: "ignore_changes", file: "net/main.tf", address: "aws_thing.net_0", attributes: ["filename", "publish"], commit: "f09c595" }, { kind: "remote_state", file: "net/data.tf", address: "data.terraform_remote_state.x", commit: "2db4b80" }],
      versions: { terraform: "1.9.8", providers: [{ source: "hashicorp/aws", version: "6.63.0" }], lockFileCommitted: false },
      state: { backend: "s3://qf-state/net/terraform.tfstate", lineage: "0dccc77e-1234-4abc-8def-001122334455", serial: 1, sha256: "598f86c96548aabbccddeeff", resources: 4, versioning: "Enabled", encryption: "aws:kms", locking: "" },
      commands: { init: "terraform init -reconfigure -backend-config=key=net/terraform.tfstate", plan: "terraform plan -detailed-exitcode" },
      generated: [{ address: "random_password.db", course: "import" }, { address: "random_id.suffix", course: "new" }],
    });
    f.run.units[2] = unit("notify", 2, { deployment: "stage", how: { config: 2 }, codeEdits: [{ kind: "ignore_changes", file: "notify/main.tf", address: "aws_sns_topic_subscription.email", attributes: ["endpoint_auto_confirms"], commit: "9df3062" }] });
    f.run.units[3] = unit("notify", 2, { deployment: "prod", how: { config: 2 }, codeEdits: [{ kind: "ignore_changes", file: "notify/main.tf", address: "aws_sns_topic_subscription.email", attributes: ["endpoint_auto_confirms"], commit: "9df3062" }] });
    f.graph.pairing[0] = { root: "net", file: "net/pairs.jsonl", report: { paired: [{ address: "aws_thing.net_0", nativeId: "vpc-0abc", on: "config" }, { address: "aws_thing.net_1", nativeId: "n1", on: "tag" }, { address: "aws_thing.net_2", nativeId: "n2", from: "hand" }] } };
    f.run.coverage = { regions: ["us-east-1", "global"], accounts: [ACCT], typesNotListed: ["aws_lambda_permission", "aws_sqs_queue_policy"] };
    f.run.unmanaged = [{ type: "aws_sqs_queue", id: "qf-old", why: "Named like this code's queues." }];
    f.run.oldService = { cutOff: false, checks: [{ text: "Lock the old workspaces", done: true }, { text: "Remove the VCS webhook", done: false }], remaining: ["app/versions.tf: cloud block"], outputs: ["net.vpc_id"] };
    f.run.generatedReaders = [{ address: "random_id.suffix", readers: [{ address: "aws_thing.net_1", effect: "none" }, { address: "aws_thing.net_2", effect: "replace" }] }];
    return f;
  }

  it("the re-check of a folder whose plan needs a secret says first which variable to set and where its value lives, as Done does", () => {
    const f = fullFacts();
    f.checkFirst = { net: ["Set TF_VAR_partner_api_token to the value in aws_ssm_parameter.partner first:", "  export TF_VAR_partner_api_token=<value>"] };
    const where = pageOf(coldStartPage(f, WHEN), "where");
    expect(where).toContain("Set TF_VAR_partner_api_token to the value in aws_ssm_parameter.partner first:<br><code>export TF_VAR_partner_api_token=&lt;value&gt;</code><br><code>terraform init -reconfigure -backend-config=key=net/terraform.tfstate</code>");
    expect(pageOf(coldStartPage(fullFacts(), WHEN), "where")).not.toContain("TF_VAR_");
  });

  it("E1: the status says what Recovered means, No changes names its ignored settings, and the account sentence names its scope", () => {
    const html = coldStartPage(fullFacts(), WHEN);
    expect(pageOf(html, "before-after")).toContain('data-closing="status-note">Terraform&#39;s state was rebuilt from the live account.</p>');
    expect(cells(html)[2]).toEqual(["plan", "No state", "No changes", "after 3 settings were set to be ignored"]);
    expect(cells(html)[1]).toEqual(["resources", "0 of 9", "9 of 9", "in state"]);
    expect(accountLine(html)).toBe("This recovery replaced 1 resource that reads a new generated value. Scans before and after show nothing else created, changed or deleted in us-east-1 and global services.");
    expect(text(pageOf(html, "account"))).toContain("2 resource types are outside the scan: aws_lambda_permission and aws_sqs_queue_policy.");
    expect(text(pageOf(coldStartPage(stateFacts(), WHEN), "before-after"))).not.toContain("set to be ignored");
  });

  it("E2: page 1 counts the follow-ups in one neutral line, and says nothing when there are none", () => {
    const html = coldStartPage(fullFacts(), WHEN);
    // Ignored settings, the old service, a person's match, types outside the scan, unmanaged objects, the bucket's locking.
    expect(pageOf(html, "before-after")).toContain('<p class="follow" data-closing="follow-ups">7 follow-ups before you rely on this. See page 2.</p>');
    expect(reportView(fullFacts()).followUps).toBe("7 follow-ups before you rely on this. See page 2.");
    expect(coldStartPage(stateFacts(), WHEN)).not.toContain('class="follow"');
  });

  it("E3: page 2 says what the record is, lists each follow-up with its page, and the by-folder and account pages follow", () => {
    const html = coldStartPage(fullFacts(), WHEN);
    expect([...html.matchAll(/data-page="([\w-]+)"/g)].map((m) => m[1]).slice(0, 4)).toEqual(["before-after", "rely", "folders", "account"]);
    const p2 = text(pageOf(html, "rely"));
    expect(p2).toContain("These are new state files built from the live account. They hold none of the old history and no half-finished work from the last run.");
    const items = [...pageOf(html, "rely").matchAll(/data-follow="(\w+)">([^<]+)</g)].map((m) => m[2]);
    expect(items).toEqual([
      "net/main.tf sets aws_thing.net_0 to ignore filename and publish. Changes to them in the code have no effect. Remove them from ignore_changes once the code holds the value the account holds; terraform plan then shows no changes. Page 5.",
      "notify/main.tf sets aws_sns_topic_subscription.email to ignore endpoint_auto_confirms. Changes to it in the code have no effect. Remove it from ignore_changes once the code holds the value the account holds; terraform plan then shows no changes. Page 5.",
      "Switch off the old backend: 2 follow-ups. Page 9.",
      "1 match was confirmed by a person. Page 7.",
      "2 resource types are outside the scan. Page 4.",
      "1 similar object in the account is not managed. Page 4.",
      "The state bucket has no locking. Page 8.",
    ]);
    expect(html).toMatch(/data-page="hand"[\s\S]*Page 7 of/);
    expect(html).toMatch(/data-page="old"[\s\S]*Page 9 of/);
    // With no optional facts, page 2 holds only its first sentence and the sign-off.
    const bare = pageOf(coldStartPage(stateFacts(), WHEN), "rely");
    expect(bare).not.toContain("data-follow");
    expect(text(bare).split(" ").length).toBeLessThan(80);
    // The tags ending carries its standing rule.
    expect(followUps(tagsFacts()).map((x) => x.text)).toContain("Any run of stock terraform apply in these folders removes the tags.");
  });

  it("E4: Changes in this recovery lists each code edit once, with the cost of an ignore", () => {
    const t = text(pageOf(coldStartPage(fullFacts(), WHEN), "accepted"));
    expect(t).toContain("Code changed by this recovery: 3");
    expect(t).toContain("3 settings in 2 blocks are set to be ignored. Terraform no longer updates these from the code.");
    expect(t).toContain("Settings ignored net/main.tf aws_thing.net_0 filename, publish f09c595");
    expect(t).toContain("Reads another folder's state net/data.tf data.terraform_remote_state.x 2db4b80");
    expect(t.match(/aws_sns_topic_subscription\.email/g)).toHaveLength(1);
  });

  it("E5: each match shows how it was made, by folder count and per resource", () => {
    const full = fullFacts();
    full.run.units[1] = unit("app", 2, { how: { config: 2 } });
    const html = coldStartPage(full, WHEN);
    const p3 = text(pageOf(html, "folders"));
    // The rows sum to the total, or the table is left out.
    expect(text(pageOf(coldStartPage(fullFacts(), WHEN), "folders"))).not.toContain("How each resource was matched");
    expect(p3).toContain("How each resource was matched How Resources From the code's own identifiers 7 From tags 1 By a person 1 All 9");
    const res = pageOf(html, "resources");
    expect(res).toMatch(/aws_thing\.net_0<\/td>.*data-h="Matched by">code identifiers</);
    expect(res).toMatch(/aws_thing\.net_1<\/td>.*data-h="Matched by">tags</);
    expect(res).toMatch(/aws_thing\.net_2<\/td>.*data-h="Matched by">a person</);
    expect(text(pageOf(html, "hand"))).toContain("The plan after the import confirms each object fits the code. It cannot tell apart objects the code describes identically.");
  });

  it("E6: each state file carries its record and the lines that re-check it", () => {
    const t = text(pageOf(coldStartPage(fullFacts(), WHEN), "where"));
    expect(t).toContain("These are new state files with a new lineage. Do not push an old state file over them. To re-check a folder, run its lines there. terraform plan -detailed-exitcode exits 0.");
    expect(t).toContain("net serial 1, lineage 0dccc77e, sha256 598f86c96548, 4 resources versioning Enabled, encryption aws:kms, locking none Terraform 1.9.8, hashicorp/aws 6.63.0, lock file not committed terraform init -reconfigure -backend-config=key=net/terraform.tfstate terraform plan -detailed-exitcode");
    expect(t).toContain("These state files hold secret values in clear text. Limit who can read the bucket. net: random_password.db");
    expect(text(pageOf(coldStartPage(stateFacts(), WHEN), "where"))).not.toContain("Each state file");
  });

  it("E7: the old backend page lists each follow-up, what still names it and the outputs others may read", () => {
    const t = text(pageOf(coldStartPage(fullFacts(), WHEN), "old"));
    expect(t).toContain("Follow-ups: switch off the old backend The old backend may still hold a state for these folders. Switch it off there before you change anything with this state.");
    const old = pageOf(coldStartPage(fullFacts(), WHEN), "old");
    expect([...old.matchAll(/data-box="empty"/g)]).toHaveLength(0);
    expect([...old.matchAll(/<li>/g)].length).toBeGreaterThanOrEqual(2);
    expect(t).not.toMatch(/\bDone\b(?! )|Not done|Disconnected/);
    expect(t).toContain("What this recovery changed This recovery pointed the reads of other folders' state in net/data.tf at their new state.");
    expect(t).toContain("app/versions.tf: cloud block");
    expect(t).toContain("Outputs other repositories may read Search other repositories for these names. Readers there still point at the old backend. net.vpc_id");
    const f = fullFacts();
    f.run.oldService = { cutOff: true, at: "2026-12-11T09:30:00Z", checks: [] };
    const html = coldStartPage(f, WHEN);
    // A tick in the guide is not proof: the report still hands the checklist to the reader.
    expect(text(pageOf(html, "old"))).not.toContain("Disconnected");
    expect(pageOf(html, "rely")).not.toContain("disconnected");
    expect(html).toContain('data-follow="old"');
    expect(coldStartPage(stateFacts(), WHEN)).not.toContain('data-page="old"');
  });

  it("E8: a value made new names each reader and the effect, and a replaced reader is the recovery's own change", () => {
    const html = coldStartPage(fullFacts(), WHEN);
    expect(text(pageOf(html, "generated"))).toContain("random_id.suffix net The live value changed. State holds a new value. aws_thing.net_1 (no change), aws_thing.net_2 (replaced)");
    expect(text(pageOf(html, "account"))).toContain("aws_thing.net_2 net Replaced: it reads random_id.suffix, which is new.");
  });

  it("E9: the account page states what was scanned, what a scan compares, and the unmanaged look-alikes", () => {
    const t = text(pageOf(coldStartPage(fullFacts(), WHEN), "account"));
    expect(t).toContain(`Account ${ACCT}, us-east-1 and global services.`);
    expect(t).toContain("Each scan reads the settings and tags of every resource it covers. The two scans are compared resource by resource.");
    expect(t).toContain("Not managed: 1 1 object in the account looks like this code's resources. Not managed, left untouched. Type ID Why aws_sqs_queue qf-old Named like this code's queues.");
    expect(t).not.toContain("not in this code");
  });

  it("E10: the tags ending splits tagged resources from the records bucket", () => {
    const f = tagsFacts();
    f.run.units[0] = { ...f.run.units[0], state: { backend: "s3://qf-records/net/records.json", resources: 2, versioning: "Enabled", encryption: "aws:kms", locking: "use_lockfile" } };
    const html = coldStartPage(f, WHEN);
    expect(cells(html)[0]).toEqual(["state", "None", "New backend", "Tags on 7 resources. Records for 2. No state lock."]);
    expect(text(pageOf(html, "account"))).toContain("2 resources that cannot carry tags are recorded in the records bucket.");
    expect(text(pageOf(html, "rely"))).toContain("Any run of stock terraform apply in these folders removes the tags.");
  });

  it("E11: page 2 carries empty sign-off lines and invents no value", () => {
    const p2 = pageOf(coldStartPage(fullFacts(), WHEN), "rely");
    expect([...p2.matchAll(/<span class="k">([^<]+)<\/span><span class="blank"><\/span>/g)].map((m) => m[1])).toEqual(["Recovered by", "Reviewed by", "Date", "Downtime"]);
  });
  describe("advice on page 2", () => {
    const adv = (n, o = {}) => ({ code: `c-${n}`, found: `Found ${n}`, do: `Do ${n}`, ...o });
    const withAdvice = (advice, base = stateFacts) => {
      const f = base();
      f.run.advice = advice;
      return f;
    };
    const rows = (html) => [...pageOf(html, "rely").matchAll(/<tr data-advice="([^"]*)">/g)].map((m) => m[1]);

    it("shows nothing when the list is absent or empty", () => {
      for (const f of [stateFacts(), withAdvice([])]) {
        const html = coldStartPage(f, WHEN);
        expect(html).not.toContain("What to do next");
        expect(html).not.toContain("data-advice");
      }
    });

    it("lists three items after the follow-ups and before the sign-off, with where in monospace", () => {
      const f = withAdvice([adv(1, { where: "app/terraform.tfvars:4" }), adv(2), adv(3)], fullFacts);
      const p2 = pageOf(coldStartPage(f, WHEN), "rely");
      expect(rows(coldStartPage(f, WHEN))).toEqual(["c-1", "c-2", "c-3"]);
      expect(p2.indexOf('data-closing="follow-ups"')).toBeLessThan(p2.indexOf("What to do next"));
      expect(p2.indexOf("What to do next")).toBeLessThan(p2.indexOf('data-closing="sign-off"'));
      expect(p2).toContain('<td data-h="Found">Found 1 <span class="sub"><code>app/terraform.tfvars:4</code></span></td><td data-h="Do">Do 1</td>');
      expect(p2).toContain("<th>Found</th><th>Do</th>");
      expect(p2).not.toContain("more on page");
    });

    it("lets an item replace the follow-up line of the same code and counts distinct lines", () => {
      const base = followUps(fullFacts()).map((x) => x.key);
      expect(base).toEqual(["ignored", "ignored", "old", "hand", "types", "unmanaged", "bucket"]);
      const f = withAdvice([{ code: FOLLOW_UP_CODES.hand, found: "A person matched 2 resources", do: "Check them." }, { code: FOLLOW_UP_CODES.locking, found: "No locking", do: "Turn it on." }, adv(1)], fullFacts);
      expect(followUps(f).map((x) => x.key)).toEqual(["ignored", "ignored", "old", "types", "unmanaged"]);
      const html = coldStartPage(f, WHEN);
      expect(pageOf(html, "rely")).not.toContain('data-follow="hand"');
      expect(pageOf(html, "rely")).not.toContain('data-follow="bucket"');
      expect(rows(html)).toEqual([FOLLOW_UP_CODES.hand, FOLLOW_UP_CODES.locking, "c-1"]);
      // 5 follow-ups left, then 3 rows under What to do next: the words page 2 uses.
      expect(pageOf(html, "before-after")).toContain("5 follow-ups before you rely on this and 3 items under What to do next. See page 2.");
      expect(reportView(f).followUps).toBe("5 follow-ups before you rely on this and 3 items under What to do next. See page 2.");
    });

    it("keeps the bucket line for the gaps no advice covers", () => {
      const f = withAdvice([{ code: FOLLOW_UP_CODES.versioning, found: "x", do: "y" }], fullFacts);
      f.run.units[0].state = { ...f.run.units[0].state, versioning: "", locking: "" };
      expect(followUps(f).find((x) => x.key === "bucket").text).toMatch(/^The state bucket has no locking\./);
    });

    it("ignores a repeated code and items missing text", () => {
      const f = withAdvice([adv(1), adv(1, { found: "again" }), { code: "x", found: "", do: "y" }, null, adv(2)]);
      expect(rows(coldStartPage(f, WHEN))).toEqual(["c-1", "c-2"]);
    });

    it("spills past ten items to a last page and says where", () => {
      const f = withAdvice(Array.from({ length: 13 }, (_, i) => adv(i + 1)));
      const html = coldStartPage(f, WHEN);
      const sections = [...html.matchAll(/data-page="([\w-]+)"/g)].map((m) => m[1]);
      expect(sections.at(-1)).toBe("advice");
      const n = sections.length;
      expect(rows(html)).toHaveLength(10);
      expect(text(pageOf(html, "rely"))).toContain(`3 more on page ${n}.`);
      const all = pageOf(html, "advice");
      expect(all).toContain("<h2>What to do next (all)</h2>");
      expect([...all.matchAll(/data-advice="/g)]).toHaveLength(13);
      expect(all).toContain(`Page ${n} of ${n}`);
      expect(coldStartPage(withAdvice(Array.from({ length: 10 }, (_, i) => adv(i + 1))), WHEN)).not.toContain('data-page="advice"');
    });

    it("escapes angle brackets and quotes in found, do and where", () => {
      const f = withAdvice([{ code: 'a"<b>', found: `<script>x</script> "q"`, do: `Run <b>it</b> & 'go'`, where: `a/<c>"d".tf` }]);
      const html = coldStartPage(f, WHEN);
      const p2 = pageOf(html, "rely");
      expect(p2).not.toContain("<script>");
      expect(p2).not.toContain("<b>it");
      expect(p2).toContain("&lt;script&gt;x&lt;/script&gt; &quot;q&quot;");
      expect(p2).toContain("<code>a/&lt;c&gt;&quot;d&quot;.tf</code>");
      expect(p2).toContain("Run &lt;b&gt;it&lt;/b&gt; &amp; &#39;go&#39;");
      expect(p2).toContain('data-advice="a&quot;&lt;b&gt;"');
    });
  });
});

describe("resources of other providers", () => {
  /** net: 3 declared in the code, 1 in state, 2 set aside (commented out, so not in the code's nodes). */
  const asideFacts = () => {
    const f = stateFacts();
    f.files.nodes = [...nodesOf("net", 1), ...nodesOf("app", 2), ...nodesOf("notify", 2)];
    f.run.units[0] = unit("net", 1, { outside: [{ address: "google_pubsub_topic.a", provider: "google", course: "set-aside" }, { address: "google_pubsub_topic.b", provider: "google", course: "set-aside" }] });
    return f;
  };
  /** app: 2 declared, 1 open of datadog and 1 matched by hand of cloudflare. */
  const openFacts = () => {
    const f = stateFacts();
    f.run.units[1] = unit("app", 2, { handMatched: 0, left: [], outside: [{ address: "aws_thing.app_0", provider: "datadog", course: "open" }, { address: "aws_thing.app_1", provider: "cloudflare", course: "hand" }] });
    return f;
  };

  it("counts set-asides in no total, says Recovered, and lists them apart", () => {
    const f = asideFacts();
    const html = coldStartPage(f, WHEN);
    const r = reportView(f);
    expect(r.status.word).toBe("Recovered.");
    expect(r.safety).toBe("");
    expect(cells(html).find((c) => c[0] === "resources")[2]).toBe("7 of 7");
    expect(pageOf(html, "folders")).toMatch(/data-unit="net">.*?data-h="Resources">1<.*?data-h="In state after">1<.*?2 set aside/);
    expect(pageOf(html, "folders")).toMatch(/<tfoot>.*Resources">7<.*after">7</);
    expect(text(pageOf(html, "next"))).toContain("Set aside: 2");
    expect(text(pageOf(html, "next"))).toContain("google_pubsub_topic.a net provider google is outside this guide");
    expect(text(pageOf(html, "next"))).not.toContain("Other providers");
  });

  it("counts open resources as left with the reason, and keeps hand matches in state", () => {
    const f = openFacts();
    const v = deckView(f);
    const app = v.units[1];
    expect(app.left).toEqual([{ address: "aws_thing.app_0", why: "provider datadog is outside this guide" }]);
    expect(app.tracked).toBe(1);
    expect(app.handMatched).toBe(1);
    const html = coldStartPage(f, WHEN);
    expect(status(html)[1]).toBe("Not finished. 1 of 9 resources is not in state yet.");
    expect(cells(html).find((c) => c[0] === "resources")[2]).toBe("8 of 9");
    expect(text(pageOf(html, "hand"))).toContain("A person chose the live resource for 1 resource.");
    expect(text(pageOf(html, "next"))).toContain("aws_thing.app_0 app provider datadog is outside this guide");
    const open = pageOf(html, "next");
    expect(text(open)).toContain("aws_thing.app_0 app datadog Match it by hand.");
    expect(text(open)).not.toContain("cloudflare");
  });

  it("agrees across pages 1, 2, by-folder and left", () => {
    const f = asideFacts();
    f.run.units[1] = unit("app", 2, { outside: [{ address: "aws_thing.app_0", provider: "datadog", course: "open" }] });
    const html = coldStartPage(f, WHEN);
    const v = deckView(f);
    expect(v.total).toBe(7);
    expect(v.tracked).toBe(6);
    expect(v.leftCount).toBe(1);
    expect(v.asideCount).toBe(2);
    expect(text(pageOf(html, "before-after"))).toContain("6 of 7");
    expect(text(pageOf(html, "before-after"))).toContain("2 follow-ups before you rely on this. See page 2.");
    const p2 = text(pageOf(html, "rely"));
    const n = [...html.matchAll(/data-page="([\w-]+)"/g)].map((m) => m[1]).indexOf("next") + 1;
    expect(p2).toContain(`2 resources are set aside. Their code is commented out. Delete each block once you are sure the resource is gone. Or put it back and match it. Page ${n}.`);
    expect(p2).toContain(`1 resource of other providers is not matched. Page ${n}.`);
    expect(pageOf(html, "folders")).toMatch(/<tfoot>.*Resources">7<.*after">6</);
    expect(text(pageOf(html, "next"))).toContain("Left to do: 1");
    expect(text(pageOf(html, "next"))).toContain("Other providers: 1");
    expect(text(pageOf(html, "next"))).toContain("Set aside: 2");
  });

  it("lets advice of the same code replace the follow-up lines", () => {
    const f = asideFacts();
    f.run.advice = [{ code: FOLLOW_UP_CODES.setAside, found: "x", do: "y" }];
    expect(followUps(f).map((x) => x.key)).not.toContain("set-aside");
    expect(FOLLOW_UP_CODES.setAside).toBe("set-aside");
    expect(FOLLOW_UP_CODES.outsideOpen).toBe("outside-open");
  });

  it("moves the list to its own page past 8 rows", () => {
    const f = stateFacts();
    f.run.units[0] = unit("net", 3, { outside: Array.from({ length: 9 }, (_, i) => ({ address: `google_x.s${i}`, provider: "google", course: "open" })) });
    const html = coldStartPage(f, WHEN);
    const sections = [...html.matchAll(/data-page="([\w-]+)"/g)].map((m) => m[1]);
    expect(sections.indexOf("other")).toBe(sections.indexOf("next") - 1);
    expect(pageOf(html, "other")).toContain("<h2>Other providers</h2>");
    expect(pageOf(html, "next")).not.toContain("Other providers");
    expect(text(pageOf(html, "rely"))).toContain(`9 resources of other providers are not matched. Page ${sections.indexOf("other") + 1}.`);
  });

  it("lists set-aside edits as code changed with the cost line, from either source", () => {
    const f = asideFacts();
    let p = text(pageOf(coldStartPage(f, WHEN), "accepted"));
    expect(p).toContain("Code changed by this recovery: 2");
    expect(p).toContain("Set aside");
    expect(p).toContain("This code is commented out. Terraform does not manage these resources.");
    const g = stateFacts();
    g.run.units[0] = unit("net", 3, { codeEdits: [{ kind: "set_aside", file: "net/main.tf", address: "google_pubsub_topic.a" }], outside: [{ address: "google_pubsub_topic.a", provider: "google", course: "set-aside" }] });
    const html = coldStartPage(g, WHEN);
    p = text(pageOf(html, "accepted"));
    expect(p).toContain("Code changed by this recovery: 1");
    expect(p).toContain("net/main.tf");
    expect(deckView(g).total).toBe(9);
  });

  it("names the audit report file on page 2 only when there are more findings than shown", () => {
    const f = stateFacts();
    f.run.audit = { at: WHEN, findings: 14, mergeWorthy: 6, bySeverity: { high: 2 }, shown: 3, more: 3, report: "/Users/someone/repo/audit.html" };
    const p2 = text(pageOf(coldStartPage(f, WHEN), "rely"));
    expect(p2).toContain("What to do next The full audit has 14 findings. See audit.html.");
    expect(p2).not.toContain("/Users");
    const all = coldStartPage(f, WHEN);
    expect(text(all.replace(pageOf(all, "rely"), "")).includes("audit")).toBe(false);
    f.run.audit.findings = 3;
    expect(text(pageOf(coldStartPage(f, WHEN), "rely"))).not.toContain("audit");
    f.run.audit = { at: WHEN, findings: 9, mergeWorthy: 1, bySeverity: {}, shown: 1, more: 0 };
    expect(text(pageOf(coldStartPage(f, WHEN), "rely"))).not.toContain("audit");
  });

  it("escapes addresses, providers and the report name", () => {
    const f = stateFacts();
    f.run.units[0] = unit("net", 3, { outside: [{ address: "x_<b>.a", provider: '"p"<i>', course: "open" }] });
    f.run.audit = { at: WHEN, findings: 5, mergeWorthy: 1, bySeverity: {}, shown: 1, more: 0, report: "<u>.html" };
    const html = coldStartPage(f, WHEN);
    expect(html).not.toContain("<b>.a");
    expect(html).not.toContain("<i>");
    expect(html).not.toContain("<u>.html");
    expect(html).toContain("x_&lt;b&gt;.a");
    expect(html).toContain("&lt;u&gt;.html");
    expect(text(html)).not.toMatch(/[–—‘’“”←-⇿]/);
  });

  it("leaves a report with only hand matches recovered", () => {
    const f = stateFacts();
    f.run.units[0] = unit("net", 3, { outside: [{ address: "aws_thing.net_0", provider: "cloudflare", course: "hand" }] });
    expect(status(coldStartPage(f, WHEN))[1]).toBe("Recovered.");
    expect(reportView(f).followUps).toBe("1 follow-up before you rely on this. See page 2.");
  });
});

// The audit of the report as a first-time reader: every sentence true and checkable.
describe("the recovery report a team signs: each claim backed", () => {
  const rec = (root, n, how = "config") => Array.from({ length: n }, (_, i) => ({ address: `aws_thing.${root}[${i}]`, how }));
  /**
   * A mixed estate: net in S3 with a regenerated value, app local with a written
   * setting that kept its values and a secret, notify deployed twice with stage
   * not yet clean, and code the export could not read.
   */
  function mixed() {
    const f = stateFacts();
    f.files.nodes = [];
    f.graph.pairing = [{ root: "app", file: "app/pairs.jsonl", report: { paired: [{ address: "aws_thing.app[0]", nativeId: "fn-0", node: key("fn-0") }, { address: "aws_thing.app[1]", nativeId: "fn-1", node: key("fn-1") }] } }];
    f.diff = { diff: { nodes: { added: [], removed: [], changed: [] } }, tagChanges: [] };
    f.run.units = [
      unit("net", 4, { resources: [...rec("net", 3), { address: "random_id.suffix", how: "generated" }], how: { config: 3, generated: 1 }, generated: [{ address: "random_id.suffix", course: "import" }], state: { backend: "s3://qf-state/net/terraform.tfstate", serial: 1, resources: 4, versioning: "Enabled", encryption: "aws:kms", locking: "s3" } }),
      unit("app", 2, {
        resources: [{ address: "aws_thing.app[0]", how: "tag" }, { address: "aws_thing.app[1]", how: "attributes" }],
        stateTarget: "app/terraform.tfstate",
        state: { backend: "local", serial: 3, resources: 2 },
        versions: { terraform: "1.9.8", providers: [], lockFileCommitted: false },
        acceptedChanges: [
          { address: "aws_thing.app[0]", attributes: ["publish", "db_password"], kind: "real", values: { publish: { before: false, after: true }, db_password: { before: "old-pass", after: "new-pass" } } },
          { address: "aws_thing.app[1]", attributes: ["confirmation_timeout_in_minutes"], kind: "unread" },
        ],
      }),
      unit("notify", 2, { deployment: "stage", resources: rec("notify", 2), plan: plan({ noChanges: false, change: 1 }) }),
      unit("notify", 2, { deployment: "prod", resources: rec("notify", 2) }),
    ];
    f.run.oldService = { cutOff: true, at: "2026-12-12T09:00:00Z", checks: [{ text: "Its webhook into this repository is removed.", done: true }, { text: "Its cloud role or credentials are removed.", done: true }], outputs: [] };
    f.run.codeEdits = [];
    f.run.units[1].codeEdits = [{ kind: "backend", file: "app/terraform.tf" }];
    f.written = [
      { file: "app/terraform.tf", how: "edited" },
      { file: "app/imports.tf", how: "edited" },
      { file: "app/pairs.jsonl", how: "created" },
      { file: "notify/stage.tfbackend", how: "created" },
      { file: "notify/stage.tfvars", how: "created" },
      { file: "cold-start-record/app/imports.tf", how: "created" },
    ];
    f.git = { repo: true, branch: "main", changes: [{ status: "M", file: "app/terraform.tf" }, { status: "??", file: "app/imports.tf" }, { status: "??", file: "app/pairs.jsonl" }] };
    return f;
  }

  it("1: page 1, page 2 and the changes pages name the same resources and settings, with values where kept and not secret", () => {
    const html = coldStartPage(mixed(), WHEN);
    expect(accountLine(html)).toBe("2 settings of aws_thing.app[0] were written to the account. 1 setting of aws_thing.app[1] was recorded in state only. Scans before and after show nothing else created, changed or deleted in us-east-1. The second scan shows no difference on those resources either. Page 4 says why.");
    expect(text(pageOf(html, "rely"))).toContain("terraform apply set 3 settings from the code: 2 written to the account and 1 recorded in state only. The old value of 1 setting was not kept.");
    const acct = text(pageOf(html, "account"));
    expect(acct).toContain("Changed by this recovery's applies: 2 resources");
    expect(acct).toContain("aws_thing.app[0] app Written to the account: publish: false to true, db_password. Old value not kept. No difference");
    expect(acct).toContain("aws_thing.app[1] app Recorded in state only: confirmation_timeout_in_minutes. The import could not read it back. No difference");
    expect(acct).toContain("The second scan shows no difference on aws_thing.app[0] and aws_thing.app[1]. The scan reads only what the account reports for each resource.");
    // On a cluster the same sentence says what the cluster reports for each object.
    const onCluster = mixed();
    onCluster.run.nouns = { scope: "cluster", place: "namespace" };
    const cl = text(pageOf(coldStartPage(onCluster, WHEN), "account"));
    expect(cl).toContain("The scan reads only what the cluster reports for each object. The cluster does not report");
    expect(cl).not.toContain("what the cloud reports");
    const acc = text(pageOf(html, "accepted"));
    expect(acc).toContain("aws_thing.app[0] app publish false true");
    expect(acc).toContain("aws_thing.app[0] app db_password not kept not kept");
    expect(html).not.toContain("old-pass");
    expect(html).not.toContain("new-pass");
    expect(html).not.toContain("production");
    // The plan reader marks a sensitive value "(secret)": the report prints that word on both sides.
    const sec = mixed();
    sec.run.units[1].acceptedChanges[0].values.db_password = { before: "(secret)", after: "(secret)" };
    expect(text(pageOf(coldStartPage(sec, WHEN), "accepted"))).toContain("aws_thing.app[0] app db_password (secret) (secret)");
    // The scan saw the resource change: the row says so, and page 1 claims no unchanged scan.
    const seen = mixed();
    seen.diff.diff.nodes.changed = [{ key: key("fn-0"), properties: [{ path: "attrs.Publish", before: false, after: true }] }];
    const h2 = coldStartPage(seen, WHEN);
    expect(text(pageOf(h2, "account"))).toMatch(/aws_thing\.app\[0\] app Written to the account: .* Changed/);
    expect(accountLine(h2)).toContain("The second scan shows no difference on aws_thing.app[1] either.");
  });

  it("2: the old backend is a list of follow-ups for the reader, named by its host, never ticked", () => {
    const f = mixed();
    f.run.oldService = { ...f.run.oldService, host: "app.terraform.io" };
    const html = coldStartPage(f, WHEN);
    const old = pageOf(html, "old");
    expect(text(old)).toContain("Follow-ups: switch off app.terraform.io");
    expect([...old.matchAll(/data-box="empty"/g)]).toHaveLength(0);
    expect(text(old)).not.toContain("Disconnected");
    expect(old).not.toMatch(/<td[^>]*>Done<\/td>/);
    expect(text(old)).toContain("This recovery pointed the backend in app/terraform.tf at the new state.");
    expect(text(pageOf(html, "rely"))).toContain("Switch off app.terraform.io: 2 follow-ups.");
    expect(html).not.toMatch(/old service was disconnected/i);
  });

  it("3: page 1's count of state files is the rows of the locations table, and every count sums to its total", () => {
    const html = coldStartPage(mixed(), WHEN);
    expect(cells(html)[0][2]).toBe("3 of 4");
    const where = pageOf(html, "where");
    expect([...where.matchAll(/terraform plan shows no changes|terraform plan shows changes|Waiting for terraform plan after the import/g)]).toHaveLength(4);
    expect(text(where)).toContain("notify (stage) s3://qf-state/notify/stage/terraform.tfstate terraform plan shows changes");
    expect(text(where)).toContain("3 of 4 state files are proven by a terraform plan that shows no changes.");
    // The regenerated value is in the state and listed apart, never in the resource count.
    expect(cells(html)[1][0]).toBe("resources");
    expect(cells(html)[1][1]).toBe("0 of 9");
    expect(text(where)).toContain("4 resources: 3 live resources and 1 generated value");
    // How each was matched sums to the total.
    const how = text(pageOf(html, "folders"));
    expect(how).toContain("How each resource was matched How Resources From the code's own identifiers 7 From tags 1 From matching settings 1 All 9");
    expect(how).not.toContain("Generated value,");
    // A secret in a local state is the reader's files to guard, not a bucket.
    const sec = mixed();
    sec.run.units[1].generated = [{ address: "random_password.db", course: "import" }];
    expect(text(pageOf(coldStartPage(sec, WHEN), "where"))).toContain("These state files hold secret values in clear text. Limit who can read these files. app: random_password.db");
    // Without addresses, a record's own count still leaves its regenerated values out.
    const counts = stateFacts();
    counts.files.nodes = [];
    counts.run.units[0] = unit("net", 4, { generated: [{ address: "random_id.suffix", course: "import" }] });
    expect(deckView(counts).total).toBe(9);
  });

  it("4: the resource list reads the run record when the code was not read, and is left out when there is nothing to list", () => {
    const html = coldStartPage(mixed(), WHEN);
    const res = pageOf(html, "resources");
    expect(text(res)).toContain("9 resources in 4 deployments.");
    expect(res).toMatch(/aws_thing\.app\[0\]<\/td>.*fn-0.*data-h="Matched by">tags</);
    expect(res).toMatch(/aws_thing\.notify\[1\]<\/td><td[^>]*>notify<\/td><td[^>]*>prod</);
    expect(text(res)).not.toContain("was not read");
    const bare = stateFacts();
    bare.files.nodes = [];
    expect(coldStartPage(bare, WHEN)).not.toContain('data-page="resources"');
  });

  it("5: undo deletes by name and puts back with git only what git tracks", () => {
    const html = coldStartPage(mixed(), WHEN);
    const undo = pageOf(html, "undo");
    expect(html).not.toMatch(/\brm\b/);
    const t = text(undo);
    expect(t).toContain("app git checkout -- app/terraform.tf app/imports.tf app/pairs.jsonl");
    expect(undo).not.toContain("git checkout -- app/terraform.tf app/imports.tf");
    expect(t).toContain("Other files cold-start-record/app/imports.tf");
    expect(t).toContain("Then delete each new file it lists.");
  });

  it("6: Next names the files to commit, to delete, to check and never to commit, and where the state lives", () => {
    const next = text(pageOf(coldStartPage(mixed(), WHEN), "next"));
    // stage is not clean yet: Next lists its step first, and the file lists come once the plans are clean.
    expect(next).toContain("notify (stage): terraform plan shows 1 to change. Review it before you apply.");
    const clean = mixed();
    clean.run.units[2] = { ...clean.run.units[2], plan: plan() };
    clean.run.units[1] = { ...clean.run.units[1], generated: [{ address: "random_password.db", course: "import" }] };
    const t = text(pageOf(coldStartPage(clean, WHEN), "next"));
    expect(t).toMatch(/Commit these files app\/\.terraform\.lock\.hcl app\/terraform\.tf notify\/stage\.tfbackend Read before you commit/);
    expect(t).toContain("Read before you commit A variables file can hold values you keep out of git. notify/stage.tfvars");
    expect(t).toContain("Delete these files They hold the import blocks terraform has applied, and the imports are in state. Each file's first lines ask for it to be deleted after the apply. app/imports.tf");
    expect(t).toContain("The recovery's own record These files record how each resource was matched. terraform does not read them. Commit them to keep that record, or delete them. app/pairs.jsonl cold-start-record/app/imports.tf");
    expect(t).toContain("Never commit these files This is a state file. It holds secret values in clear text. Check that git ignores *.tfstate. app/terraform.tfstate");
    expect(t).toContain("Where the state lives now In these places.");
    expect(t).toContain("app app/terraform.tfstate");
    expect(t).toContain("net s3://qf-state/net/terraform.tfstate");
    expect(t).not.toContain("Commit the files this recovery changed.");
  });

  it("7: a file the ledger says was made and that is gone is named in no list: not to commit, not in Undo", () => {
    const f = mixed();
    f.run.units[2] = { ...f.run.units[2], plan: plan() };
    f.written.push({ file: "app/imports-by-value.tf", how: "created", missing: true });
    const html = coldStartPage(f, WHEN);
    expect(text(pageOf(html, "next"))).not.toContain("imports-by-value");
    expect(text(pageOf(html, "undo"))).not.toContain("imports-by-value");
    // Without the mark, the same file is named.
    f.written.at(-1).missing = false;
    expect(text(pageOf(coldStartPage(f, WHEN), "next"))).toContain("app/imports-by-value.tf");
  });
});

describe("the report when moving to a new backend reads the tool's own reading of each folder", () => {
  // Each folder's release dry run counts its tags and records; its plan after the last apply changes nothing.
  const engineFacts = () => {
    const f = tagsFacts();
    const engine = (n, over = {}) => ({ estate: "q", bucket: "recs", tagged: n, records: n + 1, unread: [], plan: { at: "2026-12-12T10:10:00Z", noChanges: true, add: 0, change: 0, destroy: 0, outputsOnly: false }, published: [], ...over });
    const units = f.run.units.map((u) => ({ ...u, engine: engine(5, u.root === "net" ? { published: ["vpc_id"] } : {}) }));
    units[0].codeEdits = [{ kind: "estate_outputs", file: "app/remote.tf", address: "data.terraform_estate_outputs.net" }, { kind: "estate_file", file: "net/estate.chdf.hcl" }];
    units[0].acceptedChanges = [{ address: "aws_sns_topic_subscription.s", attributes: ["endpoint_auto_confirms"], kind: "real" }];
    return { ...f, run: { ...f.run, units } };
  };

  it("counts the tags the tool reads, not the ones the scan shows, and says why the two differ", () => {
    const v = deckView(engineFacts());
    expect(v.made.tags).toBe(20);
    expect(v.made.tagsListed).toBe(9);
    expect(v.engine.records).toBe(24);
    expect(v.plansClean).toBe(4);
    const html = text(coldStartPage(engineFacts()));
    expect(html).toContain("Tags on 20 resources. 24 records in the records bucket. No state lock.");
    // Done's sentence: the engine's count and the release dry run's reading, then the scan.
    expect(html).toContain("The engine tagged 20 resources. The release dry run reads the tags on 20 of them. The second scan shows them on 9. A scan does not read the tags of every type.");
    expect(html).toContain("The records bucket recs holds 24 records. The records hold what the tags cannot carry.");
  });

  it("counts the engine's tagging write where it is kept, says the release dry run's reading beside it, and says a stamped object it settles no identity for as stamped", () => {
    const f = engineFacts();
    f.run.units[0].engine = { ...f.run.units[0].engine, stamped: 7, unread: [{ address: "aws_eks_access_entry.admin", why: "not settled", stamped: true }, { address: "aws_s3_bucket.u", why: "not settled" }] };
    const v = deckView(f);
    expect(v.made.tags).toBe(22);
    expect(v.made.tagsRead).toBe(20);
    const html = text(coldStartPage(f));
    expect(html).toContain("Tags on 22 resources.");
    expect(html).toContain("The release dry run reads the tags on 20 of them. The second scan shows them on 9.");
    expect(html).toContain(`${f.run.units[0].label || f.run.units[0].root}: the tag write stamped aws_eks_access_entry.admin, and the release line settles no identity for it.`);
    expect(html).not.toContain("could not read aws_eks_access_entry.admin");
    expect(html).toContain("could not read aws_s3_bucket.u");
  });

  it("counts a resource the tag write stamped and an apply wrote to as one resource changed", () => {
    const f = engineFacts();
    const html = text(pageOf(coldStartPage(f, WHEN), "account"));
    const n = Number(/Changed by this recovery's applies: (\d+)/.exec(html)[1]);
    f.run.units[0].engine = { ...f.run.units[0].engine, addresses: ["aws_sns_topic_subscription.s"] };
    expect(deckView(f).made.taggedAt).toContain(`${f.run.units[0].label || f.run.units[0].root}|aws_sns_topic_subscription.s`);
    expect(text(pageOf(coldStartPage(f, WHEN), "account"))).toContain(`Changed by this recovery's applies: ${n - 1} resources`);
  });

  it("puts a type outside the listing whose resources were paired by configuration in no list of work left; one still open stays", () => {
    const f = engineFacts();
    f.graph.sources[0].coverage = { declaredUnlisted: ["aws_policy_link", "aws_open_kind"] };
    f.run.units[0] = { ...f.run.units[0], resources: [{ address: `aws_policy_link.${f.run.units[0].root}[0]`, how: "config" }, { address: `aws_policy_link.${f.run.units[0].root}[1]`, how: "config" }] };
    f.run.units[1] = { ...f.run.units[1], resources: [{ address: "aws_open_kind.x", how: "config" }], left: [{ address: "aws_open_kind.y", why: "not matched" }] };
    const v = deckView(f);
    expect(v.left.map((l) => l.address)).not.toContain("aws_policy_link");
    expect(v.left.map((l) => l.address)).toContain("aws_open_kind");
    const html = text(coldStartPage(f));
    expect(html).not.toMatch(/aws_policy_link Its type is outside the listing/);
  });

  it("shows the engine's note as given beside how a resource was matched when a value in it was read from another paired resource", () => {
    const f = engineFacts();
    const NOTE = 'its cidr_block "10.0.1.0/24" (read from paired aws_vpc.main) match a listed object\'s';
    f.graph.pairing = [{ root: "net", file: "net/pairs.jsonl", report: { paired: [{ address: "aws_thing.net_1", id: "subnet-1", native_id: "subnet-1", on: NOTE }, { address: "aws_thing.net_2", id: "subnet-2", native_id: "subnet-2", on: "tags Name = two" }] } }];
    const html = text(coldStartPage(f));
    expect(html.replace(/&quot;/g, '"')).toContain(`aws_thing.net_1 net subnet-1 ${NOTE}`);
    expect(html).toContain("aws_thing.net_2 net subnet-2 tags ");
  });

  it("lists the outputs published, the reads moved onto them, the estate files and what the applies changed", () => {
    const html = text(coldStartPage(engineFacts()));
    expect(html).toContain("Outputs published: 1");
    expect(html).toMatch(/net vpc_id/);
    expect(html).toContain("Reads another folder's published outputs app/remote.tf data.terraform_estate_outputs.net");
    expect(html).toContain("Estate file: the folder's name and its records bucket net/estate.chdf.hcl");
    expect(html).toContain("The applies set 1 setting on 1 resource from the code.");
    expect(html).toContain("Plan and apply each folder with the tool from now on.");
  });
});

describe("the code audit's report defects", () => {
  const engine = (n, over = {}) => ({ estate: "q", bucket: "recs", tagged: n, records: 0, unread: [], plan: { at: "2026-12-12T10:10:00Z", noChanges: true, add: 0, change: 0, destroy: 0, outputsOnly: false }, published: [], ...over });
  const partly = () => {
    const f = tagsFacts();
    // net and notify are tagged and plan clean; app's release dry run found no tags.
    const units = f.run.units.map((u) => ({ ...u, engine: u.root === "app" ? engine(0) : engine(u.declared) }));
    return { ...f, run: { ...f.run, units } };
  };

  it("D7: moving to a new backend, a unit is proven by its own release dry run and clean plan, and the headline names each open folder", () => {
    const html = coldStartPage(partly(), WHEN);
    expect(status(html)).toEqual(["warn", "Not finished: 1 of 4 folders is open: app."]);
    expect(html).not.toContain("Recovered.");
    expect(deckView(partly()).units.map((u) => [u.label, u.proven])).toEqual([
      ["net", true],
      ["app", false],
      ["notify (stage)", true],
      ["notify (prod)", true],
    ]);
    // A tagged unit whose plan still changes something is open too.
    const dirty = partly();
    dirty.run.units[0].engine.plan = { ...dirty.run.units[0].engine.plan, noChanges: false, change: 1 };
    expect(status(coldStartPage(dirty, WHEN))[1]).toBe("Not finished: 2 of 4 folders are open: net and app.");
    // Every unit proven: Recovered.
    const all = partly();
    all.run.units[1].engine = engine(2);
    expect(status(coldStartPage(all, WHEN))[1]).toBe("Recovered.");
  });

  it("D8: a deployment the guide names and never matched is a row that says so, and counts in the totals", () => {
    const f = stateFacts();
    f.run.units[3] = { root: "notify", deployment: "prod", declared: 0, matched: 0, handMatched: 0, generated: [], acceptedChanges: [], left: [], unmatched: true };
    const html = coldStartPage(f, WHEN);
    expect(pageOf(html, "folders")).toMatch(/data-unit="notify \(prod\)">.*Not matched yet/);
    expect(cells(html)[1]).toEqual(["resources", "0 of 9", "7 of 9", "in state"]);
    expect(status(html)[0]).toBe("warn");
  });

  it("D9: a generated secret kept out of state says what happened and the true follow-up", () => {
    const f = stateFacts();
    f.run.units[1] = unit("app", 2, { generated: [{ address: "random_password.p", course: "out", foundIn: "aws_ssm_parameter.s" }], codeEdits: [{ kind: "ignore_changes", file: "app/main.tf", address: "aws_ssm_parameter.s", attributes: ["value"] }] });
    const html = coldStartPage(f, WHEN);
    const gen = text(pageOf(html, "generated"));
    expect(gen).toContain("random_password.p app The live value did not change. Left out of state. aws_ssm_parameter.s ignores changes to it in the code.");
    expect(gen).not.toContain("Imported");
    expect(text(pageOf(html, "rely"))).toContain("random_password.p is kept out of state. Its value lives only in aws_ssm_parameter.s. Change it there by hand when it needs to change.");
    expect(html).not.toContain("now lives only there and in the new state");
  });
});

describe("a resource set aside on purpose", () => {
  /** small6: 11 in the code, one gone from the cloud and set aside; the apply imported the other 10; the plan is clean. */
  const gone = () => {
    const f = stateFacts();
    f.files.nodes = nodesOf("net", 10);
    f.run.units = [
      unit("net", 11, {
        matched: 10,
        left: [{ address: "aws_sqs_queue.gone", why: "The provider's read found no object." }],
        outside: [{ address: "aws_sqs_queue.gone", provider: "aws", course: "set-aside", file: "net/main.tf" }],
      }),
    ];
    return f;
  };

  it("is counted in neither the total nor what remains, and the status is Recovered", () => {
    const r = reportView(gone());
    expect(r.status.word).toBe("Recovered.");
    expect(r.rows[1].after.big).toBe("10 of 10");
    expect(r.rows[1].note).toBe("1 set aside: aws_sqs_queue.gone (net/main.tf).");
    expect(r.safety).toBe("");
  });

  it("has its own Set aside row with the reason, apart from other providers, and a follow-up", () => {
    const html = coldStartPage(gone(), WHEN);
    const next = text(pageOf(html, "next"));
    expect(next).toContain("Set aside: 1");
    expect(next).toContain("aws_sqs_queue.gone net net/main.tf The provider's read found no object. Delete its block once you are sure it is gone. Or put it back and match it.");
    expect(next).not.toContain("Other providers");
    expect(text(pageOf(html, "rely"))).toContain("aws_sqs_queue.gone is set aside in net/main.tf. Delete its block once you are sure it is gone. Or put it back and match it.");
    expect(text(pageOf(html, "rely"))).not.toContain("of other providers");
  });

  it("keeps Not finished for one matched and not in state, or a plan that is not clean", () => {
    const f = gone();
    f.run.units[0].plan = plan({ noChanges: false, add: 1 });
    expect(reportView(f).status.word).not.toBe("Recovered.");
    const g = gone();
    g.run.units[0].left.push({ address: "aws_thing.net_9", why: "no counterpart" });
    expect(reportView(g).status.word).toBe("Not finished. 1 of 10 resources is not in state yet.");
  });
});

describe("the undo line", () => {
  it("quotes each file it names", () => {
    const f = stateFacts({ written: [{ file: "net/my file.tf", how: "edited", by: "x" }, { file: "net/backend.tf", how: "edited", by: "x" }], git: { repo: true } });
    const v = deckView(f);
    expect(v.undo[0].line).toBe("git checkout -- 'net/my file.tf' net/backend.tf");
    expect(text(pageOf(coldStartPage(f, WHEN), "next"))).toContain("net/my file.tf");
  });
});

describe("the second first-time-reader audit", () => {
  /** app: a function's code uploaded again; messaging: settings recorded in state only; a generated secret imported; an ignore edit. */
  const run5ish = (values) => {
    const f = stateFacts();
    f.run.units[1] = unit("app", 2, {
      acceptedChanges: [{ address: "aws_thing.app_0", attributes: ["filename", "last_modified", "publish", "source_code_hash"], kind: "real", ...(values ? { values } : {}) }],
      generated: [{ address: "random_password.hook", course: "import" }],
      codeEdits: [{ kind: "ignore_changes", file: "app/main.tf", address: "random_password.hook", attributes: ["result", "special"] }],
    });
    f.run.units[0] = unit("net", 3, { acceptedChanges: [{ address: "aws_thing.net_1", attributes: ["endpoint_auto_confirms"], kind: "unread" }] });
    f.diff = { diff: { nodes: { added: [], removed: [], changed: [] } }, tagChanges: [] };
    f.written = [{ file: "cold-start-record/app/imports.tf", how: "created", by: "x" }];
    f.git = { repo: true, changes: [{ status: "??", file: "cold-start-record/app/imports.tf" }] };
    return f;
  };

  it("1, 3, 4: a code upload is called one, by its settings' names; the two kinds of setting have one phrase each", () => {
    const html = coldStartPage(run5ish(), WHEN);
    expect(accountLine(html)).toBe("This recovery uploaded the code of aws_thing.app_0 again from this repository. 1 setting of aws_thing.net_1 was recorded in state only. Scans before and after show nothing else created, changed or deleted in us-east-1.");
    const rely = text(pageOf(html, "rely"));
    expect(rely).toContain("terraform apply uploaded the code of aws_thing.app_0 again from this repository. The code is the same if the repository has not changed since the last deploy: compare the hash.");
    expect(rely).toContain("1 setting from the code was recorded in state only. Check each against what the account should hold.");
    const acct = text(pageOf(html, "account"));
    expect(acct).toContain("aws_thing.app_0 app Its code uploaded again from this repository, written to the account: filename, last_modified, publish, source_code_hash. Old value not kept.");
    expect(acct).toContain("aws_thing.net_1 net Recorded in state only: endpoint_auto_confirms.");
    expect(text(pageOf(html, "accepted"))).toContain("Written to the account: code uploaded again from this repository.");
    expect(html).not.toContain("Recorded in state from the code");
  });

  it("1: values from the terminal show; not kept only when absent", () => {
    const acc = text(pageOf(coldStartPage(run5ish({ source_code_hash: { before: "abc=", after: "def=" }, publish: { before: "false", after: "true" } }), WHEN), "accepted"));
    expect(acc).toContain("aws_thing.app_0 app source_code_hash abc= def=");
    expect(acc).toContain("aws_thing.app_0 app filename not kept not kept");
  });

  it("2: the account page heads its rows as changed by the applies, with what was created and deleted", () => {
    expect(text(pageOf(coldStartPage(run5ish(), WHEN), "account"))).toContain("Changed by this recovery's applies: 2 resources . None created. None deleted.");
  });

  it("5: each generated value says first whether the live value changed", () => {
    expect(text(pageOf(coldStartPage(run5ish(), WHEN), "generated"))).toContain("random_password.hook app The live value did not change. State holds the old value, imported.");
  });

  it("6: each ignore edit is a follow-up naming the file, the settings and when to remove them", () => {
    expect(text(pageOf(coldStartPage(run5ish(), WHEN), "rely"))).toContain("app/main.tf sets random_password.hook to ignore result and special. Changes to them in the code have no effect. Remove them from ignore_changes once the code holds the value the account holds; terraform plan then shows no changes.");
  });

  it("7: a label and its value, and the footer's parts, never run together", () => {
    const html = coldStartPage(run5ish(), WHEN);
    expect(html).not.toMatch(/[^\s>]<span class="sub/);
    expect(html).toContain('</span> <span>Page 1 of');
  });

  it("8: cold-start-record/ is explained where the report first names it", () => {
    const undo = text(pageOf(coldStartPage(run5ish(), WHEN), "undo"));
    expect(undo).toContain("cold-start-record/ holds the import blocks each folder used, as a record of how each resource was matched. Commit it as a record, or delete it.");
  });
});

describe("the second audit: the scan beside an upload", () => {
  it("4: says in the row why the scan shows no difference on uploaded code", () => {
    const f = stateFacts();
    f.graph.pairing.push({ root: "app", report: { paired: [{ address: "aws_thing.app_0", id: "fn", node: key("fn") }], owned: [] } });
    f.run.units[1] = unit("app", 2, { acceptedChanges: [{ address: "aws_thing.app_0", attributes: ["source_code_hash"], kind: "real" }] });
    const acct = text(pageOf(coldStartPage(f, WHEN), "account"));
    expect(acct).toContain("No difference: the scan does not read uploaded code");
    expect(acct).toContain("The scan does not read uploaded code.");
  });
});

describe("who ran each apply", () => {
  it("names an apply the wizard ran at the person's keypress, and one the person ran", () => {
    const f = stateFacts();
    f.run.units[0].appliedBy = "behold";
    f.run.units[1].appliedBy = "you";
    const p = text(pageOf(coldStartPage(f, WHEN), "folders"));
    expect(p).toContain("The applies Folder Run by net run by behold at your keypress app run by you quillfield");
  });
});

describe("the report's nouns follow the estate's provider family", () => {
  const familyFacts = (family, scopeId, nouns, type, place) => {
    const node = (root, i) => ({ address: `${type}.${root}_${i}`, root, source: "engine", ownership: "" });
    const k = (s) => `cloud/${family}/${scopeId}/${place}/${type}/${s}`;
    return {
      files: { name: "estate", roots: [{ dir: "net" }, { dir: "app" }], declared: { unmapped: [], regions: [] }, nodes: [node("net", 0), node("net", 1), node("app", 0)] },
      graph: {
        sources: [{ source: "index", scopeKey: `cloud/${family}/${scopeId}/ab12cd`, indexVersion: "20261212T101500Z-ab12cd34ef56.json", nodes: 5, coverage: { declaredUnlisted: [] } }],
        pairing: [{ root: "net", report: { paired: [{ address: `${type}.net_0`, id: "x-0", native_id: "x-0" }], owned: [] } }],
      },
      diff: { diff: { nodes: { added: [{ key: k("stray") }], removed: [], changed: [{ key: k("hand-edited"), properties: [{ path: "attrs.labels.team" }] }] } }, tagChanges: [] },
      run: {
        ending: "state",
        nouns,
        firstListing: { at: "2026-12-12T09:40:00Z", resources: 5 },
        secondListing: { at: "2026-12-12T10:15:00Z", resources: 6 },
        units: [
          unit("net", 2, { stateTarget: "net/terraform.tfstate", acceptedChanges: [{ address: `${type}.net_0`, attributes: ["labels"], kind: "real", why: "" }], applied: { add: 0, change: 1, destroy: 0 } }),
          unit("app", 1, { stateTarget: "app/terraform.tfstate" }),
        ],
      },
    };
  };
  for (const [name, f, scope] of [
    ["Azure", familyFacts("azure", "0000-sub", { scope: "subscription", place: "location" }, "azurerm_storage_account", "eastus"), "subscription"],
    ["Kubernetes", familyFacts("kubernetes", "kind-x", { scope: "cluster", place: "namespace" }, "kubernetes_config_map_v1", "default"), "cluster"],
    ["Kubernetes and Azure together", familyFacts("kubernetes", "kind-x", { scope: "cloud", place: "location" }, "kubernetes_config_map_v1", "default"), "cloud"],
  ]) {
    it(`${name}: says ${scope}, and never account, region, bucket or AWS`, () => {
      const t = text(coldStartPage(f, WHEN));
      expect(t).toContain(scope);
      expect(t).toContain(`${scope[0].toUpperCase()}${scope.slice(1)} changes`);
      const hits = t.match(/.{0,60}\b(account|Account|region|bucket|AWS)\b.{0,60}/g) || [];
      expect(hits).toEqual([]);
    });
  }
});

describe("every page names where resources live in the estate's own family's nouns, both endings", () => {
  const FAMILIES = {
    aws: { nouns: { scope: "account", place: "region" }, scopeId: "123456789012", type: "aws_s3_bucket", place: "us-east-1" },
    kubernetes: { nouns: { scope: "cluster", place: "namespace" }, scopeId: "kind-x", type: "kubernetes_config_map_v1", place: "default" },
    azure: { nouns: { scope: "subscription", place: "location" }, scopeId: "00000000-0000-0000-0000-000000000000", type: "azurerm_storage_account", place: "eastus" },
    gcp: { nouns: { scope: "project", place: "location" }, scopeId: "example-project", type: "google_storage_bucket", place: "us-central1" },
  };
  // Nouns of place: the scope words of every family, and the cloud (the word of an estate of several families).
  const PLACE = ["cloud", "account", "subscription", "project", "cluster"];
  const facts = (family, ending) => {
    const F = FAMILIES[family];
    const node = (root, i) => ({ address: `${F.type}.${root}_${i}`, root, source: "engine", ownership: "" });
    const k = (x) => `cloud/${family}/${F.scopeId}/${F.place}/${F.type}/${x}`;
    const engine = (n) => ({ estate: `acme-${n}`, bucket: "acme-records", tagged: 2, stamped: 2, records: 1, outputs: 1, addresses: [`${F.type}.${n}_0`, `${F.type}.${n}_1`], unread: [], plan: { at: "2026-12-12T10:10:00Z", noChanges: true, add: 0, change: 0, destroy: 0, outputsOnly: false }, published: [] });
    const stateless = ending === "stateless";
    const u = (root, n, o = {}) => {
      const x = unit(root, n, o);
      if (!stateless) return x;
      const { stateTarget: _s, ...rest } = x;
      return { ...rest, engine: engine(root), resources: Array.from({ length: n }, (_, i) => `${F.type}.${root}_${i}`) };
    };
    return {
      files: { name: "estate", roots: [{ dir: "net" }, { dir: "app" }], declared: { unmapped: [], regions: [] }, nodes: [node("net", 0), node("net", 1), node("app", 0), node("app", 1)] },
      graph: {
        sources: [{ source: "index", scopeKey: `cloud/${family}/${F.scopeId}/ab12cd`, indexVersion: "20261212T101500Z-ab12cd34ef56.json", nodes: 5, coverage: { declaredUnlisted: [] } }],
        pairing: [{ root: "net", report: { paired: [{ address: `${F.type}.net_0`, id: "x-0", native_id: "x-0" }], owned: [] } }],
      },
      diff: { diff: { nodes: { added: [{ key: k("stray") }], removed: [], changed: [{ key: k("hand-edited"), properties: [{ path: "attrs.labels.team" }] }] } }, tagChanges: stateless ? [{ key: k("net_0"), added: [{ tag: "tofu-estate", after: "acme-net" }], removed: [], changed: [] }] : [] },
      run: {
        ending,
        nouns: F.nouns,
        firstListing: { at: "2026-12-12T09:40:00Z", resources: 5 },
        secondListing: { at: "2026-12-12T10:15:00Z", resources: 6 },
        units: [
          u("net", 2, { acceptedChanges: [{ address: `${F.type}.net_0`, attributes: ["labels"], kind: "real", why: "" }], applied: { add: 0, change: 1, destroy: 0 }, handMatched: 1, how: { hand: 1 } }),
          // A generated value, a resource left out, and (moving to a new backend) one the tag write stamped that the release line reads no identity for.
          { ...u("app", 2, { generated: [{ address: "random_password.app", course: stateless ? "record" : "import", foundIn: "secret.app" }], left: [{ address: `${F.type}.app_1`, why: "it is not in the state" }] }), ...(stateless ? { engine: { ...engine("app"), unread: [{ address: `${F.type}.app_0`, why: "no identity", stamped: true }] } } : {}) },
        ],
      },
    };
  };
  for (const family of Object.keys(FAMILIES))
    for (const ending of ["state", "stateless"])
      it(`${family}, ${ending}: says ${FAMILIES[family].nouns.scope}, and no other family's noun of place`, () => {
        const t = text(coldStartPage(facts(family, ending), WHEN));
        const own = FAMILIES[family].nouns.scope;
        expect(t).toContain(own);
        // Product and flag names hold these words too: the records bucket's name, a Google Cloud product. A noun of place stands alone.
        const others = PLACE.filter((w) => w !== own);
        const hits = (t.match(new RegExp(`.{0,50}\\b(${others.join("|")})('s|s)?\\b.{0,50}`, "gi")) || []).filter((h) => !/Google Cloud|cloud\/|--[a-z-]*(project|account)|example-project/i.test(h));
        expect(hits).toEqual([]);
      });
});

describe("moving to a new backend, a folder whose every resource was left out", () => {
  it("counts its resources as left out, never managed, names no import run, and gives each set-aside block its put-back line", () => {
    const f = tagsFacts();
    const eng = (tagged) => ({ estate: "acme", bucket: "acme-records", tagged, stamped: tagged, records: 0, outputs: 0, addresses: [], unread: [], plan: { at: "2026-12-12T10:10:00Z", noChanges: true, add: 0, change: 0, destroy: 0, outputsOnly: false }, published: [] });
    const edge = ["helm_release.web", "tls_private_key.k", "tls_self_signed_cert.c", "kubernetes_secret_v1.tls"];
    const units = [
      { ...unit("net", 3), stateTarget: undefined, resources: ["aws_vpc.a", "aws_vpc.b", "aws_vpc.c"], engine: eng(3) },
      { ...unit("edge", 4), stateTarget: undefined, resources: [], engine: eng(0), codeEdits: edge.map((address) => ({ kind: "set_aside", address, file: "edge/main.tf" })) },
    ].map(({ stateTarget: _s, ...u }) => u);
    const t = text(coldStartPage({ ...f, run: { ...f.run, units } }, WHEN));
    expect(t).not.toMatch(/no import run named/);
    expect(t).not.toMatch(/7 of 7 managed/);
    expect(t).toMatch(/3 of 7 managed, 4 left out/);
    // Each set-aside block with the line that puts it back, the one Done prints.
    for (const a of edge) expect(t).toContain(`To put it back: behold cold-start . --answer put-back.edge.${a}=write`);
    // Done's tag sentence: the engine's count and the release dry run's reading.
    expect(t).toContain("The engine tagged 3 resources. The release dry run reads the tags on 3 of them.");
  });
});

describe("the report's small grammar", () => {
  it("says one local state file as one", () => {
    const f = stateFacts({ written: [{ file: "net/imports.tf", how: "created" }], git: { repo: true }, run: { ...stateFacts().run, units: [unit("net", 3, { stateTarget: "net/terraform.tfstate" })] } });
    const t = text(pageOf(coldStartPage(f, WHEN), "undo"));
    expect(t).not.toMatch(/The 1 state file/);
    expect(t).toContain("The undo leaves the state file where it is: net/terraform.tfstate.");
    expect(t).not.toMatch(/It stays where it is/);
  });
});

describe("the report's word for a secret the plan left to the provider", () => {
  it("gives the row no old and new value, and says the plan's other provider-decided attributes as Done does", () => {
    const f = stateFacts();
    const T = "cloudflare_zero_trust_access_service_token.ci";
    f.run.units[1] = { ...f.run.units[1], acceptedChanges: [{ address: T, attributes: ["client_secret"], kind: "overwrite", unknown: true, decided: ["expires_at", "updated_at"] }], applied: { import: 2, add: 0, change: 1, destroy: 0 } };
    const html = coldStartPage(f, WHEN);
    const t = text(html);
    expect(html).toContain('<td data-h="Value">decided by the provider at apply; the plan did not show it</td>');
    expect(html).not.toMatch(/client_secret<\/code><\/td><td[^>]*>not kept/);
    expect(t).toContain("The plan leaves these for the provider to decide at apply: expires_at, updated_at.");
  });
});

describe("the Undo page and Done list the same new files", () => {
  it("lists a lock file terraform's init made, untracked, with the ledger's own new files", () => {
    const f = stateFacts({ written: [{ file: "net/imports.tf", how: "created" }, { file: "net/main.tf", how: "edited" }], git: { repo: true, changes: [{ status: "??", file: "net/imports.tf" }, { status: "??", file: "net/.terraform.lock.hcl" }, { status: " M", file: "net/main.tf" }] }, run: { ...stateFacts().run, units: [unit("net", 3, { stateTarget: "net/terraform.tfstate" })] } });
    const html = pageOf(coldStartPage(f, WHEN), "undo");
    expect(html).toMatch(/<code>net\/imports\.tf<\/code><br><code>net\/\.terraform\.lock\.hcl<\/code>/);
  });
});

describe("a set-aside resource's to-do says the true thing for its cause", async () => {
  const { asideTodo } = await import("./cold-start-page.js");
  it("is live for a block behold could not settle, and may be gone when the provider found nothing", () => {
    expect(asideTodo("for_each is not statically known")).toBe("It is still live and out of the state only. Put it back and match it, or import it by hand.");
    expect(asideTodo("the provider found nothing with the id x")).toBe("Delete its block once you are sure it is gone. Or put it back and match it.");
    expect(asideTodo("")).toBe("Delete its block once you are sure it is gone. Or put it back and match it.");
  });
});

// The Cloudflare walk: a folder whose plan shows only the provider's every-run update is recovered, with one line for it.
describe("a plan of only every-run updates, a secret updated at apply and one kept live", () => {
  const D1 = "aws_thing.app_1";
  const every = () => {
    const f = stateFacts();
    f.run.units[1] = unit("app", 2, { plan: plan({ noChanges: false, change: 1, everyRun: [D1] }), commands: { init: "terraform -chdir=app init", plan: "terraform -chdir=app plan" } });
    return f;
  };

  it("is recovered on the report, as Done says it, with the update named once", () => {
    const r = reportView(every());
    expect(r.status).toMatchObject({ word: "Recovered.", tone: "ok" });
    expect(r.rows[1].after.big).toBe("9 of 9");
    expect(r.rows[1].note).toContain(`1 resource plans an update on every run that your code does not ask for: ${D1}.`);
    expect(r.rows[1].note).not.toContain("wait for a clean terraform plan");
  });

  it("gives the plan line for it, saying what the plan shows", () => {
    const lines = planYourselfLines(deckView(every()));
    const app = lines.find((x) => x.label === "app");
    expect(app).toMatchObject({ init: "terraform -chdir=app init", plan: "terraform -chdir=app plan", everyRun: [D1] });
    // The address is said once, in the line of the provider's update: the plan line says only what the plan shows.
    expect(planShowsWords(lines)).toBe("terraform plan shows only the provider's every-run update");
    expect(planShowsWords([{ init: "a", plan: "b" }])).toBe("terraform plan says No changes");
  });

  it("gives the plan's own command beside a plan that still shows a change", () => {
    const f = stateFacts();
    f.run.units[1] = unit("app", 2, { plan: plan({ noChanges: false, change: 1 }), commands: { init: "terraform -chdir=app init", plan: "terraform -chdir=app plan" } });
    expect(text(coldStartPage(f, WHEN))).toContain("app: terraform plan shows 1 to change. Review it before you apply. To plan it yourself: terraform -chdir=app init then terraform -chdir=app plan");
  });

  it("names a secret the provider updated at apply from the plan, never as lost", () => {
    const f = stateFacts();
    f.run.units[1] = unit("app", 2, { acceptedChanges: [{ address: D1, attributes: ["client_secret"], kind: "overwrite", unknown: true }] });
    const out = followUps(deckView(f)).map((x) => x.text).join(" ");
    expect(out).toContain(`The provider's update ran on ${D1}; the plan did not show the value of client_secret. Check whatever reads it still works.`);
    expect(out).not.toMatch(/lost|Secret updated/);
    // Where the state read holds no value for it, the line says so.
    f.run.units[1] = unit("app", 2, { acceptedChanges: [{ address: D1, attributes: ["client_secret"], kind: "overwrite", unknown: true }], keptLive: [`${D1}.client_secret`] });
    expect(followUps(deckView(f)).map((x) => x.text).join(" ")).toContain(`The provider's update ran on ${D1}; the plan did not show the value of client_secret, and state does not hold it.`);
  });

  // The Cloudflare walk's facts, trimmed, with placeholder ids: the report is written, every list a folder lacks read as empty.
  it("writes the page from the walk's facts: an every-run update, a secret the provider decided, and arguments kept live", () => {
    const f = stateFacts();
    const TOKEN = "cloudflare_zero_trust_access_service_token.ci";
    const TUNNEL = "cloudflare_zero_trust_tunnel_cloudflared.origin";
    const WORKER = "cloudflare_workers_script.api";
    f.run.units[1] = unit("app", 2, {
      stateTarget: "terraform.tfstate",
      plan: plan({ noChanges: false, change: 1, everyRun: [D1] }),
      acceptedChanges: [
        { address: D1, attributes: ["file_size", "num_tables", "version"], kind: "computed", why: "the provider plans this on every run; your code asks for no change" },
        { address: TOKEN, attributes: ["client_secret"], kind: "overwrite", unknown: true },
      ],
      codeEdits: [
        { kind: "ignore_changes", file: "main.tf", address: TUNNEL, attributes: ["tunnel_secret"], secret: true },
        { kind: "backend", file: "terraform.tf" },
        { kind: "ignore_changes", file: "main.tf", address: WORKER, attributes: ["bindings"], secret: true },
        { kind: "ignore_changes", file: "zone.tf", address: "cloudflare_zero_trust_access_application.portal", attributes: ["policies"] },
        { kind: "variable_file", file: "terraform.tfvars" },
      ],
      keptLive: [`${TUNNEL}.tunnel_secret`, `${WORKER}.bindings`, `${TOKEN}.client_secret`],
      commands: { init: "terraform init -reconfigure", plan: "terraform plan" },
    });
    const page = text(coldStartPage(f, WHEN));
    expect(page).toContain("file_size, num_tables, version");
    expect(page).toContain(`Kept live, not in state: ${TUNNEL}.tunnel_secret, ${WORKER}.bindings, ${TOKEN}.client_secret.`);
    expect(page).toContain(`The provider's update ran on ${TOKEN}; the plan did not show the value of client_secret, and state does not hold it.`);
    // A folder whose facts lack a list: still a page.
    const bare = stateFacts();
    bare.run.units[1] = unit("app", 2, { acceptedChanges: [{ address: D1, kind: "computed" }, { address: TOKEN, kind: "overwrite", unknown: true }], codeEdits: [{ kind: "ignore_changes", file: "main.tf" }], plan: plan({ everyRun: undefined }) });
    expect(() => coldStartPage(bare, WHEN)).not.toThrow();
  });

  // The third Cloudflare recovery's report, trimmed, with placeholder ids: every sentence about the applies says the plan's own facts.
  const walk = () => {
    const f = stateFacts();
    const TOKEN = "cloudflare_zero_trust_access_service_token.ci";
    const APP = "cloudflare_zero_trust_access_application.portal";
    f.run.units = [unit("net", 3, { plan: plan({ noChanges: false, change: 1, everyRun: [D1] }) }), unit("app", 2, { plan: plan({ noChanges: false, change: 1, everyRun: [D1] }), acceptedChanges: [
      { address: D1, attributes: ["file_size", "num_tables", "version"], kind: "computed", why: "the provider plans this on every run; your code asks for no change" },
      { address: APP, attributes: ["policies"], kind: "real" },
      { address: TOKEN, attributes: ["client_secret"], kind: "overwrite", unknown: true },
    ], keptLive: [`${TOKEN}.client_secret`] })];
    f.run.units[0].plan = plan({ noChanges: true });
    return { f, TOKEN, APP };
  };

  // The fourth Cloudflare recovery: every sentence about a folder's final plan comes from one fact (zero changes, only every-run updates, other).
  const fourth = () => {
    const f = stateFacts();
    const TOKEN = "cloudflare_zero_trust_access_service_token.ci";
    const TUNNEL = "cloudflare_zero_trust_tunnel_cloudflared.origin";
    const state = { backend: "local", serial: 3, lineage: "00000000-0000", sha256: "0".repeat(64), resources: 2 };
    f.run.units = [
      unit("net", 3, { stateTarget: "net/terraform.tfstate", state, commands: { first: [], init: "terraform -chdir=net init", plan: "terraform -chdir=net plan" }, codeEdits: [{ kind: "ignore_changes", file: "main.tf", address: "aws_thing.net_0", attributes: ["name"] }] }),
      unit("app", 2, {
        stateTarget: "app/terraform.tfstate",
        state,
        commands: { first: [], init: "terraform -chdir=app init", plan: "terraform -chdir=app plan" },
        plan: plan({ noChanges: false, change: 1, everyRun: [D1] }),
        acceptedChanges: [
          { address: D1, attributes: ["file_size", "num_tables", "version"], kind: "computed", why: "the provider plans this on every run; your code asks for no change" },
          { address: TOKEN, attributes: ["client_secret"], kind: "overwrite", unknown: true },
        ],
        codeEdits: [{ kind: "ignore_changes", file: "main.tf", address: TUNNEL, attributes: ["tunnel_secret"], secret: true }, { kind: "backend", file: "terraform.tf" }],
      }),
    ];
    return { f, TOKEN, TUNNEL };
  };

  it("says each folder's final plan from its one fact: the ignore advice, the heading, Proven by and the exit code", () => {
    const { f, TUNNEL } = fourth();
    const rely = followUps(deckView(f)).map((x) => x.text);
    expect(rely).toContainEqual(expect.stringContaining(`main.tf sets ${TUNNEL} to ignore tunnel_secret. Changes to it in the code have no effect. Remove it from ignore_changes once the code holds the value the account holds; terraform plan then shows only the provider's every-run update.`));
    expect(rely).toContainEqual(expect.stringContaining("main.tf sets aws_thing.net_0 to ignore name. Changes to it in the code have no effect. Remove it from ignore_changes once the code holds the value the account holds; terraform plan then shows no changes."));
    const html = coldStartPage(f, WHEN);
    const all = text(html);
    expect(all).toContain("Code changed by this recovery: 3");
    expect(all).not.toMatch(/Code changed to reach|Clean terraform plan|clean plan/);
    const where = text(pageOf(html, "where"));
    expect(where).toContain("app app/terraform.tfstate terraform plan shows only the provider's every-run update");
    expect(where).toContain("net net/terraform.tfstate terraform plan shows no changes");
    expect(where).toContain("terraform plan -detailed-exitcode exits 0 where the plan shows no changes, and 2, for the every-run update alone, where it shows only the provider's every-run update.");
    // A single folder: exit 2 for its every-run plan, 0 for a plan of zero changes.
    const one = fourth().f;
    one.run.units = [one.run.units[1]];
    expect(text(pageOf(coldStartPage(one, WHEN), "where"))).toContain("terraform plan -detailed-exitcode exits 2, for the every-run update alone.");
    one.run.units[0].plan = plan();
    expect(text(pageOf(coldStartPage(one, WHEN), "where"))).toContain("terraform plan -detailed-exitcode exits 0.");
  });

  it("says the provider's own updates apart from settings set from the code, and says from the code only for those", () => {
    const { f } = fourth();
    const accepted = text(pageOf(coldStartPage(f, WHEN), "accepted"));
    expect(accepted).toContain("The provider's update ran on 2 resources.");
    expect(accepted).not.toContain("from the code. Each was written");
    f.run.units[1].acceptedChanges.push({ address: "aws_thing.app_0", attributes: ["name"], kind: "real", values: { name: { before: "a", after: "b" } } });
    const both = text(pageOf(coldStartPage(f, WHEN), "accepted"));
    expect(both).toContain("terraform apply set 1 setting on 1 resource from the code.");
    expect(both).toContain("The provider's update ran on 2 resources.");
  });

  it("says a resource changed only in what the platform reports as Done does, and nothing else only when there is none", () => {
    const { f } = fourth();
    const k = key("domain-1");
    f.diff = { diff: { nodes: { added: [], removed: [], changed: [{ key: k, properties: [{ path: "attrs.status.ownership" }] }] } }, tagChanges: [] };
    f.graph.pairing[0].report.paired.push({ address: "aws_thing.net_1", node: k });
    const html = coldStartPage(f, WHEN);
    const LINE = "1 resource changed only in what the platform reports, readings and status: aws_thing.net_1 (domain-1).";
    expect(text(pageOf(html, "account"))).toContain(LINE);
    expect(text(html)).not.toContain("Nothing else changed.");
    expect(reportView(f).line.text).toContain(`show nothing else created or deleted in us-east-1. ${LINE}`);
    expect(reportView(f).line.text).not.toContain("created, changed or deleted");
    f.diff = { diff: { nodes: { added: [], removed: [], changed: [] } }, tagChanges: [] };
    expect(text(coldStartPage(f, WHEN))).toContain("Nothing else changed.");
    expect(reportView(f).line.text).toContain("nothing else created, changed or deleted");
  });

  it("never counts a secret whose value the plan did not show as overwritten: page 1 says the provider's update ran, as Done does", () => {
    const { f, TOKEN } = walk();
    const line = reportView(f).line.text;
    expect(line).not.toMatch(/overwrote/);
    expect(line).toContain(`The provider's update ran on ${TOKEN}; the plan did not show the value of client_secret, and state does not hold it.`);
  });

  it("says the every-run update once on page 1, as the provider's update that ran, never as recorded in state only", () => {
    const { f } = walk();
    const r = reportView(f);
    const page1 = `${r.rows.map((x) => x.note || "").join(" ")} ${r.line.text}`;
    expect(page1.split(D1).length - 1).toBe(1);
    expect(page1).toContain(`The provider's update ran on ${D1} (file_size, num_tables, version); terraform plan shows it again on every run, and your code asks for no change.`);
    expect(page1).not.toContain("recorded in state only");
  });

  it("says a plan of only every-run updates as such: no changes only for a plan with zero changes, the summary row and the folder table alike", () => {
    const { f } = walk();
    const r = reportView(f);
    expect(r.rows[2].after).toEqual({ big: "1 of 2", small: "plans show no changes and 1 shows only the provider's every-run update" });
    const html = coldStartPage(f, WHEN);
    expect(text(html)).toContain("1 of 2 plans show no changes and 1 shows only the provider's every-run update");
    expect(text(html)).not.toMatch(/2 of 2 plans show no changes/);
    const one = stateFacts();
    one.run.units = [unit("app", 2, { plan: plan({ noChanges: false, change: 1, everyRun: [D1] }) })];
    expect(reportView(one).rows[2].after).toEqual({ big: "1 of 1", small: "plan shows only the provider's every-run update" });
  });

  it("counts the settings written to the account from one list: page 2 and the Undo page name the same write", () => {
    const { f, APP } = walk();
    f.written = [{ file: "app/main.tf", how: "edited" }];
    f.git = { repo: true, tracked: ["app/main.tf"], changes: [] };
    const html = coldStartPage(f, WHEN);
    const up = followUps(deckView(f)).find((x) => x.key === "updated");
    expect(up && up.text).toMatch(/^1 setting from the code was written to the account\./);
    expect(text(pageOf(html, "undo"))).toContain(`The setting written to the account: ${APP} (policies). Account changes lists it.`);
  });

  it("says a scan of every place as Done says the scope: the family's account, and the zone the matched resources sit in, never *", () => {
    const f = stateFacts();
    const Z = "00000000000000000000000000000000";
    f.run.nouns = { scope: "account", place: "zone", name: "Cloudflare" };
    f.run.account = "";
    f.run.regions = [];
    f.graph = { ...f.graph, sources: [{ source: "index", scopeKey: `cloud/cloudflare/${Z}/ab12cd`, indexVersion: "20261212T101500Z-ab12cd34ef56.json", nodes: 62, coverage: { declaredUnlisted: [] } }], pairing: [{ root: "app", report: { index: { regions: ["*"] }, paired: [
      { address: "cloudflare_dns_record.api", node: `cloudflare/${Z}/example.com/zones%2Fdns_records/1` },
      { address: "cloudflare_queue.jobs", node: `cloudflare/${Z}/account/queues/2` },
    ], owned: [] } }] };
    const html = coldStartPage(f, WHEN);
    const acct = text(pageOf(html, "account"));
    expect(acct).toContain(`Cloudflare account ${Z}, zone example.com.`);
    expect(text(html)).not.toMatch(/, \*\.| \* /);
  });

  it("lists a secret argument kept live once", () => {
    const f = stateFacts();
    const edit = { kind: "ignore_changes", file: "app/main.tf", address: D1, attributes: ["tunnel_secret"], secret: true };
    f.run.units[1] = unit("app", 2, { codeEdits: [edit, edit] });
    expect(reportView(f).rows[1].note).toContain(`Kept live, not in state: ${D1}.tunnel_secret.`);
  });
});
