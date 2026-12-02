# Output contract for Codex enrichment proposals (`ca-handoff/1/proposal`)

Codex proposes; Claude (importer owner) decides. A proposal never changes the catalogue by itself: it is one JSON Lines record in a distinct branch or artifact area, validated by `node scripts/catalogue-alignment/handoff/validate-proposals.mjs --items items.jsonl --proposals <file>` (exit 0 = structurally valid; the validator never accepts a proposal). Example: [`examples/proposals.example.jsonl`](examples/proposals.example.jsonl), checked against [`examples/items.sample.jsonl`](examples/items.sample.jsonl) by `handoff.test.mjs`.

```json
{"schema":"ca-handoff/1/proposal","proposal_id":"EXAMPLE-0001","key":"TOTO|VN|MS885DW25#XW","field":"essential:rough_in","proposed_value":"305 (mm)","evidence":{"url":"https://vn.toto.com/ms885dw25/","doc_page":null,"quote":"Tâm xả 305 (mm)","retrieved_on":"2026-12-02"},"confidence":"high","status":"proposed","rationale":"EXAMPLE ONLY: …","source_authority":"manufacturer"}
```

| Property | Rule |
|---|---|
| `proposal_id` | unique within the file, 3–64 characters of `A-Za-z0-9._:-` |
| `key` | a stable key that exists in `items.jsonl`: option key for option-level fields, Card key for `display_name` and `type48`, either for `image` and `document` |
| `field` | exactly one of `essential:install_form|rough_in|seat_kind|mounting|water_type|shower_function`, `dimensions`, `spec_line`, `description`, `image`, `document`, `display_name`, `type48`. No price, code, brand, stock or status field, ever |
| `proposed_value` | the manufacturer's own wording (no unit or language normalisation: Claude normalises); `type48` must be one of the 48 ids; `image` = `{url, role: photo|option|technical}`; `document` = `{url, type}` with an `https` URL |
| `evidence` | `url` (`https`, the page or PDF that states the value), `doc_page` (PDF page number or `null`), `quote` (3–240 characters copied from the source; required for every text field), `retrieved_on` (`YYYY-MM-DD`) |
| `confidence` | `high` only when the proposed value appears verbatim in `quote`; otherwise `medium` or `low`. Nothing is inferred from a similar item, a series or another finish |
| `status` | always `proposed` |
| `source_authority` | `manufacturer` · `dpg_existing` · `other_public` (a third-party seller page is never `manufacturer`) |
| `rationale` | at most 300 characters |

One proposal per (`key`, `field`) in a file. Priorities: work the `enrich` blockers of `quality-queue.jsonl` first; `identity`, `decision` and `review` items are listed for context and are resolved by the importer owner, the PM or the D12 exception process. Out of scope for proposals: anything that bypasses an identity conflict, claims manufacturer verification (CA-D12), copies a different finish or configuration, or needs a new service, credential or spend.

Acceptance: Claude re-validates the quote against the source, records PASS/FAIL per proposal and applies accepted values through an importer batch (reversible by batch rollback). Rejected proposals keep their reason in the batch record.
