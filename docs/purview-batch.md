# Purview worksheet batch — local shell

Ten browser-local System8 worksheets share `public/tools/purview-shared/common.mjs`, `app.mjs` and `style.css`. Each tool's `index.html` declares its fixed slug; the shared app imports only that slug's local `core.mjs` from an explicit ten-item allowlist. No query/hash selects code. Core algorithms, schemas, examples and semantic checks are owned separately.

## Input and validation

`parseStrict(text)` parses JSON without silently accepting duplicate keys (including escaped-equivalent keys). It rejects inputs over 1 MiB UTF-8, depths over 12, malformed tokens, unsafe integer values, nonfinite values and decoded C0/C1/DEL controls in any string or property name. Ordinary JSON whitespace outside strings is allowed. `validate(input, schema)` independently repeats global safety/bounds checks for direct JavaScript callers, then checks the declared schema before calculation. Dates declared with `format: date` must be exact valid Gregorian dates in 2000–2099; enum, anyOf, required fields, unknown fields, array bounds, string bounds/patterns and numeric bounds are enforced. Tool-specific uniqueness and relationships remain core responsibilities. There is no identifier repair or normalization.

Paste or import System8 worksheet JSON v1, not a native Microsoft export. The input help describes readable fields, types, enum choices and limits, with a synthetic example and an explicit input-schema download. Synthetic examples load only by user action. Invalid input stays in the editor; an invalid file does not replace existing editor text.

## Review and custody

Review is explicit. Editing, import selection, loading another example, clear or pagehide invalidates the previous packet and disables exports. A generation guard prevents a delayed file read or review from restoring stale results. Pagehide and BFCache restoration clear the editor/file/result state. Clear/reload/navigation cannot delete original files or prior downloads.

Summary fields use semantic definition lists. Evidence rows and every secondary finding/source table are readable, text-only, horizontally scrollable and paginated at 100 rows; nested values remain visible as text. Each table has a visible horizontal-scroll cue. Null is shown as unavailable/no supplied evidence. Empty collections do not imply tenant health. Reviewed input is available under its own disclosure.

No tenant access or modifications, permissions, sign-in, admin consent, APIs, analytics, remote fonts, dependencies, storage, service workers or content network calls are used. Static same-origin application assets are the only network loads. Supplied identifiers/references are inert text, not links or HTML. Hosting still receives ordinary asset request metadata. Source acquisition requires separate customer authorization. These worksheets establish neither effective tenant coverage nor compliance/legal/licensing conclusions.

## Exports

JSON includes the exact reviewed input, complete result (summary, all rows and details), tool slug, tool version 1.0.0, schema version 1, hard limits and tool limitations. Downloads cover all pages. They contain internal policy metadata and are not automatically anonymized or deleted.

CSV is a typed, reversible flattened evidence view with columns `recordType,path,value,valueType,csvProtected`. Paths are JSON Pointers (`~0` and `~1` escaping). Each container has its own array/object marker before children, so empty containers and numeric object keys are unambiguous. Scalar types distinguish null, booleans, numbers and strings. Values beginning with `=`, `+`, `-`, `@`, tab, CR or LF receive one leading apostrophe and `csvProtected=true`; removing exactly that recorded prefix recovers the original value. CSV quotes and embedded newlines are escaped. `recordType` identifies input, rows, summary, details or packet metadata. The browser suite reconstructs every downloaded CSV packet and compares it deeply to downloaded JSON for all ten tools on both viewport classes.

## Verification

Run from this repository:

```sh
node --test tests/purview-shared.test.mjs tests/purview-browser.test.mjs
node --test tests/purview-*.test.mjs
```

Browser origin defaults to `http://127.0.0.1:3391`; set `PURVIEW_ORIGIN` to test another serving origin. `PURVIEW_EVIDENCE_DIR` optionally selects an evidence directory; otherwise each run creates a timestamped internal `receipts/purview-batch-20261130/shell-browser-*` directory. `PLAYWRIGHT_MODULE` and `PLAYWRIGHT_EXECUTABLE` may override the installed dashboard Playwright/headless Chromium paths.

The source test package includes `tests/purview-fixtures.json`, containing only labelled synthetic examples, schemas and worksheet contracts; no private research receipt is needed to run the tests.

The shell tests exercised all ten tools at desktop 1440×1000 and mobile/touch-emulated 390×1000: empty initial state, explicit synthetic example, review, JSON/CSV/schema download/readback, edit invalidation, duplicate-key rejection, preserved editor, file import/review, clear, keyboard-visible focus including white focus on navy, no page overflow, mobile table scrolling, and absence of local/session storage, IndexedDB databases, caches, service workers, console output, page errors or non-static network requests. Scope Matrix additionally exercises inert HTML, CSV formula protection, 101-row pagination with complete export, delayed-file/edit and delayed-file/clear races, and navigation-state clearing on both viewports.

Incremental RED/GREEN logs are `receipts/purview-batch-20261130/shell-*.log`. The final combined run is `shell-21-final.log`: 114 passing, zero failing (including the separately owned core/integration suites). Final screenshots: `shell-browser-1796039840346/`, 20 captures. Desktop and mobile screenshots were visually inspected; table-scroll discoverability was improved and mobile confirmation inspected. These are local synthetic browser checks, not live deployment or real-tenant verification.

A first browser run exposed a harness mistake (waiting for a newline in compact imported JSON) and a Chromium `--single-process` crash across contexts; the test now waits on the actual loaded state and runs normal isolated browser contexts. A later failing navigation test drove pagehide/BFCache clearing. Separate failing tests drove typed/reversible CSV and shared C1-control rejection.

No core files, other builders' tests, archive/inventory, nginx, repository publication or deployment are part of the shared-shell ownership scope.
