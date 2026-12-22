import type { ChantConfig } from "@intentius/chant";

export default {
  lexicons: ["aws"],
  sourceDir: "src",
  environments: ["prod"],
  // The planted faults are lint errors. "report" draws the graph with them on it.
  graph: { lint: "report" },
  // The project is split by concern, so most resources are referenced from another file.
  lint: { rules: { COR004: "off", COR013: "off" } },
  ownership: { stack: "shop", env: "prod" },
} satisfies ChantConfig;
