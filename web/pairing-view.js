// behold#1269: the pairing between declared blocks and the listing, as the graph
// pane and the cold-start guide show it. Pure: the sections /api/graphdb answers
// as `pairing` (src/graph-db/pairing.ts) in, groups and text out. behold matches
// nothing here; every group, reason and `pairs v1` line is the pairing's own report.

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

/** The group counts of one section: the report's own when it gave them, else counted from the lists. */
export function pairingCounts(section) {
  const r = section?.report;
  if (!r) return { paired: section?.pairs?.edges ?? 0, ambiguous: 0, unmatched: 0, unclaimed: 0, notListed: 0, owned: 0, undetermined: 0 };
  const c = r.counts ?? {};
  return {
    paired: c.paired ?? r.paired?.length ?? 0,
    ambiguous: c.ambiguous ?? r.ambiguous?.length ?? 0,
    unmatched: c.unmatched ?? r.unmatched?.length ?? 0,
    unclaimed: c.unclaimed ?? r.unclaimed?.length ?? 0,
    notListed: c.notListed ?? r.notListed?.length ?? 0,
    owned: c.owned ?? r.owned?.length ?? 0,
    undetermined: c.undetermined ?? r.undetermined?.length ?? 0,
  };
}

const listedText = (c) => `${c.listedType || "listed"} ${c.nativeId || c.node}${c.name && c.name !== c.nativeId ? ` (${c.name})` : ""}${c.owner ? `, marked by ${c.owner}` : ""}`;

/** Already owned by this estate, and the instances whose count or for_each the engine could not evaluate. Empty groups are left out. */
function ownedGroups(section, c) {
  const r = section?.report;
  const out = [];
  if (!r) return out;
  if (c.owned) out.push({ key: "owned", title: "Already owned by this estate", count: c.owned, items: (r.owned ?? []).map((p) => ({ text: `${p.address} is ${p.listedType || "listed"} ${p.nativeId || p.id}` })) });
  if (c.undetermined) out.push({ key: "undetermined", title: "Count or for_each not known from the configuration", count: c.undetermined, items: (r.undetermined ?? []).map((u) => ({ text: u.address, reason: u.reason })) });
  return out;
}

/**
 * The section's groups, in the order the cold start reads them. Each item is
 * `{ text, reason?, candidates? }`, a candidate `{ text, line? }`, where `line`
 * is the `pairs v1` line that settles it, present when the candidate has an id.
 */
export function pairingGroups(section) {
  const r = section?.report;
  const c = pairingCounts(section);
  const groups = [];
  if (r) {
    groups.push({ key: "paired", title: "Paired", count: c.paired, items: (r.paired ?? []).map((p) => ({ text: `${p.address} is ${p.listedType || "listed"} ${p.nativeId || p.id}`, reason: p.on })) });
    groups.push({
      key: "ambiguous",
      title: "Several candidates",
      count: c.ambiguous,
      items: (r.ambiguous ?? []).map((a) => ({ text: a.address, reason: a.reason, candidates: (a.candidates ?? []).map((x) => ({ text: listedText(x), ...(x.line ? { line: x.line } : { reason: x.idReason || x.reason || "the listing's id has no import id for this type" }) })) })),
    });
    groups.push({
      key: "unmatched",
      title: "No counterpart",
      count: c.unmatched,
      items: (r.unmatched ?? []).map((a) => ({ text: a.address, reason: a.reason, candidates: (a.candidates ?? []).map((x) => ({ text: listedText(x), ...(x.line ? { line: x.line } : { reason: x.idReason || "the listing's id has no import id for this type" }) })) })),
    });
    groups.push({ key: "unclaimed", title: "Listed, claimed by no block", count: c.unclaimed, items: (r.unclaimed ?? []).map((u) => ({ text: listedText(u), reason: u.id ? u.reason : [u.reason, u.idReason].filter(Boolean).join(": ") })) });
    groups.push({ key: "notListed", title: "Types the listing did not cover", count: c.notListed, items: (r.notListed ?? []).map((n) => ({ text: `${n.type}${n.addresses?.length ? ` (${n.addresses.join(", ")})` : ""}`, reason: n.reason })) });
  }
  groups.push(...ownedGroups(section, c));
  const miss = section?.pairs?.notInListing ?? [];
  if (miss.length) groups.push({ key: "notInListing", title: "Pairs not in the listing", count: miss.length, items: miss.map((m) => ({ text: `${m.address} = ${m.id}`, reason: m.reason })) });
  return groups;
}

/** The candidates the sections hold for one declared address, each with the line that settles it. */
export function candidatesFor(sections, address) {
  const out = [];
  for (const s of sections ?? []) {
    for (const o of [...(s.report?.ambiguous ?? []), ...(s.report?.unmatched ?? [])]) {
      if (o.address !== address) continue;
      for (const x of o.candidates ?? []) out.push({ ...x, address, file: s.file, reason: o.reason });
    }
  }
  return out;
}

/** Whether a pairs file already pairs this address (a card with an edge is paired). */
export function isPaired(sections, address) {
  return (sections ?? []).some((s) => (s.report?.paired ?? []).some((p) => p.address === address));
}

/** The groups as text, one line each: what the stepper and a terminal show. */
export function pairingText(section) {
  if (!section) return "";
  const lines = [`${section.file}: ${section.pairs?.lines ?? 0} pairs, ${section.pairs?.edges ?? 0} drawn`];
  if (!section.report) lines.push(section.reportFile ? `${section.reportFile} could not be read as a pairing report` : "no pairing report beside it");
  for (const g of pairingGroups(section)) {
    lines.push(`${g.title}: ${g.count}`);
    for (const i of g.items) {
      lines.push(`  ${i.text}${i.reason ? ` (${i.reason})` : ""}`);
      for (const x of i.candidates ?? []) lines.push(`    candidate ${x.text}${x.line ? `: ${x.line}` : ""}`);
    }
  }
  return lines.join("\n");
}

/** The sections as HTML for the graph pane. */
export function pairingHtml(sections) {
  if (!sections?.length) return "";
  return sections
    .map((s) => {
      const head = `<h3>${esc(s.file)} <span class="g-muted">${esc(s.rule)}, ${s.pairs?.lines ?? 0} pairs, ${s.pairs?.edges ?? 0} drawn</span></h3>`;
      const note = s.report ? "" : `<p class="g-muted">${esc(s.reportFile ? `${s.reportFile} could not be read as a pairing report` : "No pairing report beside it; run the pairing to write one.")}</p>`;
      const groups = pairingGroups(s)
        .map((g) => {
          const items = g.items
            .map((i) => {
              const cands = (i.candidates ?? []).map((x) => `<li>candidate ${esc(x.text)}${x.line ? `: <code>${esc(x.line)}</code>` : x.reason ? ` <span class="g-muted">(${esc(x.reason)})</span>` : ""}</li>`).join("");
              return `<li>${esc(i.text)}${i.reason ? ` <span class="g-muted">(${esc(i.reason)})</span>` : ""}${cands ? `<ul>${cands}</ul>` : ""}</li>`;
            })
            .join("");
          return `<details data-group="${esc(g.key)}"${g.key === "paired" ? "" : g.count ? " open" : ""}><summary>${esc(g.title)}: ${g.count}</summary><ul>${items}</ul></details>`;
        })
        .join("");
      return `<div class="g-pairing">${head}${note}${groups}</div>`;
    })
    .join("");
}

/**
 * What a declared card shows of the pairing: whether a pairs file pairs it, and
 * if not, the report's candidates with the line that settles each. `state` is
 * "paired", "open" (the report names it unpaired) or "unknown" (no report names
 * it, or there is no section).
 */
export function cardPairing(sections, address) {
  if (!address || !(sections ?? []).length) return { state: "unknown", candidates: [] };
  if (isPaired(sections, address)) return { state: "paired", candidates: [] };
  const open = (sections ?? []).find((s) => [...(s.report?.ambiguous ?? []), ...(s.report?.unmatched ?? [])].some((o) => o.address === address));
  if (open) {
    const reason = [...(open.report.ambiguous ?? []), ...(open.report.unmatched ?? [])].find((o) => o.address === address)?.reason ?? "";
    return { state: "open", reason, candidates: candidatesFor(sections, address) };
  }
  return { state: "unknown", candidates: [] };
}

/** Reads the pairing sections from the serve's status, held for `ttl` ms so a run of card clicks asks once. */
export function pairingReader(fetchJson, ttl = 10_000, now = () => Date.now()) {
  let held;
  return async () => {
    if (held && now() - held.at < ttl) return held.sections;
    let sections = [];
    try {
      const r = await fetchJson("/api/graphdb");
      if (r.status === 200 && Array.isArray(r.body?.pairing)) sections = r.body.pairing;
    } catch {
      // The pane is optional: no answer is no section.
    }
    held = { at: now(), sections };
    return sections;
  };
}
