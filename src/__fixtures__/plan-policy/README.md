behold#1308: a project for the policy check.

`plans/dev.json` is `tofu show -json p` (OpenTofu 1.12.5) of `main.tf`, which
uses only the `local` and `random` providers and was never applied. Its
`password` variable is sensitive, and so is `local_sensitive_file.db`'s
content. The timestamp is fixed.

`policy/no-plain-password.ts` denies the sensitive file with a message that
quotes its content, and warns on the plain file.
