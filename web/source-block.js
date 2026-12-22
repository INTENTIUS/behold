// The Inspect pane's source: a Terraform card carries the whole file it is
// declared in (`attrs.source`) and the line its block starts on
// (`attrs.line`). The pane shows the block, not the file. No DOM here.

/** The line, from 0, on which the block starting at `start` ends: where its first `{` closes. Strings, comments and heredocs are skipped. */
function blockEnd(lines, start) {
  let depth = 0;
  let opened = false;
  let heredoc = null;
  let comment = false;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (heredoc) {
      if (line.trim() === heredoc) heredoc = null;
      continue;
    }
    let quoted = false;
    for (let c = 0; c < line.length; c++) {
      const two = line.slice(c, c + 2);
      if (comment) {
        if (two === "*/") {
          comment = false;
          c++;
        }
      } else if (quoted) {
        if (line[c] === "\\") c++;
        else if (line[c] === '"') quoted = false;
      } else if (line[c] === '"') quoted = true;
      else if (two === "/*") {
        comment = true;
        c++;
      } else if (line[c] === "#" || two === "//") break;
      else if (two === "<<") {
        const m = /^<<-?\s*([A-Za-z_][\w-]*)\s*$/.exec(line.slice(c));
        if (m) {
          heredoc = m[1];
          break;
        }
      } else if (line[c] === "{") {
        depth++;
        opened = true;
      } else if (line[c] === "}") depth--;
    }
    if (opened && depth <= 0) return i;
  }
  return lines.length - 1;
}

/** Whose file it is: the module's, or the root's by its name, since a card's `file` is only the name inside one. */
function placeOf(node) {
  const inModule = /(?:^|\/)(module\.[^/]+)\/[^/]+$/.exec(node.id || "");
  if (inModule) return `, in ${inModule[1]}`;
  const { root } = node.attrs;
  return typeof root === "string" && root && root !== "." ? `, in ${root}` : "";
}

/** A card's own block, `{ at, text }`: `at` is its file and lines, `text` the block with its line breaks. Null for a card with no source or no line. */
export function sourceBlock(node) {
  const a = (node && node.attrs) || {};
  const line = a.line || (node && node.sourceLoc && node.sourceLoc.line);
  if (typeof a.source !== "string" || typeof a.file !== "string" || !(line > 0)) return null;
  const lines = a.source.split(/\r?\n/);
  if (line > lines.length) return null;
  const end = blockEnd(lines, line - 1);
  return { at: `${a.file}:${line}${end + 1 > line ? `-${end + 1}` : ""}${placeOf(node)}`, text: lines.slice(line - 1, end + 1).join("\n") };
}
