# Site Estate Scanner — JS engine and Python WASM engine

Version 1.0.0 · On-demand batch 7 December 2026 (separate from the daily
programme; parent release daily-2026-12-07) · Browser-local, no sign-in required.

Scan a supplied SharePoint site inventory and get the riskiest sites first,
in remediation order. Two engines implement the identical contract:

- `site-estate-scanner/` — JavaScript engine, no extra permissions or CSP change.
- `site-estate-scanner-wasm/` — Python engine: `scanner.py` (stdlib-only,
  source at `python/scanner.py`) executed in the browser by vendored
  Pyodide 0.27.7 WebAssembly. The CSV is parsed and scored on the client
  device; nothing is uploaded. See `docs/pyodide-vendor-notice.md`.

## Input

Custom reshaped UTF-8 CSV (not a native SharePoint or Graph report), at most
1 MiB and 1–1,000 rows, with the exact header:

`SiteId,SiteUrl,Title,Owner,OwnerStatus,OwnerCount,LastActivity,Privacy,ExternalSharing,SensitivityLabel,MemberCount`

- `Owner` — bare ASCII email or blank (blank = ownerless, OwnerCount 0,
  OwnerStatus unknown). A supplied owner needs OwnerCount at least 1.
- `OwnerStatus` — exactly `active`, `disabled`, `left` or `unknown`.
- `LastActivity` — a real `YYYY-MM-DD` date or the literal `Unknown`.
  Dates after the review date are rejected.
- `Privacy` — `private`, `public` or `unknown`.
- `ExternalSharing` — `allowed`, `blocked` or `unknown`.
- `SensitivityLabel` — a label name, or exactly `none` / `unknown`
  (those tokens are reserved and lower-case only).
- `SiteId`/`SiteUrl` unique; counts are whole numbers.

CSV quoting, a BOM and CRLF line endings are supported. Duplicate IDs/URLs,
extra columns, blank rows, bare-CR endings and misplaced quotes are rejected
identically in both engines.

## Options

- `reviewDate` (required) — the date activity is assessed against.
- `staleDays` — default 365 (1–3,650): flag inactivity beyond this.
- `largeMemberThreshold` — default 500 (1–100,000): flag membership at or over.
- `ownerSiteThreshold` — default 20 (2–1,000): flag a primary owner listed
  on at least this many supplied sites.

## Findings

`PublicExternalSite`, `OwnerlessSite`, `DepartedOwnerSite`,
`ExternalSharingAllowed`, `PublicSite`, `StaleSite`, `UnlabelledSite`,
`LargeMembershipSite`, `SingleOwnerSite`, `OwnerStatusUnknown`,
`ActivityUnknown`, `LabelUnknown`, `PrivacyUnknown`,
`ExternalSharingUnknown`, `OwnerWithManySites`.
Unknown means the supplied data did not say — never treated as clean.

Queue order: highest-urgency finding rank first, then oldest dated activity,
then larger membership, then SiteUrl/SiteId. Sites with no findings are last
and still exported.

## Outputs

- JSON: every normalized input row, the full queue, every finding, owner
  summaries, counts by finding type, options used and the limitation.
- CSV (formula-protected): every site in queue order with days inactive,
  top finding, all finding types (including owner-level), the review date,
  all three thresholds and the limitation.

Downloads are explicit user actions. Nothing is uploaded or stored; clearing
or reloading discards page memory only.

## Limits

Supplied inventory only. Neither engine signs in, connects to a tenant, or
checks live permissions, activity, labels or membership, and no remediation
is performed. Results cover only the supplied rows as at the entered review
date and thresholds. Live tenant scanning (SAM lifecycle policies, Purview
DSPM assessments, ShareGate) is a separate product class requiring tenant
consent; this tool deliberately claims none of that.
