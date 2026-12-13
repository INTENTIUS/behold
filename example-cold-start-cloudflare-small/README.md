# Small cold-start estate on Cloudflare

One Terraform root, fourteen account resources and sixteen zone resources, no modules. Its `cloud`
block points at a hosted platform that no longer answers, so the state is
gone and the resources are live. The account id, the zone name and two sensitive values are
the variables; they were workspace variables on that platform. The provider
is `cloudflare/cloudflare` 5.30.0, the current v5.

| Address | What it is |
| --- | --- |
| `cloudflare_workers_kv_namespace.cache` | KV namespace `cs1-cache` |
| `cloudflare_workers_kv.greeting` | key `greeting` in it, with JSON metadata |
| `cloudflare_d1_database.jobs` | D1 database `cs1-jobs` |
| `cloudflare_queue.jobs` | queue `cs1-jobs` |
| `cloudflare_queue.dead` | dead-letter queue `cs1-jobs-dead` |
| `cloudflare_workers_script.api` | Worker `cs1-api` from `worker.js`, bound to the namespace, the database and the queue, plus a plain-text and a secret binding |
| `cloudflare_queue_consumer.api` | the Worker consumes `cs1-jobs`, dead letters to `cs1-jobs-dead` |
| `cloudflare_workers_cron_trigger.api` | schedule `*/30 * * * *` on the Worker |
| `cloudflare_workers_script_subdomain.api` | workers.dev on for the Worker |
| `cloudflare_r2_bucket.data` | R2 bucket `cs1-data` |
| `cloudflare_zero_trust_access_group.staff` | Access group `cs1-staff` |
| `cloudflare_zero_trust_access_service_token.ci` | Access service token `cs1-ci` |
| `cloudflare_list.office` | IP list `cs1_office` (list names allow no hyphen), two items |
| `cloudflare_zero_trust_tunnel_cloudflared.origin` | tunnel `cs1-origin`, no connector ever runs |

Everything is named `cs1-*` (`cs1_office` for the list). Cloudflare has few
free-form fields, so most objects carry only the name; the list carries
`description = "cs1 office egress"` and the KV key carries metadata.

## Zone resources

The zone is a variable, `zone_name` (say `example.com`), and every name below
is a `cs1-` label of it.

| Address | What it is |
| --- | --- |
| `cloudflare_dns_record.api` | A, proxied, `cs1-api.example.com`, with a comment |
| `cloudflare_dns_record.origin` | A, not proxied, ttl 300 |
| `cloudflare_dns_record.v6` | AAAA |
| `cloudflare_dns_record.assets` | CNAME to `cs1-api` |
| `cloudflare_dns_record.verify` | TXT `_cs1-verify`, with quotes in the value |
| `cloudflare_dns_record.long` | TXT `_cs1-long`, over 255 characters |
| `cloudflare_dns_record.mail` | MX with priority 10, on `cs1-mail` |
| `cloudflare_dns_record.dup_a`, `dup_b` | two A records, same name and type, different content |
| `cloudflare_dns_record.svc["a"]`, `["b"]` | two A records made by `for_each` over a map |
| `cloudflare_workers_route.api` | route `cs1-api.example.com/*` to the Worker |
| `cloudflare_ruleset.custom` | zone ruleset in `http_request_firewall_custom`, one block rule on the `cs1-api` host (the free plan allows five) |
| `cloudflare_zero_trust_access_application.portal` | self-hosted application on `cs1-portal`, allowing the `cs1-staff` group |
| `cloudflare_workers_custom_domain.api` | `cs1-worker` as a custom domain of the Worker |
| `cloudflare_r2_custom_domain.data` | `cs1-files` as a custom domain of the bucket |

A and AAAA records point at documentation addresses (192.0.2.x, 2001:db8::).
The free plan takes no `tags` on a DNS record (error 9300, quota 0), so the
`comment` is the only free-form field. The account's Zero Trust organisation
is used as it is, not managed. Left out: page rules (the endpoint refuses
account-owned tokens), zone settings, and R2 and Pages domains beyond the
one above.

## Run it

```
bash setup.sh --account <account id> --zone <zone name> [--keep-state <dir>]
bash teardown.sh --account <account id> --zone <zone name> [--keep-state <dir>]
```

Both read `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` from the
environment and refuse when `--account` differs from the second. `--zone` is required and
must be a zone of the account. The token
needs edit on Workers Scripts, Workers KV Storage, D1, Queues, Workers R2
Storage, Access (groups and service tokens), Account Filter Lists and
Cloudflare Tunnel, plus Zone read, DNS edit, Workers Routes edit, Zone
Rulesets edit (the zone's firewall and transform phases) and Access
applications edit on the zone.

`setup.sh` applies the root from a copy under `<dir>/work` with a local
backend. The state is the answer key, `<dir>/small.tfstate` (default
`${TMPDIR:-/tmp}/cs1-cloudflare-key`); it holds the service token's client
secret and the tunnel secret. It also writes `<dir>/preexisting.txt` (the
Workers and KV namespaces that were in the account before) and, for the
zone, `preexisting-zone.txt` and `preexisting-dns.json` (the DNS records and
rulesets it already held). `teardown.sh`
finds the resources by prefix in each product, deletes them, asks each
product what is left and checks the earlier Workers and namespaces are still
there and the zone's own records are unchanged in type, name, content,
proxied and ttl. It never deletes the zone, and only removes records, routes,
custom domains, rulesets and applications named `cs1-`. It exits 1 and names anything left.

R2 holds a deleted bucket's name for a minute, so `setup.sh` retries the
apply once after 70 seconds.

## Cost

Nothing on the free plan.
