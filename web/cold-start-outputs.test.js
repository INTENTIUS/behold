import { describe, expect, it } from "vitest";
import { afterTag, outputReads, outputsHold, publishLine, statelessDone, taggedPlan } from "./cold-start-outputs.js";

// The demo's data folder: it reads identity's role_arns through data.terraform_remote_state.identity.
const read = { kind: "terraform_remote_state", address: "data.terraform_remote_state.identity", file: "remote.tf", line: 1, upstream: "identity", outputs: ["role_arns"], values: ["data.terraform_remote_state.identity.outputs.role_arns"], text: "" };
const runs = { engine: { command: "choudoufu" } };
const up = (over = {}) => ({ dir: "identity", key: "identity", deployment: "", done: true, unit: { key: "identity", dir: "identity", deployment: "", data: { engineHome: "/c/units/identity/_/engine-home", ...over } } });
const data = { dir: "data", key: "data", label: "data", reads: [read] };
const at = (s) => `2026-12-12T00:00:0${s}Z`;
const outputsOnly = { noChanges: false, resources: [], outputs: ["app_instance_profile_name", "role_arns"], summary: null, updates: [], sig: "s0" };
// The live walk's messaging plan: two subscriptions gain the provider's defaults in place.
const subs = ['aws_sns_topic_subscription.to_queue["order-events"]', 'aws_sns_topic_subscription.to_queue["shipment-events"]'];
const inPlace = (over = {}) => ({ ...outputsOnly, summary: { noChanges: false, import: 0, add: 0, change: 2, destroy: 0, creates: [], destroys: [], replaces: [] }, updates: subs.map((address) => ({ address, attrs: ["confirmation_timeout_in_minutes", "endpoint_auto_confirms"] })), sig: "s1", ...over });

describe("a read of another folder, moving to a new backend", () => {
  it("waits for the folder it reads, then reads, plans, hands over the publish line and offers the edit", () => {
    const status = (u) => outputReads(data, [u, data], runs)[0];
    expect(status({ ...up(), done: false })).toMatchObject({ status: "wait", text: "Move identity first. Then this read takes identity's outputs from the records bucket." });
    expect(status(up())).toMatchObject({ status: "read" });
    expect(status(up({ outputs: { names: [], at: at(1) } }))).toMatchObject({ status: "plan", text: "identity has not published role_arns yet. behold plans identity to show what the apply that publishes it would change." });
    // A plan older than the read is not this read's plan.
    expect(status(up({ outputs: { names: [], at: at(2) }, outputsPlan: { ...outputsOnly, at: at(1) } })).status).toBe("plan");
    const adds = { ...outputsOnly, summary: { noChanges: false, import: 0, add: 2, change: 0, destroy: 1, creates: ["aws_iam_role.extra"], destroys: [], replaces: ["aws_iam_role.this"] } };
    expect(status(up({ outputs: { names: [], at: at(1) }, outputsPlan: { ...adds, at: at(2) } }))).toMatchObject({ status: "changes", text: "identity's plan would add 1 (aws_iam_role.extra) and replace aws_iam_role.this. Its apply would do that too. Bring it to 0 to add and 0 to destroy first." });
    expect(status(up({ outputs: { names: [], at: at(1) }, outputsPlan: { ...outputsOnly, at: at(2) } }))).toMatchObject({
      status: "publish",
      publish: "cd identity && CHOUDOUFU_DATA_HOME=/c/units/identity/_/engine-home choudoufu apply",
      text: "identity has not published role_arns yet. Its plan changes outputs only. The line below publishes them to the records bucket. You run it yourself.",
      note: "It shows its plan and asks before it writes. Answer yes only when the plan changes outputs and no resource. Then run behold cold-start again: behold reads the outputs back.",
    });
    const edit = { edit: { diff: ["data/remote.tf"] } };
    expect(outputReads(data, [up({ outputs: { names: ["app_instance_profile_name", "role_arns"], at: at(3) } }), data], runs, { "data|data.terraform_remote_state.identity": edit })[0]).toMatchObject({ status: "repoint", edit, text: "identity has published role_arns. Read it from the records bucket with the edit below." });
  });

  it("reads each in-place change of the folder's plan, accepted per address, then says what the apply changes", () => {
    const row = up({ outputs: { names: [], at: at(1) }, outputsPlan: { ...inPlace(), at: at(2) } });
    const waiting = outputReads(data, [row, data], runs)[0];
    expect(waiting).toMatchObject({ status: "accept", text: `identity's plan changes 2 resources in place: ${subs[0]} and ${subs[1]}. Read each change below: accept it, or keep the live value. Then behold hands over the apply.` });
    expect(waiting.plan.view.status).toBe("read-changes");
    expect(Object.keys(waiting.plan.view.ticked)).toEqual(subs);
    const state = { ticks: { identity: { at: "s1", keys: subs } } };
    expect(outputReads(data, [row, data], runs, {}, state)[0]).toMatchObject({
      status: "publish",
      text: "identity has not published role_arns yet. It changes 2 resources in place and publishes outputs. The line below applies that plan. You run it yourself.",
      note: `It shows its plan and asks before it writes. Answer yes only when the plan changes these resources in place and no other: ${subs[0]} and ${subs[1]}. Then run behold cold-start again: behold reads the outputs back.`,
    });
    // A tick kept for another plan is no tick for this one.
    expect(outputReads(data, [row, data], runs, {}, { ticks: { identity: { at: "s0", keys: subs } } })[0].status).toBe("accept");
    // A sensitive attribute changed in place is the first ending's secret stop.
    const secret = up({ outputs: { names: [], at: at(1) }, outputsPlan: { ...inPlace({ updates: [{ address: "aws_db_instance.main", attrs: ["password"], sensitive: ["password"] }], summary: { ...inPlace().summary, change: 1 } }), at: at(2) } });
    const held = outputReads(data, [secret, data], runs, {}, state)[0];
    expect(held.status).toBe("accept");
    expect(held.plan.view.status).toBe("secret");
    expect(held.plan.view.overwrites.map((o) => o.address)).toEqual(["aws_db_instance.main"]);
    expect(outputReads(data, [secret, data], runs, {}, { overwrites: { identity: { at: "s1", keys: ["aws_db_instance.main"] } } })[0].status).toBe("publish");
  });

  it("plans a tagged folder nobody reads, and hands over its apply when its plan changes resources or outputs", () => {
    const solo = (data) => ({ ...up(data), label: "messaging", dir: "messaging", key: "messaging" });
    expect(afterTag(solo(), [solo()], {}, runs)).toMatchObject({ status: "plan", text: "messaging is tagged. behold plans it to see what its apply would change." });
    // Outputs only, read by no other folder: still published, so the next plan is empty.
    expect(afterTag(solo({ outputsPlan: { ...outputsOnly, at: at(1) } }), [solo()], {}, runs)).toMatchObject({ status: "apply", inPlace: [], writes: [], text: "messaging is tagged. Its plan changes outputs only: app_instance_profile_name and role_arns. The line below publishes them to the records bucket. You run it yourself." });
    expect(afterTag(solo({ outputsPlan: { noChanges: true, resources: [], outputs: [], summary: null, updates: [], sig: "s9", at: at(1) } }), [solo()], {}, runs).status).toBe("clean");
    const ticked = { ticks: { messaging: { at: "s1", keys: subs } } };
    expect(afterTag(solo({ outputsPlan: { ...inPlace(), at: at(1) } }), [solo()], ticked, runs)).toMatchObject({
      status: "apply",
      text: `messaging is tagged. Its plan changes 2 resources in place: ${subs[0]} and ${subs[1]}. The line below applies that plan. You run it yourself.`,
      note: `It shows its plan and asks before it writes. Answer yes only when the plan changes these resources in place and no other: ${subs[0]} and ${subs[1]}. Then run behold cold-start again: behold plans the folder again.`,
    });
    // The engine's classification of this very plan: updates it proves keep every value are said, never asked.
    const quietClass = { at: at(1), doc: { plan: { ran: true, quiet_updates: subs.map((address) => ({ address, classes: ["unread_only"], unread_only: ["confirmation_timeout_in_minutes", "endpoint_auto_confirms"] })), writing_updates: [] } } };
    expect(afterTag(solo({ outputsPlan: { ...inPlace(), at: at(1), endedAt: at(1) }, outputsPlanClass: quietClass }), [solo()], {}, runs)).toMatchObject({
      status: "apply",
      writes: [],
      quiet: subs,
      text: `messaging is tagged. Its plan updates 2 resources in place: ${subs[0]} and ${subs[1]}. 2 updates keep every value your live resources report; the provider still runs its update, so the cloud may record a new modification time. The apply records their settings, so the next plan has no change for them. The line below applies that plan. You run it yourself.`,
    });
    // A classification of another plan is no word on this one.
    expect(afterTag(solo({ outputsPlan: { ...inPlace(), at: at(2), endedAt: at(2) }, outputsPlanClass: quietClass }), [solo()], {}, runs).status).toBe("accept");
    // A folder others read is read first, and its apply also publishes what they wait for.
    expect(afterTag(up(), [up(), data], {}, runs).status).toBe("read");
    expect(taggedPlan(up({ outputsPlan: { ...inPlace(), at: at(2) } }), ticked, runs, ["role_arns"], at(1)).status).toBe("accept");
  });

  it("passes the values as variables where the engine cannot serve them: a sensitive output, a folder deployed several times", () => {
    const sensitive = outputReads(data, [up({ outputs: { names: [], at: at(1) }, outputsPlan: { noChanges: true, resources: [], outputs: [], at: at(2) } }), data], runs)[0];
    expect(sensitive.status).toBe("variables");
    expect(sensitive.text).toBe("identity publishes no value for role_arns: a sensitive output stays in its folder. Pass each value it reads as a variable to do this folder before identity: data.terraform_remote_state.identity.outputs.role_arns.");
    expect(outputReads(data, [{ ...up(), deployment: "prod" }, data], runs)[0].status).toBe("variables");
  });

  it("takes a read already on the published outputs through the same publish, and holds nothing once they are there", () => {
    const moved = { ...read, kind: "terraform_estate_outputs", address: "data.terraform_estate_outputs.identity", values: ["data.terraform_estate_outputs.identity.values.role_arns"], estate: "repo-identity" };
    const reader = { ...data, reads: [moved] };
    const status = (u) => outputReads(reader, [u, reader], runs)[0];
    expect(status({ ...up(), done: false }).status).toBe("wait");
    expect(status(up({ outputs: { names: [], at: at(1) }, outputsPlan: { ...outputsOnly, at: at(2) } })).status).toBe("publish");
    const there = status(up({ outputs: { names: ["role_arns"], at: at(3) } }));
    expect(there).toMatchObject({ status: "moved", text: "data.terraform_estate_outputs.identity reads role_arns from the outputs identity has published." });
    expect(outputsHold("data", [there])).toBeNull();
    // The folder it reads publishes what it reads.
    expect(afterTag(up({ outputs: { names: [], at: at(1) }, outputsPlan: { ...outputsOnly, at: at(2) } }), [up(), reader], {}, runs).status).toBe("apply");
  });

  it("holds the dry run in this ending's words", () => {
    expect(outputsHold("data", [{ ...read, status: "wait" }])).toEqual({ kind: "upstream", on: ["identity"], runs: ["dryrun"], line: "data reads the outputs of identity. Move identity first." });
    expect(outputsHold("data", [{ ...read, status: "publish", text: "t" }])).toMatchObject({ kind: "outputs", on: [], runs: ["dryrun"], line: "t" });
    expect(outputsHold("data", [{ ...read, status: "variables" }])).toBeNull();
    expect(publishLine(".", runs, null)).toBe("choudoufu apply");
  });
});

describe("statelessDone: the end of moving to a new backend, from the tool's reads", () => {
  const row = (name, over = {}, data = {}) => ({
    key: name,
    name: `q-${name}`,
    label: name,
    done: true,
    found: { resources: 3, records: 4 },
    afterTag: { status: "clean" },
    unit: { data: { release: { resources: [{ address: "aws_iam_role.r", type: "aws_iam_role" }, { address: 'aws_sqs_queue.q["a"]', type: "aws_sqs_queue" }, { address: "aws_vpc.v", type: "aws_vpc" }], unread: [] }, outputsPlan: { summary: { noChanges: true, creates: [], destroys: [], replaces: [] } }, ...data } },
    ...over,
  });
  const listing = { line: "1 resource gained tags between the first listing and the last", gainedKeys: [{ key: "k", tags: ["tofu-estate=q-net", "tofu-address=aws_sqs_queue.q:a"] }] };

  it("is ready when every folder is read and plans nothing, and counts from the tool", () => {
    const d = statelessDone([row("net"), row("app")], listing);
    expect(d.ready).toBe(true);
    expect(d.line).toBe("The engine tagged 6 resources in 2 folders, with 8 records in the records bucket. The release dry run reads the tags on 6 of them. Each folder's plan adds and destroys nothing.");
    expect(d.listing).toBe("The second listing shows the tags on 1 of them. It shows none on the other 5 (aws_iam_role 2, aws_vpc 2, aws_sqs_queue 1): the listing holds no tags for 3 kinds, so the tool's own reading is the count.");
  });

  it("says the engine's tagging write, the release dry run's reading and the second listing each as its own number, never could-not-read for an object the write stamped", () => {
    const unread = [{ address: "aws_eks_access_entry.admin", reason: "its identity could not be settled, so it was not read." }, { address: "aws_s3_bucket.u", reason: "not settled" }];
    const d = statelessDone([row("net", { tagWrite: { tagged: 5, addresses: ["aws_eks_access_entry.admin", "aws_iam_role.r"] } }, { release: { resources: row("net").unit.data.release.resources, unread } })], listing);
    expect(d.line).toBe("The engine tagged 5 resources in 1 folder, with 4 records in the records bucket. The release dry run reads the tags on 3 of them. Each folder's plan adds and destroys nothing.");
    expect(d.count).toMatchObject({ tagged: 5, read: 3 });
    expect(d.listing).toBe("The second listing shows the tags on 1 of those. It shows none on the other 2 (aws_iam_role 1, aws_vpc 1): the listing holds no tags for 2 kinds, so the tool's own reading is the count.");
    expect(d.notes[0]).toBe("net: 3 recovered.");
    expect(d.notes[1]).toBe("net: the tag write stamped aws_eks_access_entry.admin, and the release dry run settles no identity for it. The tool says: its identity could not be settled, so it was not read. Before any release, take its tofu-* tags off with the account's own tools.");
    expect(d.notes[1]).not.toMatch(/could not read/);
    // One the write did not name keeps the way back's own words.
    expect(d.notes[2]).toBe("net: aws_s3_bucket.u: the way back could not read its tags. The tool says: not settled");
  });

  it("counts deployments as deployments once a folder is deployed more than once, and a folder with nothing to tag by every resource its leave-outs took", () => {
    const d = statelessDone([row("net"), row("app (prod)", { deployment: "prod" }), row("app (stage)", { deployment: "stage" })], listing);
    expect(d.line).toMatch(/^The engine tagged 9 resources in 3 deployments, with 12 records in the records bucket\./);
    const edge = row("edge", { empty: true, dry: { carriers: { configuration: 0 } }, leftOut: ["helm_release.web", "kubernetes_secret_v1.tls", "tls_private_key.k", "tls_self_signed_cert.c"], afterTag: null });
    expect(statelessDone([row("net"), edge], listing).notes).toContain("edge: 0 recovered, 4 left out.");
  });

  it("gives every deployment its own count line: what it recovered, how many of those a record carries, and what was left out of it", () => {
    const tagsAnd = (tags, records) => ({ dry: { carriers: { tags, configuration: 0, records } } });
    const d = statelessDone([row("access", tagsAnd(6, 0)), row("orders", tagsAnd(11, 1)), row("observability", { ...tagsAnd(3, 0), leftOut: ["helm_release.metrics_server"] }), row("vault", tagsAnd(0, 2)), row("edge", { empty: true, dry: { carriers: { tags: 0, configuration: 0, records: 0 } }, leftOut: ["a.b", "c.d", "e.f", "g.h"], afterTag: null })], listing);
    expect(d.notes.slice(0, 5)).toEqual(["access: 6 recovered.", "orders: 12 recovered, 1 of them by record.", "observability: 3 recovered, 1 left out.", "vault: 2 recovered by record.", "edge: 0 recovered, 4 left out."]);
  });

  it("counts the records the engine wrote apart from the outputs it published, edge's outputs too", () => {
    const d = statelessDone([row("platform", { found: { resources: 15, records: 8, outputs: 6, objects: 15 } }), row("edge", { empty: true, found: { resources: 0, records: 0, outputs: 3, objects: 4 }, dry: { carriers: { tags: 0, configuration: 0, records: 0 } }, leftOut: [], afterTag: null })], listing);
    expect(d.line).toMatch(/^The engine tagged 15 resources in 2 folders, with 8 records and 9 published outputs in the records bucket\./);
    expect(d.count).toMatchObject({ records: 8, outputs: 9 });
  });

  it("names each address a plan would create, with what to do", () => {
    const d = statelessDone([row("net", {}, { outputsPlan: { summary: { noChanges: false, creates: ["aws_s3_bucket.x"], destroys: [], replaces: [] } } })]);
    expect(d.ready).toBe(false);
    expect(d.open).toEqual(["net: aws_s3_bucket.x: the plan would create it. No tag or record carries it. Match it, then dry run the folder again."]);
  });

  it("asks for the reads it has not made, and notes what the way back could not read", () => {
    const d = statelessDone([row("net", { found: null }), row("app", {}, { release: { resources: [], unread: [{ address: "aws_s3_bucket.u", reason: "not settled" }] } })]);
    expect(d.open).toEqual(["net: behold reads its tags with the release dry run. Run behold cold-start again."]);
    expect(d.notes).toEqual(["app: 3 recovered.", "app: aws_s3_bucket.u: the way back could not read its tags. The tool says: not settled"]);
  });
  it("names a folder whose tagging write left objects untagged as N of M tagged, K failed, never done", () => {
    const partial = { tagged: 5, total: 6, failed: 1, failedAddresses: ["kubernetes_secret_v1.ci_token"], line: "5 of 6 tagged, 1 failed" };
    const d = statelessDone([row("net"), row("access", { done: false, partial })]);
    expect(d.ready).toBe(false);
    expect(d.open).toEqual(["access: 5 of 6 tagged, 1 failed. Untagged: kubernetes_secret_v1.ci_token."]);
  });
});
