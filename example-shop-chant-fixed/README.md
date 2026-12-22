# example-shop-chant-fixed

[`example-shop-chant`](../example-shop-chant) with its four faults repaired
and nothing else changed. `chant lint` finds nothing.

```sh
npm --prefix example-shop-chant-fixed install
npx @intentius/behold serve example-shop-chant-fixed
```

Or in a browser tab, with nothing installed:
<https://behold.intentius.workers.dev/?demo=shop-chant-fixed>

## The repairs

| fault | file | the change |
|---|---|---|
| The public access block leaves two of its four settings off (WAW018). | `src/storage.ts` | `uploads` uses `allBlocked`, as `artifacts` does. |
| The bucket accepts plain HTTP (WAW042). | `src/storage.ts` | A new `uploadsPolicy` denies `s3:*` when `aws:SecureTransport` is `false`. |
| Port 8080 is open to the internet (WAW049). | `src/security.ts` | The 8080 rule is removed from `edgeIngress`. |
| The work queue has no KMS key (WAW026). | `src/services.ts` | `checkout` passes `queueKmsKeyArn`, as `catalog` does. |

`chant.config.ts` no longer sets `graph.lint` to `"report"`: with no lint
error, the graph is emitted without it.
