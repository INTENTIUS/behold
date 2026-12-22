behold#1324: a folder for the folder page's check with a person's own
TypeScript policies.

`plans/dev.json` and the policies in `policies/deny`, `policies/empty`,
`policies/unknown` and `policies/escape` are chant's (`lexicons/terraform/src/__fixtures__/plan-policy/`
at chant ca9eb16cf), copied unchanged. `main.tf` and `modules/app` declare the
plan's resources, so the denied one has a card.

`policies/sizes` is a policy of the kind a person writes, with a helper in
a subdirectory; its denial names the resource, so the page rings its card.

`plans/password.json` and `policies/password/no-plain-password.ts` are
`src/__fixtures__/plan-policy`'s: a policy that quotes a sensitive value.

`golden-own-policy-folder-own-policy.json` beside the other folder-page
goldens is what `behold serve` answers for each pair
(`npx tsx scripts/folder-page/golden.ts`).
