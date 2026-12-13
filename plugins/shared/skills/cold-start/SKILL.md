---
name: cold-start
description: Get a lost Terraform state back with behold's cold-start guide, run from the terminal. Use when a repo's state file is gone or locked in a hosted service and the person wants terraform to own the live resources again.
allowed-tools: Bash
---

# Get the state back with behold cold-start

`behold cold-start` lists the cloud account, checks and matches each folder,
writes the import blocks and plans. It never runs `terraform apply`, never
tags and never writes to the cloud. The apply is the person's.

1. Ask the person for the AWS account id and the regions. Run from the repo
   root: `npx -y @intentius/behold@{{VERSION}} cold-start . --json --account <id> --regions <r> --state local`.
   Use `--state s3://<bucket>/<prefix>` if they name a bucket.
2. Read the exit status and the document's `next`.
   - 4: a choice is needed. Show the person each hold's `text` and
     `choices`. Run again with `--answer <code>=<choice>` only for what the
     person chose. Never pick a match, a cut-off or a change on their behalf.
   - 3: show the person `next.command`. They run it themselves. Do not run
     it. Run behold cold-start again when they say it is done.
   - 5: something to fix by hand: show `next.text`.
   - 1: a run failed: show `next.text` and `next.tail`.
   - 2: a flag is missing or the account is wrong: say which.
   - 0: recovered. Give the person the `report` path.
3. Pass each `--var` again on every run: behold keeps no value on disk.
   `--status --json` shows where things stand and runs nothing.

{{HOST}} does not render the panel. `behold serve .` opens the same guide in
a browser tab if the person wants it.
