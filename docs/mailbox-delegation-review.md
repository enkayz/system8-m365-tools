# Mailbox Delegation Review

Version 1.0.0 — 2026-12-06. Static browser-local metadata review; no real-tenant verification.

Purpose: Review who can access or send as each mailbox in a supplied delegation list.

## Input contract

Custom reshaped UTF-8 CSV, not a native Exchange report/export. Header is exactly `Mailbox,Delegate,Permission`, in that order and case. 1–1,000 grant rows; exactly three fields each. A final LF/CRLF is allowed, extra blank rows are not. Strict quoted CSV, doubled quotes, UTF-8 BOM and CRLF supported. Malformed quoting, extra columns and bare CR outside quoted fields fail closed. Files are decoded with fatal UTF-8 validation; paste is measured by UTF-8 encoded byte length. Maximum 1,048,576 bytes including a supplied BOM.

Mailbox and Delegate use bare ASCII dot-atom email syntax, at most 254 characters, local part at most 64 and domain labels at most 63 characters with alphanumeric boundaries and optional internal hyphens. No whitespace, SMTP: prefix, display names, quoted local parts, domain literals or non-ASCII. Format is validated before the entire address is lowercased; no trimming or token repair. Permission is exactly `FullAccess`, `SendAs` or `SendOnBehalfOf` (case-sensitive). A duplicate normalized Mailbox/Delegate/Permission triple always rejects; the same pair with a different permission is allowed. No DNS, existence or account-status checks.

Two thresholds are entered beside the input (defaults 5, whole numbers 1–1,000; explicit invalid values including blank, fractional, zero, negative or over-range reject): flag a delegate whose distinct FullAccess mailboxes reach the threshold, and flag a mailbox whose distinct delegates reach the threshold.

Before Review the user must confirm the rows were reshaped to one row per grant with identities resolved to bare addresses and that results cover only the supplied rows. Native mailbox-permission reporting is split across separate cmdlets/properties in Exchange tooling, so reshaping remains the operator's job; this tool does not run cmdlets or read a tenant.

## Algorithm and output contract

Grants are sorted by mailbox, then delegate, then permission order FullAccess, SendAs, SendOnBehalfOf. Per-mailbox summaries give distinct delegates, grant counts and counts per permission. Per-delegate summaries give distinct mailboxes, the distinct mailboxes for each permission, and whether the delegate appears as a supplied mailbox.

Findings, in deterministic type order then mailbox/delegate:

- **SelfDelegation** — mailbox and delegate are the same address.
- **FullAccessAndSendAs** — one pair holds both FullAccess and SendAs. Accurate scope note: Full Access alone does not grant sending, so the combination means the pair can both open the mailbox and send as it; it is not labelled redundant. SendOnBehalfOf with FullAccess is not reported under this type.
- **WideFullAccessDelegate** — a delegate's distinct FullAccess mailbox count reaches the entered threshold.
- **WidelyDelegatedMailbox** — a mailbox's distinct delegate count reaches the entered threshold.
- **DelegateNotSuppliedMailbox** — a delegate has no supplied mailbox row. This describes input coverage only; it says nothing about whether such a mailbox exists.

Counts include totals and per-type finding counts (all five types present, zero when absent). Input order does not change output. The view shows at most 100 findings with a type filter; downloads always include every grant independent of the filter. JSON includes normalized input, thresholds, both summaries, findings and counts, carrying every finding object. CSV has one row per grant with pair permissions, mailbox distinct-delegate count, delegate FullAccess mailbox count, pair finding types, delegate finding types (WideFullAccessDelegate, DelegateNotSuppliedMailbox), mailbox finding types (WidelyDelegatedMailbox), and both entered threshold values on every row — so each finding type reachable in the view appears in the CSV on the relevant grant rows (delegate/mailbox findings repeat on every row for that delegate/mailbox). Formula-like cells beginning `= + - @ tab CR LF` receive an apostrophe before CSV quoting. Both exports include scope limitations.

## Custody and permissions

No sign-in, OAuth, admin consent, API, tenant role, license or privileged action is needed for this local operation. No live tenant/email/policy access or writes. No network APIs, analytics, cookies, local/session storage, IndexedDB, caches, service worker, external fonts or runtime dependencies. Static hosting still receives ordinary page/asset request metadata. Source opens only on explicit click.

Input, parsed data and results live in page memory. Select a file to load locally, then explicitly Review; never auto-review. Invalid file reads preserve prior text but withdraw previous results. A revision ticket prevents older asynchronous reads overwriting edited text, newer files, threshold edits or Clear. Every input, threshold or confirmation change, file replacement and Clear invalidates results and exports. Filters do not alter the reviewed dataset. Clear resets thresholds to the defaults of 5. Clear/reload discards page state, not original files or previous downloads. Exports contain internal addresses; handle accordingly. No tenant change occurs, so there is no tenant rollback.

## Limitations

Metadata review only, not a security, readiness or compliance verdict. Full Access lets a delegate open a mailbox but does not by itself allow sending as it; SendAs and SendOnBehalfOf are separate grants, and SendOnBehalfOf attribution was not checked against sent items. No live tenant, account enabled/disabled state, group or nested delegation, folder-level permissions, deny entries, inheritance, automapping, approvals, review history or actual-use evidence. Findings depend entirely on supplied completeness: an unsupplied mailbox or grant cannot be found. No real tenant verification claimed. Releases require independent exact-tree review and coordinator-owned integration/publication; the local tool has no deploy or tenant execution function.

## Local verification

```sh
node --test tests/delegation-core.test.mjs
DELEGATION_TOOL_URL=http://127.0.0.1:3398/tools/mailbox-delegation-review/ \
DELEGATION_EVIDENCE_DIR="$PWD/receipts/2026-12-06/build-final-browser" \
node --test tests/delegation-browser.test.mjs
```

Browser tests default to port 3398 and use the sibling programme's installed Playwright and Chromium paths; `PLAYWRIGHT_MODULE` / `PLAYWRIGHT_EXECUTABLE` override them. Evidence directory must be fresh and absolute (evidence writes are exclusive). Core tests use an existence assertion rather than an import error for the initial missing module RED. Incremental RED/GREEN logs: `receipts/2026-12-06/build-01-*`. Synthetic test inputs are isolated in tests, not preloaded in production. Captures cover real review, finding-type filter, threshold withdrawal, downloads, keyboard, desktop 1440 and mobile 390/320. Custody checks instrument network and storage APIs.

## Direction contract

Operate: extend the existing System8 Fluent/M365 shell, not a new visual identity. Navy header (#142c48), white header links/focus, blue actions (#0759ac), light task surfaces, Segoe UI/system stack. Primary viewport shows purpose, editable CSV with local file option and the two threshold fields with defaults. Nearby preparation help is progressive; scope confirmation precedes Review. Results lead with counts and precise findings, not a decorative graph or marketing. Native disclosure details preserve keyboard behavior.

## Changelog

- **1.0.0 — 2026-12-06:** strict one-row-per-grant CSV review, per-mailbox/per-delegate reach summaries, self/combined/wide/unsupplied findings with entered thresholds, full JSON/formula-protected CSV exports, local file race protection and responsive local-only UI.
