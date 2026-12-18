# Project 05 · Integrated product experience v1.0

[Task #657](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/657) implements the local prototype against [accepted M1 at 36c37cdb](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/blob/36c37cdb0bff4d34d9a262805df39284dc5ff70d/docs/project-05/M1_PRODUCT_DATA_RECONCILIATION.md). The web baseline is [28f267f8](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/tree/28f267f82143bc088181ea2a6e7a41dfb6133c45). The local server composes a pinned copy of the [accepted design at a1db4ad](https://github.com/tranhuunguyenhuy-hue/dongphugia-design/tree/a1db4ad6eb7a0ac0a8cec1d3894bd5fd6a1a8b96) at request time. Edit the adapters in [tools/p05-m2](../../tools/p05-m2) for local review. Appearance, layout and base interactions come from those accepted sources. M1 PR #656 and roadmap PR #639 remain separate.

| Group | Scope and evidence | Remaining acceptance |
|---|---|---|
| M2.1 · G1/G2/G5 | Header/Home/Listing/PDP and Brand/Articles reuse the accepted screen and Card sources. One option identity backs search, link, PDP selection, price, media and fixture CTA. Exact suffix and no-substitution guards, same-option facets, distinct counts, pagination and error states are exercised on a representative local dataset. Pilot50 receipt examples keep the exact codes and generic/unknown limits without synthesizing their prices. | The bounded MCP TEST snapshot supplies the actual-sample evidence. Direct least-privilege application access is a Project 06 R1 gate. Facet facts, finish-specific media, related relationships, vouchers and services without a supported public projection remain unavailable on the TEST path. Editorial pages reuse locked content and prototype links. |
| M2.2 · G3 | The PDP, Cart, Mini Cart, Checkout and pending receipt share session-only fixture data. Explicit selected lines, SKU/service identity, qty/fee, stale/invalid checks and stable receipt are exercised in Chromium. Synthetic BA1/BA2 cases use a one-time per-fixture-program calculation, keeping vouchers off services. Browser test inputs and resulting codes are synthetic. | Real fee/voucher terms, server revalidation, customer identity, payments, notifications and persistence require their downstream gates. The localhost prototype serves GET/HEAD and uses no live commerce endpoint, including server cart check. |
| M2.3 · G4 | The fixture preserves a quote through adjustment, requires the current version and exact terms for acceptance, records replaced/withdrawn/expired states and blocks a second acceptance. Assignment alone leaves issuance disabled. Missing external evidence is refused. A receipt code alone gives no tracking access; the ephemeral session gates the private view. Change/cancel requests await staff assessment. | No verified external ownership channel, recovery mechanism or policy for real authority/evidence. Keep these actions disabled for real records. |
| M2.4 · G6 | The web mount uses [combined dispatch](../../apps/environment-worker/dispatch.mjs). The local workerd build mounts the actual [canonical Admin root](../../src/app/admin/layout.tsx) under the pinned CL06 Ant registry and composes the integrated Admin workspace at `/admin`. React 19.3.1, Ant Design 6.7.2, vinext 1.4.4 and CL07 mappings come from the unchanged [CL06/07 toolchain pin](https://github.com/tranhuunguyenhuy-hue/dongphugia-design/tree/f47f8fee9f12f2130e3d264e192c3d3b8310e108). Chromium exercises live hydration, exact CA/held detail, denied and assigned scopes, stale and invalid transitions, and in-memory audit. [Backend check](../../tools/p05-m2/backend-check.mjs) calls real Admin handlers with an inert DB test double and checks their permission, ownership, version and audit contracts. | P0-03c proof is scoped to the integrated local composition. The canonical dashboard and deployed Admin SPA retain their own runtime, session and deployment gates. Quote issuance in the actual backend, external evidence and privileged detail writes stay unavailable. P0-03b's prior normalized result and raw 103/104 are inherited. |

## Local review

Run from the web checkout with Node 24, the committed web dependencies, the exact design revisions and Chromium. The default server binds loopback. Use synthetic inputs for transaction forms.

```sh
# Public screens
node tools/p05-m2/serve.mjs

# Changed-path checks in another shell
P05_CHROMIUM=/usr/bin/chromium node tools/p05-m2/browser-check.mjs
P05_CHROMIUM=/usr/bin/chromium node tools/p05-m2/browser-check.mjs commerce
P05_CHROMIUM=/usr/bin/chromium node tools/p05-m2/browser-check.mjs private
node --import tsx tools/p05-m2/backend-check.mjs
```

The homepage is at `http://127.0.0.1:4173/`. Browse with `?gn=T04.01` on Listing, or search `M2-TAP#A`, `M2-TAP#B` or `M2-RFQ`. Use the Cart/Quotation review controls to exercise invalid vouchers, stale totals and quote versions. The browser scripts isolate localhost requests and exercise the integrated changes only.

For the Admin build, stop the public server and start the pinned local runtime, then restart the public server with the Admin port. The prep script materializes an isolated copy, verifies the pinned CSS/font hashes through the existing generator and installs the existing CL06 lockfile.

```sh
runtime="$(bash tools/p05-m2/admin-prepare.sh)"
(
  cd "$runtime"
  CLOUDFLARE_CF_FETCH_ENABLED=false CI=1 npm run start:worker -- --host 127.0.0.1 --port 6407 --strictPort
)

# In another shell
P05_ADMIN_PORT=6407 node tools/p05-m2/serve.mjs
P05_CHROMIUM=/usr/bin/chromium node tools/p05-m2/admin-browser-check.mjs
```

Admin opens at `http://127.0.0.1:4173/admin`. Change the fixture role in the toolbar. Catalogue includes accepted TEST receipt details and an exact held case. Orders use in-memory synthetic rows for assigned and stale-version review.

If an existing, authorized TEST reader login is provisioned to the local process, set `P05_CA_TEST_READER` outside Git. The adapter validates the exact direct/pooler TEST identity and TLS, requires a restricted login with permission to assume the existing `dpg_catalog_ro` NOLOGIN role, validates its effective privileges and selects only from the public views in a read-only transaction. A failed validation returns unavailable. Without a connection, the default review mode shows separate M2 synthetic SKUs and Pilot50 acceptance facts. No role or grant creation is part of this task.

## M2.1 TEST sample via MCP

The [Owner-approved boundary](https://github.com/tranhuunguyenhuy-hue/dongphugia-web/issues/657#issuecomment-7456020458) permits a bounded developer read through the existing MCP. Execute the [sample query](../../tools/p05-m2/test-sample.sql) against TEST `uybumsnyqpwcidjxmfsv`, copy the single result object to a local JSON file outside Git, and use it for both the server and the browser check. The source is `public_card`, `public_option` and `public_code_lookup`. The sample reader validates the target receipt, field allowlist, unique expected SKU and Card mappings, exact lookup entries, held controls and shared media. An invalid sample produces the unavailable state. Each served sample shows the original capture time.

```sh
P05_CA_TEST_SAMPLE=/tmp/dpg-657-test-sample.json node tools/p05-m2/serve.mjs
# In another shell
P05_CA_TEST_SAMPLE=/tmp/dpg-657-test-sample.json P05_CHROMIUM=/usr/bin/chromium node tools/p05-m2/test-sample-browser.mjs
```

Project 06 R1 must prove the scoped runtime connection under the existing TEST-ref, TLS and read-only identity guards. Verify the effective projection grants, denied base access and writes, absent held codes and exact search/Listing/PDP integration before an applicable release. The developer MCP sample uses `postgres` in a read-only transaction and establishes the bounded local prototype result.

## M3 inputs

Use the M1 G7, R0–R8, B2/B3 and final design handoff gates. M3.1 needs targeted physical Safari/iOS/Android, IME, assistive tech, zoom, font/media/network and altered integrated paths. The inherited 132/132, 348/348 and 414/414 design/fixture reports retain their original scope. M3 awaits PM acceptance. Project 06, #654, #617 and #610 remain HOLD.
