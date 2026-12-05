# CSV Choice Remap

Local preparation of one text/single-choice CSV column for a Lists or Excel review handoff. It does not connect to Microsoft 365, verify configured choices, approve a mapping, import records, or change a tenant.

## Use

1. Paste a CSV or choose a UTF-8 `.csv` file, then select **Read columns**. The initial page is empty; **Load synthetic example** is an explicit fixture action.
2. Choose one column. Every distinct exact source string needs an explicit **Keep exact value**, **Map to target**, or **Set blank** decision. No automatic Keep, trimming, case folding, delimiter inference, or type inference occurs. Empty and whitespace-only strings are separate values.
3. Review row changes. Mappings are simultaneous: A→B and B→C make original A become B, not C. All other cell strings and row order remain unchanged. Source record numbers include the header as 1 and count CSV records, not physical lines.
4. Review and acknowledge any many-to-one merge groups. Download the complete handoff JSON and/or protected audit CSV. Each contains all rows regardless of the 50-row evidence page shown.
5. Resume an unchanged handoff JSON through **Resume a saved handoff**. Source and results are strictly revalidated. Re-review and re-acknowledge merges before another download.

Tables scroll horizontally on narrow screens. Scroll the mapping table to reach the target inputs and the row table to inspect after-values. Clear removes page-held source, decisions, results, file selections and derived text; it does not delete original files or previous downloads. Reload also discards this memory-only session.

### Exact line breaks

File imports retain the original decoded CSV text, including BOM, CR/CRLF inside quoted fields and other permitted whitespace, separately from the textarea's normalized display. Downloads and resume use that retained source. Pasted or manually edited textarea content follows the browser's newline normalization. Use file import when embedded CR/CRLF must remain exact. Editing the source replaces the input dataset and invalidates all mappings/review.

## Accepted input and limits

- Nonempty UTF-8, comma-delimited rectangular CSV, at most 1 MiB (1,048,576 UTF-8 bytes).
- 1–2,000 data records; 1–50 columns; unique nonblank headers. Header strings remain exact. A whitespace-only header is rejected.
- RFC4180-style quoted fields, doubled quotes, embedded commas/newlines, BOM and CRLF. Unexpected/unclosed quotes and ragged records are rejected. One final record terminator does not add a record.
- At most 100 distinct exact strings in the selected column. Selection of a different column clears all decisions.
- Every cell, header and mapping target at most 2,000 UTF-16 code units. NUL, C0/C1 controls other than tab/CR/LF, DEL and malformed Unicode surrogates are rejected.
- Each generated output and resumed JSON at most 12 MiB (12,582,912 UTF-8 bytes). Oversize output throws before creating a download; it is never truncated. Reduce input rows or target length and review again.
- File extensions `.csv` and `.json` are required for the corresponding file inputs. Invalid UTF-8 fails closed. Import errors preserve previous CSV text but invalidate derived results. Read the preserved text again, choose a corrected file, or paste a replacement to recover.
- Async file reads use a generation token: Clear, source edits, examples and later imports invalidate pending reads and their eventual errors. An old read cannot repopulate or overwrite a newer source.

## Download formats

### Handoff JSON — lossless and resumable

Exact top-level fields: `tool`, `version`, `schema`, `sourceCSV`, `column`, `decisions`, `mergeAcknowledged`, `results`. Tool `csv-choice-remap`, version `1.0.0`, schema `1`.

`sourceCSV` is the complete supplied source; decisions contain only `source`, `action`, `target`; results contain only `rows`, `changed`, `merges`. Every source is covered exactly once. Keep targets must equal source; blank targets must be empty; map targets must be nonempty. Column is a valid integer index. Resume reparses source, revalidates all constraints and decisions, recomputes rows/merges/counts and compares with the saved results. Unknown fields/structures, unsupported versions, unacknowledged merges and inconsistent results are rejected rather than passed through. This is validation, not a signature or tamper-proof approval record: a consistently edited source/mapping/results packet can represent a new valid handoff.

### Protected audit CSV — review only

Columns: `Source record`, `Column`, `Before`, `After`, `Changed`, followed by `Original: <header>` for every source column. Every record is included. Original cells plus the selected-column after-value represent the full row-level change evidence. All cells are quoted and embedded quotes doubled; record separators are CRLF.

Formula-like cells with optional leading whitespace before `=`, `+`, `-` or `@`, and cells beginning tab/CR/LF, receive an apostrophe prefix. Protection intentionally changes their audit representation; JSON remains exact. Do not remove protection or treat this as a native Lists/Excel import file. No raw transformed CSV is offered. No live Excel formula-execution or tenant import verification is claimed.

## Permissions and custody

No account, Microsoft API, admin consent, extra licence, browser storage, third-party runtime, analytics or content network destinations. Only same-origin static assets are requested; hosting still receives ordinary page/asset metadata. Source acquisition needs separate authorization. All original supplied data may appear in downloads: handle them as internal. No tenant changes are made, and no tenant rollback exists.

CSP restricts scripts/styles to self and denies connections, images, fonts, objects, form submission and base changes. Dynamic text is assigned through `textContent`; no supplied markup is parsed. Object URLs are created only after explicit download clicks and are revoked.

## Standalone verification

From the release tree (or adjust test path when running from its parent):

```sh
node --test --test-reporter=tap tests/csv-choice-remap-core.test.mjs
CSV_CHOICE_TOOL_URL=http://127.0.0.1:3398/tools/csv-choice-remap/ \
CSV_CHOICE_EVIDENCE_DIR=/absolute/path/to/evidence \
node --test --test-reporter=tap tests/csv-choice-remap-browser.test.mjs
```

Serve `public/` with an ordinary loopback static server. Browser tests reuse the installed Playwright import pattern in incumbent tests; `PLAYWRIGHT_MODULE` and `PLAYWRIGHT_EXECUTABLE` can override the installed module/browser paths. No shared or historical date-pinned operations runner is used.

Core tests cover exact RFC-style parsing; malformed/oversize inputs; controls; explicit decisions and blank/whitespace distinctions; noncascading remap and unchanged cells; merges; formula-protected complete audit; strict lossless resume; unknown/malicious fields and output growth. Chromium tests exercise blank/error states, explicit example, full 320/390/1440 workflows, keyboard skip/focus, real downloads/readbacks, pagination-independent completeness, horizontal wheel scrolling, back/edit invalidation, clear, strict real file import/resume, embedded CRLF retention and controlled delayed-read races. Evidence uses synthetic data only. Independent exact-tree review and any publication are coordinator responsibilities, not implied by these tests.
