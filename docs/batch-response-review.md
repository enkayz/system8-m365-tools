# Graph Batch Response Review

Version 1.0.0 · 30 November 2026 · System8

Match individual Microsoft Graph batch responses to their requests and inspect missing, failed and dependent results.

## Use

Open `/tools/batch-response-review/` from the static site. Paste the original request object and its corresponding response object, or open each UTF-8 JSON file separately. Choose **Review batch**, inspect any request and its declared ancestors, then explicitly download normalized JSON or protected CSV. Both exports include every request, regardless of the current selection. No example is automatically loaded.

Missing responses do not block review of the available evidence. Invalid input blocks review, preserves text and withdraws any prior results/downloads. Editing either input, opening/cancelling a file chooser, choosing another file or clearing cancels pending reads and invalidates old evidence. A read which finishes later cannot overwrite newer text. One file read is active at a time; choosing either file cancels any pending read on the other side.

Minimal illustrative shape, not production evidence:

```json
{"requests":[{"id":"a","method":"GET","url":"/me"}]}
```

```json
{"responses":[{"id":"a","status":200}]}
```

Optional request dependency: `"dependsOn":["a"]`. Optional response evidence: `"headers":{"Retry-After":"30"}` and a response-body `"@odata.nextLink"` marker. No other body/header values are retained.

## Accepted local subset

- Each input is at most **1 MiB UTF-8 (1,048,576 bytes)**. Files are checked before and after fatal UTF-8 decoding; a UTF-8 BOM is accepted. Pasted strings are measured as UTF-8 before JSON parsing.
- One request object with explicit `requests` array, **1–20 entries**, and one response object with explicit `responses` array, **0–20 entries**. No outer HTTP envelope. Top-level `error`, malformed JSON, missing/null collections or wrong collection types are rejected, never represented as a successful partial parse.
- IDs match `[A-Za-z0-9._-]{1,64}`. This is an explicit local subset, not a statement that Microsoft requires that exact alphabet. No trimming or repair. Correlation, uniqueness and dependency references are case-insensitive. Original request ID spelling/order are retained; responses may be reordered.
- Methods are exactly uppercase GET, HEAD, POST, PUT, PATCH, DELETE or OPTIONS.
- URL is a nonempty relative Graph resource of at most 2048 JavaScript string units, optionally starting with `/`. Reject schemes, double slash, backslash, fragment, C0/C1 controls and resource-path whitespace. Query spaces are accepted, matching Graph's documented query examples. Only the portion before the first `?` is retained for display/export. No request URL is clickable or sent.
- Optional `dependsOn` must be an array of at most 20 valid IDs, referencing other requests; duplicate case-insensitive dependencies, unknown IDs, self dependencies and cycles are rejected. Omitted dependencies mean no declared ancestors, not proof that no relationships exist.
- Response `status` must be an integer **200–599**. Duplicate, malformed or unknown response IDs are rejected. Missing response is `status: null`, never zero or success.
- Unknown fields are discarded. This is deliberately **not a full Graph request validator**: it does not validate method support, body/header requirements, scopes, resource semantics, endpoint versions or Graph execution compatibility. Declared DAG traversal is evidence review, not an executable order; Microsoft recommends fully serial or fully parallel batches.

JSON uses the platform JSON parser. Exact duplicate object-property names are resolved by that parser; this tool does not provide duplicate-property forensics or raw HTTP-header parsing. Supply the original client's unambiguous JSON representation.

## Reading the result

| Evidence | Interpretation |
|---|---|
| Missing response | Unavailable; obtain missing original-client evidence, do not infer success |
| 202 | Pending; not business completion |
| Other 2xx | Observed HTTP 2xx only, not completed business work or complete data |
| 401 | Sign-in / permission recovery in the original authorized client |
| 403 | Denied; review original identity, consent, policy and resource access, not an entitlement decision |
| 429 | Individually throttled; inspect Retry-After evidence and original client |
| 424 | Failed dependency; inspect declared ancestors and original evidence |
| Other statuses | HTTP failure / redirect requiring original-client review; no redirect is followed |

Every request's direct and transitive declared ancestors are listed in original request order, with their actual supplied status, directness and review flag. An ancestor with missing evidence, 202 or non-2xx needs review. A request with observed 2xx and unresolved ancestry has a **2xx with unresolved ancestry** concern without changing its observed status. No business, consent, entitlement, completion or retry-safety judgment is made. Every POST/PUT/PATCH/DELETE result warns that status alone never approves replay, including missing, pending and 2xx evidence.

### Retry-After and continuation

Only case-insensitive **response** header keys equal to `Retry-After` are examined. A single nonnegative decimal integer string (at most 64 digits), or nonnegative safe integer JSON number, becomes `{kind:"seconds",seconds:"…"}`. Leading zeroes in a string are preserved. This is supplied wait evidence, not a computed deadline or countdown. Missing evidence is `{kind:"absent"}`, not zero. HTTP dates, malformed values, unsupported header shape or multiple case-variant keys become `{kind:"original-client-review"}` without retaining the raw value. Review the original client; no retry strategy, automatic replay or executable code is generated.

`continuationPresent` is true only when the supplied response body is an object containing a nonempty string `@odata.nextLink`. The link and full body are discarded. False means no marker retained, not complete data. Omitted body is never completeness evidence. No pagination is followed.

## Exports and data custody

Normalized JSON includes tool/version, input counts, limitations and all rows. Each row contains only ID, method, path, observed status/outcome, fixed guidance, canonical declared dependencies, ancestor status evidence, fixed concerns, normalized Retry-After evidence and continuation flag.

CSV contains those same row fields; dependencies/ancestors/concerns/Retry-After are JSON text inside quoted cells. All cells are quoted, quotes doubled, records CRLF-separated; formula-like cells beginning with `=`, `+`, `-`, `@`, tab/newline/carriage return (including whitespace before formula prefixes) receive an apostrophe. Status null remains unavailable evidence, not zero. Spreadsheet interpretation varies; inspect as text before reuse. JSON provides the full normalized review including its limitations.

Request/response arbitrary fields, headers, bodies and queries are discarded, except the selected derived evidence above. **This is not full redaction. Paths, IDs and dependency metadata can contain internal identifiers.** Inputs remain visible in their textareas until clear/reload; exports contain internal metadata. No customer data belongs in source, tests or receipts. All fixtures and screenshots use synthetic data.

No authentication, shared identity, OAuth app, permissions, scopes, admin consent or license is needed for this local tool. Acquiring the original batch separately requires the user's own authorized client/identity and applicable Graph permissions/licensing; this tool grants none. No API calls, input-content network destinations, fetch, analytics, cookies, Web Storage, IndexedDB, service worker or runtime dependencies. Static hosting receives ordinary page/asset requests; intentionally opening documentation/source links navigates externally without adding input content.

Clear or reload discards page state, not originals or previous downloads; not secure heap erasure. Object URLs are revoked on invalidation and shortly after download. No tenant state changes and therefore no tenant rollback. No real-tenant verification is claimed or needed for local correlation. Publication/release review is separate.

## Code and tests

Pure ESM exports from `public/tools/batch-response-review/core.mjs`:

- `MAX_BYTES`
- `reviewBatch(requestText, responseText)` → normalized review or a bounded, non-echoing validation error
- `decodeFileBytes(arrayBufferOrUint8Array)` → UTF-8 string, fatal on invalid encoding/overflow
- `toCSV(normalizedReview)` → protected CRLF CSV (expects the normalized core output, not arbitrary raw objects)

Unit tests require Node's built-in runner; no packages are required for the core. Browser tests use the incumbent local Playwright installation and headless Chromium; override `PLAYWRIGHT_MODULE` / `PLAYWRIGHT_EXECUTABLE` if needed.

```sh
node --test tests/batch-response-review-core.test.mjs
# Serve public on 127.0.0.1:3381 before the browser suite.
BATCH_EVIDENCE_DIR="$PWD/receipts/2026-11-30/build-independent-unique" \
  node --test tests/batch-response-review*.test.mjs
```

`BATCH_TOOL_URL` defaults to `http://127.0.0.1:3381/tools/batch-response-review/`. `BATCH_EVIDENCE_DIR` must be fresh and absolute; evidence writes use exclusive flags for records to prevent silent reuse.

Incremental evidence is retained in `receipts/2026-11-30/build-01-*` through `build-07-*`: correlation; schema/identity/bounds; declared ancestry and status guidance; Retry-After/continuation/CSV/decoding; browser workflow; file races and narrow-table accessibility; Graph query compatibility and URL controls. Full final browser captures are in `build-06-green-evidence/build-ui-{1440,390,320}.png`. The early slice-02 green log preserves its initial test-prerequisite failure followed by the corrected passing run; no failing execution is hidden.

Browser coverage exercises keyboard skip/review, error focus, preserved text, all-row exports, inert malicious paths, missing/pending/denied states, files and invalid UTF-8, chooser cancellation, stale reads after cross-side edits/clear/replacement/cancel, object-URL revocation, no content requests/storage calls, actual keyboard table scrolling and document overflow at 320/390/1440. It does not claim a complete assistive-technology audit or native mobile-device testing.

## Visual system and release boundary

This route extends the incumbent `teams-attendance-segment` shell: Segoe/system typography, navy `#142c48` header, blue `#0759ac` primary/focus, `#f4f6f9` background, restrained white task surfaces, semantic labels/headings/table, white header focus and no remote assets. Two inputs become one column on narrow screens; only the table scrolls horizontally. Existing design/system files are unchanged. No shipping raster assets.

Independent exact-tree product/security/design review, archive integration, public-source publication and deployment belong to the coordinator. This builder does not approve or publish its own work.

## Primary references

Inspected from dated raw Microsoft captures under `receipts/2026-11-30/research/`:

- Microsoft Graph JSON batching: `https://learn.microsoft.com/en-us/graph/json-batching` — batch cap, case-insensitive IDs, unordered responses, individual status, dependsOn/424, sequential/parallel guidance and query-space example.
- Microsoft Graph throttling: `https://learn.microsoft.com/en-us/graph/throttling` — individual 429s inside batch 200 and per-response Retry-After.
- Microsoft SDK batching: `https://learn.microsoft.com/en-us/graph/sdks/batch-requests` — ID response correlation and pagination context. This tool processes only one supplied batch; it does not run an SDK or auto-split/send batches.
