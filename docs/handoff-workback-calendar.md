# Handoff Workback Calendar 1.0.0

Plan sequential handoffs backwards from a deadline using each stage’s working days.

## Run locally

No build step, packages or runtime dependencies. Serve the repository's `public/` directory with a static HTTP server, for example:

```sh
python3 -m http.server 8973 --bind 127.0.0.1 --directory public
```

Open `http://127.0.0.1:8973/tools/handoff-workback-calendar/`. Use localhost or HTTPS: creation of export IDs uses the browser's secure-context `crypto.randomUUID()`. JavaScript, ES modules, Blob downloads, TextEncoder and modern Unicode regular expressions are required. Do not open the HTML directly with `file:`. Keep the four assets together: `index.html`, `style.css`, `core.mjs`, `app.mjs`. No server-side code or tenant setup is needed.

## Use

1. Enter the project title and required date. The initial form has no invented project or deadline; one empty stage defaults to one working day and Monday–Friday.
2. Enter stages in chronological execution order. Each stage has a label, an integer allocation of working days, its own working weekdays and optional closure dates. Add/remove stages or use **Move earlier / Move later**; these move the entire stage, including its calendar.
3. Select **Review workback**. Inspect every stage's first/last counted date, boundary and counted/skipped audit. No availability, compliance, capacity or approval verdict is produced.
4. Download the complete custom JSON or typed CSV if needed. At the calendar decision point, confirm that you will test the file in a separate Outlook calendar, then explicitly download `.ics`. Nothing downloads automatically. Every input edit, add, remove, reorder, example load or Clear immediately discards the prior result and disables downloads. A new review also resets the calendar confirmation.

**Load labelled example** is the only populated demonstration. It explicitly identifies a synthetic example. Clear/reload does not delete original files, existing downloads or imported calendar entries.

## Exact input rules

- Project title and each stage label: 1–80 UTF-16 code units. Leading/trailing whitespace, Unicode control (`Cc`), invisible format (`Cf`) and unpaired surrogate (`Cs`) characters are rejected, not repaired. HTML-like text is ordinary data, rendered with textContent.
- Required date: exactly `YYYY-MM-DD`, real Gregorian date, years 2000–2099. No date-time, locale form, single-digit month/day or surrounding spaces. The text input deliberately avoids browser date-picker normalization.
- 1–10 stages. Each stage: integer 1–30 working days, total at most 300. Decimal/exponent forms, signs, spaces and leading zeros are rejected. The UI bounds this field to 16 characters so a malformed token such as `300` can be rejected rather than truncated into the valid value `30`. The required-date field is bounded to 32 characters for the same reason: suffixes and spaces remain visible and invalid instead of being truncated into valid dates.
- Working weekdays: choose at least one. Core uses unique integer values `0` (Sunday) through `6` (Saturday). Saturday and Sunday can be working days.
- Closures: empty string for none, otherwise one exact valid date per line, at most 300 entries / 3,299 accepted characters per stage. The textarea permits up to 4,096 characters to preserve and reject oversized pastes rather than truncate them into valid calendars. No blank line or trailing newline; no spaces around dates. Duplicate entries count toward the limit but exclude the date once. The reviewed representation deduplicates and sorts valid closures. Out-of-window closures are retained as entered exclusions but affect only dates the stage actually searches. Native textarea line-ending handling uses LF separators; date tokens themselves are never trimmed or repaired.
- The complete chain may inspect at most 3,660 calendar dates, globally across all stages. It must not underflow 2000-01-01. Exceeding either limit blocks the whole result with a local error; no partial schedule or truncated audit is exported. The maximum 300-day total follows from 10 stages × 30 days and is also checked explicitly.

Invalid inputs are preserved. Review displays a useful local error, marks and focuses the relevant control, and opens a closure disclosure if its field is invalid.

## Calculation contract

The final stage walks backwards starting on the day **before** the required date. Its own weekday set and closures determine which dates count. Earlier stages start their backward walk on the day **before the next stage's first counted date**. Thus every counted date of a stage is strictly earlier than every counted date of its successor. The required date and each next-stage boundary are not counted for that stage.

Every inspected date from the exclusive boundary backwards through the first counted date is retained. The output sorts stages and each stage's counted dates/audit chronologically. Both reasons are retained if a date is simultaneously a non-working weekday and a closure. Skips after the last counted date but before the boundary remain in the audit. Closure days and weekdays are stage-specific, not shared holidays. Date-only Gregorian arithmetic uses UTC internally to avoid daylight-saving offsets; no user hours or timezone is inferred or exported.

No parallel work, task links, working hours, capacity, staffing, live Planner, tenant reads/writes, recurrence or unentered holidays are supported. These are planning notes, not bookings or an assurance of delivery.

## Module interface and review shape

`core.mjs` exports:

- `PlanError`: local validation exception with `name`, `message`, and DOM-compatible `field` identifier.
- `reviewPlan({title, deadline, stages})`: validates raw input and returns `{schemaVersion:1, toolVersion:'1.0.0', title, deadline, start, stages}`. Each raw stage has `{label, days, weekdays, closures}` with closures as the multiline string. Days may be an exact integer string or a number.
- Each reviewed stage has `{label, days, weekdays, closures, boundary, start, end, counted, audit}`; reviewed closures are a sorted distinct array, days a number. Audit entries are `{date, counted, reasons}`. Reasons are `non-working weekday` and/or `closure`; counted dates have an empty reasons array. Unknown input properties are discarded.
- `toJSON(plan)`: pretty JSON with trailing LF, complete reviewed plan. The UI additionally includes `calendarIdentity:{id,stamp}` so the full packet retains the reviewed export identity.
- `toCSV(plan)`: quoted UTF-8-compatible CSV with CRLF, 14 fixed columns and no BOM. Rows are typed `plan`, `stage`, and `date`; date rows contain the entire audit, not counted dates alone. Weekdays and closures are JSON arrays in CSV cells. StageOrder is one-based. Plan-row Date is the overall start; stage-row Date/Disposition/Reasons are blank. ToolVersion and SchemaVersion are repeated in every record. All fields are quoted; embedded quotes are doubled. Text starting `=`, `+`, `-`, `@`, tab, CR or LF gets a leading apostrophe. JSON preserves exact labels; formula protection is not a guarantee for every spreadsheet application's later transformations.
- `toICS(plan, {id,stamp})`: serializes reviewed plans only. `id` is a UUID and `stamp` a UTC basic-format DTSTAMP. UI creates a fresh UUID/timestamp on each successful review, stable across repeated downloads of that reviewed result. Serializers accept only trusted `reviewPlan` outputs and the UI-generated identity; no external plan import exists.

CSV columns: `RecordType, Project, Deadline, StageOrder, Stage, WorkingDays, Weekdays, Closures, Boundary, Date, Disposition, Reasons, ToolVersion, SchemaVersion`.

These JSON/CSV formats are review packets, not native Planner or Outlook export/import formats. There is no file import or storage/recovery mechanism.

## Calendar file and Outlook limitation

The `.ics` file uses RFC 5545 VCALENDAR VERSION 2.0, PRODID, CALSCALE and a distinct VEVENT per **counted** working date. Events have UID, DTSTAMP, DATE DTSTART, exclusive next-date DATE DTEND, escaped SUMMARY/DESCRIPTION and `TRANSP:TRANSPARENT`. Line endings are CRLF and lines fold at no more than 75 UTF-8 octets without splitting a code point. No deadline event, METHOD, invitations, attendees, organizer, alarms or live calendar operations are emitted.

Calendar IDs stay stable for repeated downloads within the same reviewed plan. A fresh review creates new IDs. Repeated imports may duplicate notes even with unchanged IDs; idempotent import is not promised. The calendar-confirmation checkbox is required for the ICS download only; complete JSON/CSV are available after review. This confirms a future separate-calendar test, not that an import was tested or approved.

**Outlook import has not been tested.** In the Outlook client/version you use, create or select a separate disposable test calendar and follow that client's calendar-file import procedure. Verify every date, all-day duration, free status, text and destination before adopting a plan. If the client cannot isolate the destination, stop rather than import into a production calendar. Client-specific import controls and licensing are outside this local tool. No claim of a verified native import workflow is made.

There is no automatic rollback. Remove identified test notes or the separate disposable test calendar yourself after checking it contains no unrelated content. Do not delete an existing calendar to undo an import. Clear/reload only discards local page data; it cannot remove downloaded files or calendar notes.

## Permissions and custody

Exact permissions: **none**. No sign-in, OAuth, Graph, API, consent, tenant credentials or additional license is needed for local calculation. No tenant integration is implemented. Inputs/results are browser-memory only: no browser storage, analytics, content uploads or content network destinations. Static hosting receives ordinary page/asset request metadata. The page CSP denies network connections and form submission. The only required static assets are this page, CSS and two modules. Source and All tools links navigate only when selected.

Downloads contain the project title, stage labels, dates and calendar assumptions. Handle them according to your own information policy. Clearing/reloading is not file deletion, secure erasure, cancellation or calendar rollback. No real-tenant or Outlook-import verification is claimed.

## Tests

Node 22+:

```sh
node --test tests/handoff-core.test.mjs tests/handoff-security.test.mjs
```

Browser tests use Playwright only as test tooling, not as a product dependency. From a public checkout install Playwright and its Chromium in your test environment, or point to an existing installation. Serve `public/` as above. Set a **fresh, nonexistent, absolute** evidence directory; the harness refuses to reuse a directory.

```sh
HANDOFF_TOOL_URL=http://127.0.0.1:8973/tools/handoff-workback-calendar/ \
HANDOFF_EVIDENCE_DIR="$(pwd)/handoff-browser-evidence-new" \
PLAYWRIGHT_MODULE=/absolute/path/to/node_modules/playwright/index.js \
node --test tests/handoff-browser.test.mjs
```

`PLAYWRIGHT_EXECUTABLE` optionally selects a Chromium binary. If PLAYWRIGHT_MODULE is explicitly set, Playwright's own browser lookup is the default; otherwise the harness first tries the locally installed `playwright` package and then the original builder's existing installation. Tests do not depend on private research, receipts or credentials. On the original builder machine the preinstalled module/executable fallbacks allow running without new installs.

Coverage includes incremental scheduling/export/editor/confirmation vertical slices; malformed dates, bounds, underflow, global search exhaustion, per-stage skips, deterministic independent calendar oracle, independent quoted-CSV and ICS parsing/UTF-8 roundtrip, escaping and formula protection; browser edit invalidation, reorder/remove, keyboard focus and horizontal audit scrolling, no automatic downloads, malicious labels, local custody, and 320/390/1440 layouts. Tests generate labelled synthetic input only.

## Release boundary

This is a local implementation handoff, not publication. The coordinator owns exact-tree freeze, independent review, archive integration, source publication and deployment. No archive, inventory, queue, nginx, schedule, GitHub or other tool changes are part of this build.
