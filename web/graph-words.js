// What the graph pane says about itself: on `behold serve` (web/graph.html),
// in a page `behold export --graphdb` wrote, and on the folder page
// (web/folder-graph.js). The words are here and nowhere else. What the tables
// hold is not: that list is drawn from the layout the database was built with
// (`schema` in GET /api/graphdb's answer).

/** Under the title, by where the pane runs. */
export const INTRO = {
  folder: "This is the graph on screen, loaded into LadybugDB, a graph database running in this browser tab: each card is a Resource, each line a REF from a resource to one it refers to, and each policy, lint or audit finding a Finding that FLAGS the resource it is about. Your folder and your questions are not sent anywhere.",
  serve: "This is the project's graph, loaded into LadybugDB, a graph database running inside this `behold serve`: each card in the estate view is a Resource, each line a REF from a resource to one it refers to, and each policy or lint finding a Finding that FLAGS the resource it is about. Your questions go to that server and nowhere else.",
  bundle: "This is the exported estate, loaded into LadybugDB, a graph database running in this browser tab: each resource is a Resource, each reference a REF from one resource to another, and each finding a Finding that FLAGS the resource it is about. Your questions are not sent anywhere.",
};

/** One line for each group of controls. */
export const CAPTIONS = {
  about: "Pick a resource. The questions below are about it.",
  questions: "Saved questions. Each one runs a query and puts it in the Cypher box, where you can read it and change it.",
  resolved: "Saved questions about it. One marked (Cypher) runs here and puts its query in the Cypher box, where you can read it and change it. The others open the estate view.",
  findings: "Questions about what the checks found.",
  cypher: "Write your own query. It can only read. For example:",
  resolve: "Type a whole name, id, address or cloud id. Resolve lists the resources it matches, and the questions you can ask when there is one.",
  answer: "Click a question or ask your own. The answer shows here as a table and a picture.",
  sources: "What was read to build this graph, and when.",
};

/** The example beside the Cypher box. */
export const EXAMPLE = { label: "findings and what they flag", cypher: "MATCH (f:Finding)-[:FLAGS]->(r:Resource) RETURN f.rule, f.outcome, r.key LIMIT 50" };

/** What to do when no finding is loaded, by where the pane runs. */
export const NO_FINDINGS = {
  folder: "No findings are loaded. Check a plan in the Policy tab, or open the Audit tab, then ask again.",
  checked: "Nothing is denied, and there are no warnings.",
  clean: "Nothing is denied. chant's checks read the source and found nothing.",
  serve: "No findings are loaded. Check a plan in the estate view's Policy tab, then come back here.",
  bundle: "This export holds no findings. `behold export --graphdb --check <plan>` adds them.",
};

export const SCHEMA_TITLE = "What is in here";
/** What one entry of each table is. A table with no line here is listed without one. */
export const TABLES = {
  Resource: "a resource, from one source. Resources that a view stacks or leaves out are here too.",
  CloudId: "an id a cloud gave an object, such as an ARN",
  KNOWN_AS: "a resource has this cloud id",
  REF: "a resource refers to another",
  Finding: "something a policy check, lint or audit found",
  FLAGS: "a finding is about this resource",
};

const HOPS = "how many references away it is";
const COMMON = { key: "the resource, by its full key", kind: "its type", scope: "the source and project it was read from" };
const FULL_KEY = "hover for its full key";

/**
 * Each question by its name: what it answers, what its columns hold, and what an answer with no rows means and what
 * to do next. A project's own question is not here and shows its note.
 */
export const QUESTIONS = {
  "findings-denied": {
    says: "Everything that is denied, the one most resources depend on first. Each row is one finding.",
    columns: {
      key: "the resource, by its full key",
      rule: "the check that fired",
      address: `the resource (${FULL_KEY})`,
      message: "what the check says",
      dependents: "how many resources depend on this one, up to six references away",
      notOnGraph: "why the finding has no card; empty when it has one",
      finding: "the finding's id, which “What a finding affects” asks for",
    },
    none: "Nothing is denied. If there are warnings, “Findings by rule” lists them.",
  },
  "finding-affects": {
    says: "The resource this finding flags, and everything that depends on it, nearest first.",
    columns: { ...COMMON, hops: `${HOPS}; 0 is the flagged resource` },
    none: "No finding on the graph has that id. Copy one from the finding column of “What is denied, widest reach first”.",
  },
  "denied-dependents": {
    says: "Every resource that depends on something denied, nearest first.",
    columns: { key: "a resource that depends on something denied", "denied.key": "what is denied", hops: HOPS, rules: "the checks that denied it" },
    none: "Nothing depends on anything that is denied. “What is denied, widest reach first” lists the denials.",
  },
  "no-findings": {
    says: "Resources with nothing found on them or on anything they depend on, in the Terraform roots a plan was checked for.",
    columns: { key: "the resource, by its full key", name: "its name" },
    none: "No such resource. This covers only Terraform roots with a checked plan: check one in the Policy tab if you have not.",
  },
  "findings-by-rule": {
    says: "How often each rule fired, and on what. Each row is one rule.",
    columns: { rule: "the check that fired", outcome: "deny or warn; an error from lint or audit is a deny", findings: "how many times it fired", "resource.key": "the resources it flags" },
  },
  "dependents-all": {
    says: "Everything that depends on this resource, up to six references away.",
    columns: COMMON,
    none: "Nothing here depends on it. Pick another resource.",
  },
  "dependencies-all": {
    says: "Everything this resource depends on, up to six references away.",
    columns: COMMON,
    none: "It depends on nothing here. Pick another resource.",
  },
  ownership: {
    says: "Who owns this resource, and which other sources hold the same object.",
    columns: { key: "the resource, by its full key", ownership: "chant's verdict: owned or foreign; empty when it is not known", engineOwnership: "the engine's verdict: bound, unowned, pending or foreign", facts: "what the source recorded about it", observedAt: "when it was read live; empty for declared source", sameObject: "the same object in other sources" },
    none: "Nothing here says who owns it. This graph was read from source files, and an owner is known only once live state or an engine's state is read.",
  },
  "same-object": {
    says: "The same cloud object in other sources, matched by its cloud id.",
    columns: { key: "the other source's resource, by its full key", scope: COMMON.scope, cloudId: "the id they share", cloudIdKind: "what kind of id it is" },
    none: "No other source here holds its cloud id. Pick another resource.",
  },
  readers: {
    says: "Resources in another project, root or stack that refer to this one.",
    columns: { key: "the resource that refers to it, by its full key", scope: COMMON.scope, via: "the attribute that holds the reference", origin: "declared, observed or derived", rule: "for a derived reference, the kind of id it was matched by" },
    none: "Nothing in another project, root or stack refers to it. “What depends on it, across every source” covers its own.",
  },
  history: {
    says: "The version of this resource that is loaded, and what its record says of earlier ones.",
    columns: { key: "the resource, by its full key", facts: "what the source recorded about it", version: "the version loaded; empty for declared source", observedAt: "when it was read live; empty for declared source" },
    none: "No version of it is recorded. This graph was read from source files, and a version comes with a live read.",
  },
};

const FINDING_QUESTIONS = new Set(["findings-denied", "finding-affects", "denied-dependents", "no-findings", "findings-by-rule"]);
/** Whether a question's name is one that needs findings loaded. */
export const asksFindings = (name) => FINDING_QUESTIONS.has(name);

/** How to read a drawing (web/graph-query.js `answerDrawing`); empty when nothing is drawn. */
export function pictureLine(drawing) {
  if (!drawing.nodes.length) return "";
  const refs = drawing.edges.some((e) => e.origin !== "row");
  const paired = drawing.edges.some((e) => e.column !== undefined);
  return [
    "In the picture, each dot is a resource",
    refs ? " and an arrow points to what it refers to" : "",
    ".",
    paired ? " A labelled arrow joins the two resources of one row; the label is the second one's column." : "",
  ].join("");
}

/** The finding sources an answer's `sources` list. */
const findingSources = (sources) => (sources || []).filter((s) => s.source === "policy");
const isPolicyCheck = (s) => s.name === "policy check";

/** What the findings loaded are called: policy findings when a policy check gave them all. */
export function findingsName(sources) {
  const from = findingSources(sources).filter((s) => s.nodes);
  return from.length && from.every(isPolicyCheck) ? "policy findings" : "findings";
}

/** Where a source's findings came from. */
export function findingSourceName(s) {
  if (isPolicyCheck(s)) return `policy check of ${s.from}`;
  if (s.name === "chant lint") return `lint (${s.from})`;
  return s.name === "chant audit" ? "audit" : s.name;
}

/** The findings loaded, by source; empty when no check has run. */
export function loadedLine(sources) {
  const from = findingSources(sources);
  return from.length ? `Loaded: ${from.map((s) => `${s.nodes} from ${findingSourceName(s)}`).join("; ")}.` : "";
}
