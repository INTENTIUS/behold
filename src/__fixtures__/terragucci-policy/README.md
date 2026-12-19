behold#1308: three tf-apply reports written against terragucci 0.4.67's
report schema (minor 53), one project each, all for root `envs/prod/vpc`:

- `chant-hard`: engine `chant`. The wave is refused for policy, and the one
  rule is hard-mandatory, as every denial from a plan engine is.
- `conftest-override`: engine `conftest`. The wave is refused for policy by
  two rules; neither is hard-mandatory, and `overriders` names who may
  override.
- `opa-overridden`: engine `opa`. An override stands, so the wave applied.

Each `report.json` and `index.json` validates against `../terragucci-schemas/`.
