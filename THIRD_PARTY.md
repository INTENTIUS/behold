# Third-party bundled data

## Color themes (`web/themes.js`)

The full corpus of color schemes vendored in [`web/themes.js`](./web/themes.js) is generated
from **[iTerm2-Color-Schemes](https://github.com/mbadolato/iTerm2-Color-Schemes)** (MIT) — the
collection bundled by the [Ghostty](https://ghostty.org) terminal — at a pinned commit (see the
header of `web/themes.js` for the exact revision and source URL).

The bundled license is retained verbatim at
[`licenses/iTerm2-Color-Schemes-LICENSE`](./licenses/iTerm2-Color-Schemes-LICENSE).

Individual theme families — **Catppuccin, Dracula, Nord, Gruvbox, Tokyo Night, Solarized,
Rosé Pine**, and many others — are the work of their respective authors and carry their own
licenses; iTerm2-Color-Schemes aggregates them with attribution. Nothing here is modified: the
palettes are used as published.

## Kubernetes resource icons (`web/icons/k8s/`)

The 30 SVGs in [`web/icons/k8s/`](./web/icons/k8s) are the unlabeled resource set from
**[kubernetes/community](https://github.com/kubernetes/community)**, taken from
`icons/svg/resources/unlabeled/` at pinned revision
[`920f1d89`](https://github.com/kubernetes/community/tree/920f1d89cb3d0a7ff0591ef9223864c552f9e589/icons/svg/resources/unlabeled).
The set is dual-licensed **Apache-2.0 OR CC-BY-4.0**; behold uses it under **Apache-2.0**.
The bundled license is retained verbatim at
[`licenses/kubernetes-icons-LICENSE`](./licenses/kubernetes-icons-LICENSE).

The Kubernetes logo and name are trademarks of The Linux Foundation, used here only to
identify Kubernetes resources. behold is not affiliated with, sponsored by, or endorsed by
the Kubernetes project or The Linux Foundation.

What is modified: lightly minified, otherwise as published. The XML prolog, comments and
Inkscape editor state (`<metadata>`, `<sodipodi:namedview>`) are dropped, inter-tag whitespace
is collapsed, and `id`/`class` names are namespaced per file so several icon bodies inlined
into one document cannot collide. No geometry is touched; every path is byte-identical to
upstream. [`scripts/vendor-icons.mjs`](./scripts/vendor-icons.mjs) re-fetches the corpus at
the pinned revision, and `--check` asserts the working tree still matches it.

At build time one further step happens to a copy, never to the file on disk:
[`src/icon-svg.ts`](./src/icon-svg.ts) splits each body out of its root `<svg>`, so the
remaining `inkscape:`/`sodipodi:` attributes — which that root declared the namespaces for —
are dropped and `xlink:href` becomes the plain SVG 2 `href`. Editor state only; nothing that
paints. `npm run generate:icons` writes the result to `src/icons.generated.ts`, which is what
[`src/icon-packs.ts`](./src/icon-packs.ts) splices into the graph SVG.

## Flux, Argo and Helm project marks (`web/icons/cncf/`)

The three marks in [`web/icons/cncf/`](./web/icons/cncf) are the color icon variants from
**[cncf/artwork](https://github.com/cncf/artwork)** at pinned revision
[`bad6b7fd`](https://github.com/cncf/artwork/tree/bad6b7fd04344be33d79b4ad60d9ea83321d690c),
taken from `projects/flux/icon/color/`, `projects/argo/icon/color/` and
`projects/helm/icon/color/`.

cncf/artwork makes its artwork available under the **Linux Foundation trademark usage
guidelines**, retained verbatim at
[`licenses/cncf-artwork-LICENSE.md`](./licenses/cncf-artwork-LICENSE.md). behold's use is
nominative: each mark appears only on the graph node for a resource of that project, to say
which project the resource belongs to. Flux, Argo and Helm are trademarks of The Linux
Foundation, and their appearance here implies no affiliation with, sponsorship by, or
endorsement from those projects, the CNCF, or The Linux Foundation.

What is modified: the same light minification and per-file namespacing as the Kubernetes set,
described above. No geometry, no color and no proportion is altered, which is what the usage
guidelines require.

At render time the Helm mark alone is given a background, never the file on disk (#246). The
`icon/color` variants are drawn for a light ground, and the Helm one is the only mark in the
set that is line art on transparent rather than a filled badge — so at the 22px card slot it
would read against whatever the graph card happens to be, which on a dark theme is near-black.
[`src/icon-packs.ts`](./src/icon-packs.ts) therefore paints an opaque white square behind it
and scales the mark uniformly to sit inside, with clear space on all four sides. The mark's
geometry, its color and its proportions are untouched; it is placed on the ground it was
drawn for.

See [`CREDITS.md`](./CREDITS.md) for prior-art acknowledgements, including the theme engine this
one is adopted from.

## Forge and tool marks (`web/forge-mark.js`, `web/tool-mark.js`)

Each wave box of the Components view, and each job row of the kiosk's runs pane, names the
forge that runs the pipeline and the tools the job runs, as text, with the owner's own mark
beside the name where the owner's published rules allow that use (behold#571). Each mark is
inline SVG geometry in the module, or a PNG under `web/vendors/`; nothing is fetched. The
module comments quote the rule each decision rests on.

- **Forgejo**: the official logo by Caesar Schinas, **CC BY-SA 4.0**, from
  [codeberg.org/forgejo/meta](https://codeberg.org/forgejo/meta/src/branch/readme/branding)
  (`logo/forgejo.svg`), geometry and colours as published. The same licence applies to this
  copy.
- **GitHub**: Octicons `mark-github` (16px), **MIT**, from
  [primer/octicons](https://github.com/primer/octicons/blob/ea8e6bb79894cc7e85564ee9b53d86b418738d04/icons/mark-github-16.svg),
  filled in the text colour. The licence is retained at
  [`licenses/octicons-LICENSE`](./licenses/octicons-LICENSE).
- **GitLab**: the tanuki behold has drawn since #58.
- **Terragrunt**: Gruntwork's logomark,
  [gruntwork.io](https://gruntwork.io/_assets/media/gruntwork-logomark-white.svg), filled in
  the text colour, per Gruntwork's [Website Terms](https://gruntwork.io/legal/website-terms).
- **CDK Terrain**: the mark [cdktn.io](https://cdktn.io/favicon.svg) publishes.
- **Atmos**: Cloud Posse's mark, from
  [cloudposse/atmos](https://github.com/cloudposse/atmos/blob/ee2aa74cfef0a677422d556ef5b54f59416f29cf/website/static/img/slides/atmos-intro/cloudposse-logo.svg),
  in Cloud Posse's own white and dark colours.
- **OpenTofu**: the colour icon from
  [cncf/artwork](https://github.com/cncf/artwork/blob/bd7f51052b704482f03f7dcb40b09a02b2cc9e7f/projects/opentofu/icon/color/opentofu-icon-color.svg),
  under the Linux Foundation trademark usage guidelines, as the Flux, Argo and Helm marks above.
- **Terraform**: the name alone. HashiCorp's
  [trademark policy](https://www.hashicorp.com/trademark-policy) asks for written approval of
  this use of its logos.
- **chant**, **choudoufu** and **SQL Yodeler**: Intentius's own marks.

Each name and mark belongs to its owner and is used only to say which forge runs a pipeline
or which tool a job runs. Its appearance here implies no affiliation with, sponsorship by, or
endorsement from its owner.

## LadybugDB's logo (`web/vendors/ladybugdb.png`)

The graph pane's Cypher heading, on behold's /graph page, an exported bundle's /graph page
and the ask demo, shows LadybugDB's logo, since LadybugDB is the graph database that answers
the query. It links to [ladybugdb.com](https://ladybugdb.com/).

The file is `logo/lbug-logo.png` from
[LadybugDB/ladybug](https://raw.githubusercontent.com/LadybugDB/ladybug/main/logo/lbug-logo.png),
**MIT**, Copyright (c) 2022-2025 Kùzu Inc. It is reduced to 96 px; nothing else is changed.
The page draws it inside a white circle, the ground it is drawn on. The licence is retained at
[`licenses/ladybugdb-LICENSE`](./licenses/ladybugdb-LICENSE), the LICENSE of the
`@ladybugdb/wasm-core` package from the same repository.

LadybugDB's name and logo belong to its owners and are used only to say which engine answers
the pane's queries. Their appearance here implies no affiliation with, sponsorship by, or
endorsement from them.

## kustomize and Helm (`kustomize.wasm.gz`, `helm.wasm.gz` in the folder page)

The page `scripts/folder-page/bundle.ts` builds carries kustomize's
[`sigs.k8s.io/kustomize/api`](https://github.com/kubernetes-sigs/kustomize) 0.21.3 and
[Helm](https://github.com/helm/helm) 3.22.2, both **Apache-2.0**, compiled to WebAssembly from
[`wasm/kustomize`](./wasm/kustomize) and [`wasm/helm`](./wasm/helm) with the Go modules they
import. The licence and notice of each module, and of Go, are in
[`licenses/kustomize-helm-wasm-LICENSES.txt`](./licenses/kustomize-helm-wasm-LICENSES.txt), written by
[`scripts/folder-page/wasm-licenses.ts`](./scripts/folder-page/wasm-licenses.ts).

## Cloud architecture icons (`web/icons/aws/`, `web/icons/azure/`, `web/icons/gcp/`)

The AWS, Azure and Google Cloud icons on cards and cloud boxes (#872) are the
vendors' own architecture icons, copied from their published packs by
[`scripts/vendor-cloud-icons.mts`](./scripts/vendor-cloud-icons.mts), which takes
only the files [`src/cloud-icons.ts`](./src/cloud-icons.ts) maps a kind to
(152 of the packs' ~4,500) and runs each through the same sanitizer as the
Kubernetes and CNCF icons: ids and classes namespaced per file, comments and
editor state dropped, no geometry changed. They are drawn as published, never
recoloured, cropped or reshaped, and each stands only for the service or
resource it was published for.

| Pack | Release | Terms |
|---|---|---|
| AWS Architecture Icons, `Icon-package_07312026.zip` from [aws.amazon.com/architecture/icons](https://aws.amazon.com/architecture/icons/) | 2026-07-31 | [`licenses/aws-architecture-icons-TERMS.md`](./licenses/aws-architecture-icons-TERMS.md) |
| Azure architecture icons, `Azure_Public_Service_Icons_V24.zip` from [learn.microsoft.com/azure/architecture/icons](https://learn.microsoft.com/azure/architecture/icons/) | V24 | [`licenses/azure-architecture-icons-TERMS.md`](./licenses/azure-architecture-icons-TERMS.md), and the pack's own [`Microsoft_Terms_of_Use.pdf`](./licenses/azure-architecture-icons-Microsoft_Terms_of_Use.pdf) |
| Google Cloud icons, `google-cloud-icons.zip` from [cloud.google.com/icons](https://cloud.google.com/icons) | retrieved 2026-10-21 | [`licenses/google-cloud-icons-TERMS.md`](./licenses/google-cloud-icons-TERMS.md) |

AWS, Azure and Google Cloud, and their service names, are trademarks of their
owners; behold uses them only to identify those vendors' own services.
