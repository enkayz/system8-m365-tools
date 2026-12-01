# Room Turnaround Review

Version 1.0.0 · JSON schema version 1 · browser-local supplied-schedule review.

Inspect same-room meeting, setup and reset collisions in a custom CSV schedule. This is evidence about supplied occurrences, **not room availability, a booking action, or approval**. No Microsoft connection is made.

## Use

1. Paste CSV or choose a `.csv` file. The initial editor is empty. **Load synthetic example** is explicitly labelled; it is not a live schedule. **Download CSV template** supplies the header only.
2. Acknowledge that inputs are individually expanded active occurrences and that calendar completeness is unknown.
3. Select **Review schedule**. Inspect either meeting overlaps or buffer-only conflicts. Open each pair for its UTC intersection and phase-pair evidence; open **Normalized source rows** to inspect the original row references and expanded occupancy.
4. Download complete JSON or CSV explicitly, or select **Clear local data**.

Results are invalidated on edits, replacement/pending file reads and scope changes. Invalid files preserve the previous editor text but block review until the user edits, chooses another file or loads the synthetic example. Changing the acknowledgement does not revive rejected file input. Late reads cannot replace newer text, newer files, a loaded example or cleared inputs.

## Custom CSV contract

This is **not a native Outlook/Graph export**. Acquisition, filtering and reshaping of metadata require separate authorization. No subjects, attendees, bodies or credentials are requested.

```csv
Room,EventId,StartUtc,EndUtc,SetupMinutes,ResetMinutes
North,A,2026-12-01T09:00Z,2026-12-01T10:00Z,10,15
```

- Exact header, column names and order. UTF-8, at most 1,048,576 bytes; 1–500 data rows. Invalid UTF-8 files are rejected using fatal decoding. Pasted unpaired Unicode surrogates are rejected.
- LF or CRLF records, one optional initial BOM and one optional final newline. Blank data records and multiline fields are rejected. Standard double-quoted fields support commas and doubled quotes. No extra columns or quote repairs.
- Room and EventId: nonempty, maximum 128 UTF-16 code units each. Exact case-sensitive labels, without leading/trailing whitespace, Unicode controls, invisible format characters, or line/paragraph separators. No trim, case folding, mailbox resolution or token repair. Interior ordinary spaces are meaningful. Duplicate `(Room,EventId)` pairs reject the entire input; the same EventId in another exact room key is allowed.
- StartUtc and EndUtc: exact `YYYY-MM-DDTHH:mmZ`, valid calendar date and minute, years 2000–2099. End must be later than start; duration must not exceed seven days. UTC only; no timezone conversion or seconds/offset repair. Buffer-expanded occupied bounds may cross the input year limits.
- SetupMinutes and ResetMinutes: decimal integers 0–1440 inclusive. No signs, spaces, decimal points, exponent notation or leading zeros except `0`.

Errors identify the physical source row and invalid field without echoing private labels. Row 1 is the header. No partial report or export is produced after validation failure.

## Intersection semantics

Each row has three half-open phases:

- setup: `[StartUtc − SetupMinutes, StartUtc)`
- meeting: `[StartUtc, EndUtc)`
- reset: `[EndUtc, EndUtc + ResetMinutes)`

Every unordered pair in the **same exact room key** is considered, including nested and nonadjacent rows. Touching bounds and zero-length phases do not intersect. Output pair ordering follows source row ordering, not inferred chronological precedence: A is the lower source row, B the higher source row.

A pair is `meeting-overlap` if the meeting phases intersect; all other occupied intersections are `buffer-only`. Pair minutes equal the entire occupied intersection. Phase intersections list the positive-duration intersections between the two phase partitions, chronologically, with phase names, UTC bounds and minutes. Their minutes partition that pair’s intersection. **Do not sum pair minutes into room downtime:** three-way and nested collisions would double count.

Maximum accepted result: 10,000 pairs inclusive. A larger result fails closed in full, not as a truncated success. If splitting a schedule, prefer exact room partitions; period partitions need explicit boundary buffers and cannot establish complete cross-boundary coverage.

The interface shows at most 100 matching pairs per page and 100 source rows per page. All accepted pairs remain inspectable through pagination. Room/type filters affect only pair display. Export always contains the complete report.

## Exports

**JSON** has `tool: "room-turnaround-review"`, numeric `schemaVersion: 1`, string `toolVersion: "1.0.0"`, boolean `scopeAcknowledged: true`, a limitations string, and:

- `rows`: `sourceRow`, `room`, `eventId`, `startUtc`, `endUtc`, numeric `setupMinutes`/`resetMinutes`, `occupiedStartUtc`, `occupiedEndUtc`.
- `summary`: numeric row/room counts, `conflictPairs`, `meetingOverlapPairs`, `bufferOnlyPairs`. No room-downtime sum.
- `conflicts`: numeric `pairId`, exact `room`, numeric `aSourceRow`/`bSourceRow`, exact `aEventId`/`bEventId`, `kind`, UTC intersection bounds, numeric `minutes`, and `phases` with `aPhase`, `bPhase`, UTC bounds and numeric minutes.

**CSV** is a complete multi-record review handoff, not an input template. All cells are quoted, embedded quotes doubled, records CRLF-separated. `RecordType` is `metadata`, `summary`, `row`, `pair` or `phase`; schema/tool versions repeat on each record. Source records preserve normalized evidence. Pair and phase records retain complete references. Metadata records carry scope limitations; summary counts are in `Note` as JSON. Inapplicable columns are blank.

CSV string cells beginning with formula triggers (`=`, `+`, `-`, `@`) or apostrophes, including any preceding whitespace, receive a leading apostrophe. That changes the CSV representation intentionally; use JSON for exact machine-readable labels. Exports contain internal labels and UTC times: store and share them accordingly. No automatic export occurs.

## Permissions, custody and limitations

- Exact Microsoft permissions: **none**. No OAuth, Graph/API access, tenant credentials, admin consent, Microsoft license or paid service is required for local processing. Metadata acquisition is a separate authorized workflow.
- Browser memory only. No content upload, analytics, remote fonts, application network calls, cookies, local/session storage, IndexedDB, caches or service worker. The host receives ordinary static page/asset request metadata. The four public files are self-contained, dependency-free ESM assets once loaded; use a static HTTP server rather than `file:` module loading.
- Clear/reload discards current inputs/results and file selection, not original files or previously downloaded exports. Generation guards suppress stale asynchronous reads; this is not a promise of physical heap erasure or cancellation of an OS/browser read already underway. Browser extensions, hosting integrity and device security remain trust boundaries.
- No live room identity, recurrence expansion, cancellation/tentative inference, calendar completeness, cross-room staff/equipment analysis, booking enforcement, tenant writes or approval. There is no tenant rollback operation. Microsoft Bookings already offers before/after buffers; this tool does not replace them or reproduce Exchange acceptance policies.

## Local verification

From the repository root, with a modern Node runtime:

```sh
node --test tests/room-turnaround-core.test.mjs
python3 -m http.server 3392 --bind 127.0.0.1 --directory public
# In another shell; choose a fresh absolute output directory:
ROOM_TOOL_URL=http://127.0.0.1:3392/tools/room-turnaround-review/ \
ROOM_EVIDENCE_DIR="$PWD/receipts/room-local-check" \
node --test tests/room-turnaround-core.test.mjs tests/room-turnaround-browser.test.mjs
```

The browser harness requires both environment variables; it does not default to historical receipt paths or a private research fixture. Its environment uses Playwright from the sibling `/home/hermes/projects/system8-m365-dashboard/node_modules/playwright` and that project’s installed Chromium headless shell. No production dependency install is needed.

Core checks cover strict input bounds, duplicate/case-sensitive keys, quoted labels, invalid dates and Unicode, nested/nonadjacent conflicts, touching and buffer-only cases, exact cap acceptance/rejection, rollover bounds, formula-protected exports, and a deterministic minute-grid oracle exercising all nine phase combinations. Real Chromium checks cover 1440/390/320px, keyboard flow and horizontal table scrolling, file decoding and read races, template/download readback, result invalidation, filtering/pagination, malicious label rendering, dense-result failure, clear/reload and empty browser storage/network custody. Screenshots cover the empty and expanded-evidence states.

These are local synthetic-input checks, not real-tenant or live-calendar verification. Independent exact-tree review, archive integration and any publication belong to the coordinator; this document does not claim deployment or source publication.
