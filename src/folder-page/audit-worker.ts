/// <reference lib="dom" />
/**
 * behold#1345: audit.js, the worker the folder page audits a folder in, so the
 * checks do not freeze the page. It is sent the folder's files once and
 * answers one report. It loads chant's audit and the checks of the lexicons
 * the files want from chant-lib/, and the HCL parser when there is Terraform:
 * all from the page's own origin, and nothing else is requested.
 */
import { auditFiles } from "./audit-core.ts";
import * as hcl2json from "./hcl2json-browser.ts";
import { PROJECT_LIB_DIR, PROJECT_LIB_INDEX } from "./project-names.ts";

const scope = self as unknown as { onmessage: ((e: MessageEvent<{ files: Record<string, string>; root: string; chant: string }>) => void) | null; postMessage(data: unknown): void };

scope.onmessage = async (e) => {
  const { files, root, chant } = e.data;
  try {
    const res = await fetch(`./${PROJECT_LIB_DIR}/${PROJECT_LIB_INDEX}`);
    if (!res.ok) throw new Error(`${PROJECT_LIB_DIR}/${PROJECT_LIB_INDEX} answered ${res.status}`);
    const { specifiers } = (await res.json()) as { specifiers: Record<string, string> };
    const has = (s: string): boolean => Object.prototype.hasOwnProperty.call(specifiers, s);
    const load = (s: string): Promise<Record<string, unknown>> => {
      if (!has(s)) throw new Error(`this page does not carry ${s}`);
      // A full address: a worker's import resolves against the worker, and no bundler follows it.
      return import(/* @vite-ignore */ new URL(`./${PROJECT_LIB_DIR}/${specifiers[s]}`, String(location)).href);
    };
    scope.postMessage({ report: await auditFiles(files, root, { load, has, hcl2json: async () => hcl2json, chant }) });
  } catch (err) {
    scope.postMessage({ error: err instanceof Error ? err.message : String(err) });
  }
};
