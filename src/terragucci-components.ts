/**
 * terragucci.components.json over the disk. What the file says and what behold
 * draws from it is src/terragucci-components-shape.ts, which the folder page
 * reads too.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TERRAGUCCI_COMPONENTS_FILE, terragucciComponentsOf, type TerragucciComponents } from "./terragucci-components-shape.ts";

export * from "./terragucci-components-shape.ts";

/** The declaration at the root of `dir`, or undefined when there is none
 * behold can read (absent, unreadable, malformed JSON, another schema). */
export function readTerragucciComponents(dir: string): TerragucciComponents | undefined {
  try {
    return terragucciComponentsOf(readFileSync(join(dir, TERRAGUCCI_COMPONENTS_FILE), "utf8"));
  } catch {
    return undefined;
  }
}
