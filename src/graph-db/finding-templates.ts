/**
 * behold's own questions about findings (src/graph-db/finding-rows.ts).
 *
 * chant's catalog asks about resources, and behold keeps no copy of it
 * (./chant-templates.ts). `Finding` and `FLAGS` are tables only behold has, so
 * the questions over them are behold's: `origin` is `behold`, and they are
 * offered only while findings are loaded, a policy check's or lint's or an audit's. A project template that
 * has taken one of these names keeps it.
 *
 * Each starts from the findings rather than from a node (`start`), and takes
 * its input as a parameter. A column named `key` or `<name>.key` holds
 * Resource keys, which is what an answer's drawing and link are made from
 * (./cypher.ts `answerOf`). `REF` runs from a resource to what it refers to,
 * and is followed six deep, as chant's `dependents-all` does.
 *
 * Nothing here imports Node.
 */
import type { LoadedRows } from "./rows.ts";
import type { Template, TemplateCatalog } from "./template-rules.ts";

const ask = (t: Pick<Template, "name" | "title" | "query"> & Partial<Template>): Template => ({ origin: "behold", start: "findings", inputs: [], language: "cypher", reads: "session", ...t });

export const FINDING_TEMPLATES: readonly Template[] = [
  ask({
    name: "findings-denied",
    title: "What is denied, widest reach first",
    query:
      "MATCH (f:Finding {outcome: 'deny'}) OPTIONAL MATCH (f)-[:FLAGS]->(r:Resource) OPTIONAL MATCH (r)<-[:REF*1..6]-(o:Resource) WHERE o.key <> r.key " +
      "RETURN r.key AS key, f.rule AS rule, f.address AS address, f.message AS message, count(DISTINCT o.key) AS dependents, f.unmatchedWhy AS notOnGraph, f.id AS finding ORDER BY dependents DESC, rule, finding",
    note: "A plan policy gives no severity, so denials are ordered by how many resources depend on the one denied, up to six references away.",
  }),
  ask({
    name: "finding-affects",
    title: "What a finding affects",
    inputs: [{ name: "finding", kind: "term", description: "the finding's id, from the finding column of findings-denied or a Finding's id" }],
    query: "MATCH (f:Finding {id: $finding})-[:FLAGS]->(r:Resource) MATCH p = (o:Resource)-[:REF*0..6]->(r) RETURN o.key AS key, o.kind AS kind, o.scopeKey AS scope, min(length(p)) AS hops ORDER BY hops, key",
    note: "The flagged resource is at 0 hops. A finding that is not on the graph affects nothing here.",
  }),
  ask({
    name: "denied-dependents",
    title: "What depends on anything denied",
    query:
      "MATCH (f:Finding {outcome: 'deny'})-[:FLAGS]->(d:Resource)<-[e:REF* SHORTEST 1..6]-(o:Resource) WHERE o.key <> d.key " +
      "RETURN o.key AS key, d.key AS `denied.key`, min(length(e)) AS hops, collect(DISTINCT f.rule) AS rules ORDER BY hops, key, `denied.key`",
  }),
  ask({
    name: "no-findings",
    title: "Resources with no finding on them or on what they depend on",
    query:
      "MATCH (f:Finding) WHERE f.root <> '' WITH DISTINCT f.root AS root MATCH (r:Resource {source: 'chant', kind: 'Terraform::Resource'}) WHERE r.key STARTS WITH root " +
      "AND NOT EXISTS { MATCH (r)<-[:FLAGS]-(:Finding) } AND NOT EXISTS { MATCH (r)-[:REF*1..6]->(:Resource)<-[:FLAGS]-(:Finding) } RETURN r.key AS key, r.name AS name ORDER BY key",
    note: "Only the Terraform roots that findings were placed in are listed. A finding that is not on the graph counts against no resource.",
  }),
  ask({
    name: "findings-by-rule",
    title: "Findings by rule",
    query:
      "MATCH (f:Finding) OPTIONAL MATCH (f)-[:FLAGS]->(r:Resource) " +
      "RETURN f.rule AS rule, f.outcome AS outcome, count(DISTINCT f.id) AS findings, collect(DISTINCT r.key) AS `resource.key` ORDER BY outcome, findings DESC, rule",
  }),
];

/** Whether `name` is one of behold's finding questions, listed now or not. */
export const isFindingTemplate = (name: string): boolean => FINDING_TEMPLATES.some((t) => t.name === name);

/**
 * `cat` with behold's finding questions after it, while `rows` holds a finding. A policy check that found nothing
 * leaves one of them, what is denied, whose answer is that nothing is.
 */
export function withFindingTemplates(cat: TemplateCatalog, rows: Pick<LoadedRows, "findings"> & Partial<Pick<LoadedRows, "sources">>): TemplateCatalog {
  const checked = (rows.sources ?? []).some((s) => s.scopeKey.startsWith("policy/"));
  if (!rows.findings?.length && !checked) return cat;
  const asked = rows.findings?.length ? FINDING_TEMPLATES : FINDING_TEMPLATES.filter((t) => t.name === "findings-denied");
  const taken = new Set(cat.templates.map((t) => t.name));
  return { ...cat, templates: [...cat.templates, ...asked.filter((t) => !taken.has(t.name))], note: `${cat.note}, and behold's own questions about the findings loaded` };
}
