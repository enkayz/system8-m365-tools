# Teams Attendance Segment Review

Version 1.0.0 · 29 November 2026 · local implementation; not publication evidence.

Review connection time and uncovered spans for a selected segment of a supplied Teams attendance report.

## Run and use

Serve the project’s `public` directory as static files, then open `/tools/teams-attendance-segment/`. Paste JSON or open a local UTF-8 JSON file, optionally enter both UTC segment bounds, confirm the supplied-evidence and record-label limits, and choose **Review segment**. Blank segment bounds use the whole supplied report. Select any source record to inspect its evidence and supporting spans. Download full JSON or a CSV summary explicitly; both contain all records. Clear returns the tool to an empty task.

No runtime dependencies, tenant sign-in, scopes, consent or license are needed by this tool. No Graph calls are made. Acquiring the report is separate authorized work and can require `OnlineMeetingArtifact.Read.All`, organizer access and tenant policy. This implementation has not been tested against a real tenant.

Official acquisition reference: https://learn.microsoft.com/en-us/graph/api/meetingattendancereport-get?view=graph-rest-1.0

Source destination: https://github.com/enkayz/system8-m365-tools/tree/main/public/tools/teams-attendance-segment

The source destination is the intended repository path, not proof that this uncommitted implementation has been published there.

## Input contract

- One expanded Graph `meetingAttendanceReport` object, not Teams CSV, Graph error or collection envelope.
- Required exact UTC `meetingStartDateTime` and `meetingEndDateTime`; explicit nonempty `attendanceRecords` array, 1–500 records. Report duration must be positive and no more than seven elapsed days.
- At most 1,048,576 UTF-8 bytes per pasted input or file and 10,000 source intervals total. Files are bounded before reading and decoded with fatal UTF-8 validation. A UTF-8 BOM is supported.
- Exact timestamps: years 2000–2099, real calendar dates, uppercase `T` and `Z`, seconds required, optional fraction of 1–7 digits. No offsets, whitespace repair, calendar rollover or silent rounding.
- Each record needs an explicit `attendanceIntervals` array. Missing/null collections, report `@odata.nextLink`, `attendanceRecords@odata.nextLink` or per-record `attendanceIntervals@odata.nextLink` are rejected, including markers whose value is null.
- No record ID is required. The one-based source record number is the identity, never a unique-human assertion. Equal names or IDs do not merge records. `totalParticipantCount` is not required or used as a matching-count test.
- `identity.displayName` is optional. Only string labels are retained: control/directional-format characters are removed, surrounding whitespace is trimmed, and labels are capped at 200 Unicode code points. Labels render as text, not HTML. Other identity fields, emails, IDs, engagement fields, totals and unknown properties do not enter normalized output.
- An empty interval array, or any missing/null join or leave endpoint, makes the whole record unavailable. No duration or gap metrics are returned for it. All other endpoints and intervals are still validated; unavailable evidence cannot conceal a malformed timestamp or reversed known interval.
- A malformed typed timestamp or leave before join rejects the entire review with safe record/interval indices, never raw source contents. Equal join/leave endpoints are accepted as zero length, adding no connected time.
- Segment bounds are plain text for seven-digit precision. Enter both or neither; require a positive segment inside the report, at most seven elapsed days.

The inline example is illustrative and collapsible. The live page starts empty and has no sample-loading action or fake production fixture.

## Calculations and output

`core.mjs` exports `review(text, segmentStart = '', segmentEnd = '')`, `exportJSON(result)` and `exportCSV(result)`. Production has no imports except local ESM.

Arithmetic uses BigInt 100ns ticks. Timestamp normalization trims insignificant fractional zeros without changing the represented instant. Duration fields are exact decimal **strings**, including integer seconds; no BigInt is passed to JSON.stringify and no fractional precision is rounded away.

The result allowlists `version`, the evidence limitation text, `report`, `segment` and `rows`. Report and segment each contain normalized `start`, `end` and `seconds`.

Each available row contains:

- `recordNumber`, `displayName`, `status: "available"`.
- `connectedSeconds`: duration of the union of segment-clipped intervals. Touching spans unite.
- `uncoveredSeconds` and `uncoveredSpans`: segment duration minus connected duration, with exact beginning, interior and end gaps.
- `overlapExcessSeconds`: sum of positive clipped source durations minus union duration, not an engagement or identity measure.
- `sourceIntervalCount`: all supplied source intervals, including zero-length intervals.
- `clippedIntervalCount`: positive-duration intersections only.
- `outsideSegmentIntervalCount`: intervals ending at/before segment start or starting at/after segment end. A zero-length interval inside the segment is neither positive-clipped nor outside. These counts therefore need not partition source count.
- `outsideReportIntervalCount`: original intervals with an endpoint outside supplied report bounds. The originals are disclosed, not silently treated as in-report.
- `originalSpans` with one-based `intervalNumber`, original normalized bounds, exact seconds and `outsideReport`; `clippedSpans` retaining interval numbers; `unionSpans`; and `uncoveredSpans`. Derived spans carry normalized bounds and exact seconds.

Unavailable rows carry identity, `status: "unavailable"`, a fixed safe `reason`, source count and normalized `originalSpans` with null unknown endpoints. Known out-of-report endpoints remain marked. They have **no** connected/uncovered/excess metric or gap/union verdict. A valid known record whose intervals are all outside the segment instead has connected `"0"` and a full-segment uncovered span.

The table shows at most 100 records. The record selector includes all records, with up to 100 spans visible per supporting list. JSON exports every record and every supporting span. CSV exports all records with summary metrics, source/clipped/outside counts and selected segment bounds; unavailable duration metrics are blank. CSV cells are quoted and escaped; cells beginning with formula indicators after whitespace are apostrophe-prefixed. JSON preserves sanitized labels without spreadsheet alteration.

No percentages, thresholds, pass/fail, compliance, engagement or roster-absence verdicts. Uncovered spans are not automatically called disconnects. Policies, opt-out, breakout omissions and supplied report gaps constrain evidence; completeness confirmation is not tenant verification.

## Custody and invalidation

No upload, storage, analytics, cookies, remote fonts, runtime external dependencies or content network APIs. CSP additionally denies connection APIs. Static hosting receives ordinary page/asset request metadata. Deliberately opened documentation and source links navigate to Microsoft and GitHub without source content in their URLs and with no referrer.

Every input edit, segment edit, confirmation change, file-picker opening/change/cancellation and Clear invalidates results, empties rendered details, disables export and revokes outstanding download object URLs. File reads use a monotonically increasing generation; stale successes or failures cannot overwrite newer input, replacements, cancellation or Clear. The explicit cancel action ignores pending read completion; it does not claim to erase an underlying browser read. Failed/cancelled reads retain prior text. Successful file replacement requires confirmation again. Downloads are explicit and their URLs are revoked after use, on invalidation and on pagehide.

Clear/reload removes this page’s current input and results, not prior downloads or source files. No secure heap-erasure assertion. Exports contain labels and internal timings and need internal handling. No tenant changes occur, so there is no tenant rollback.

## Direction contract (development only)

- **THESIS:** Operate: supply one Graph report, select one agenda segment and inspect exact connection evidence. The task, not a promotional introduction, leads.
- **OWN-WORLD:** Inherit System8’s pinned Fluent/M365 navy header, blue actions, pale work surface, bordered white sections and Segoe UI/system fonts. No visual tournament or brand replacement.
- **STORY:** Understand the expanded-JSON prerequisite, provide evidence, choose bounds, confirm limits, review records separately and export deliberately.
- **FIRST VIEWPORT:** Compact navy navigation, purpose and local-custody line, followed immediately by file/paste input and its limits. Segment controls follow in the same task section; results expose a summary table and selected-record evidence rather than a JSON wall.
- **FORM:** Precisely specified code-led Operate extension of the incumbent tool shell; no concept-seed assignment applies to this pinned direction.
- **FINISH:** Builder verification covers the local artifact and documents its limits. Independent exact-tree acceptance and publication remain the coordinator’s gates, not self-certified by this builder.

## Verification

From `/home/hermes/projects/system8-m365-daily-tools` with a static preview serving `public`:

```sh
ATTENDANCE_TOOL_URL=http://127.0.0.1:3381/tools/teams-attendance-segment/ \
ATTENDANCE_EVIDENCE_DIR=/absolute/fresh/path \
node --test tests/attendance-*.test.mjs
```

Browser tests use the installed Playwright and Chromium paths from the forwarding tool harness. Override `PLAYWRIGHT_MODULE` / `PLAYWRIGHT_EXECUTABLE` if needed. `ATTENDANCE_EVIDENCE_DIR` must be fresh: evidence writes use `wx` to avoid replacing prior captures. The default `ATTENDANCE_TOOL_URL` is the coordinator preview on port 3380; this build used an isolated server on 3381 and stops it at handoff.

Coverage: exact timestamp/calendar validation; byte/record/interval bounds; required completeness; every fractional width; seven days plus one tick; 200 seeded independent discrete-coverage oracle cases; union and overlap excess; boundary gaps; zero-length and known-zero vs unavailable; no record merging; metadata discard; CSV guards; actual local file import and malformed UTF-8; stale reads, file replacement, errors, chooser/cancel/Clear; selected-record details; download readback for all 500 records; input invalidation and URL revocation; keyboard/header focus; 1440/390/320 layouts; browser network, storage and CSP checks.

RED→GREEN tracer logs and actual command output are under `receipts/2026-11-29/build-*`. Additional edge verification initially found a test expectation comparing padded vs canonical equivalent timestamp spelling; the oracle was corrected to compare endpoint ticks, with no production change.

## Changelog

- 29 November 2026 — 1.0.0: local segment connection review, exact uncovered spans, supporting intervals and JSON / CSV summary export. No deployment, publication, commit, schedule or real-tenant verification in this build task.
