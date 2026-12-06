# Sharing Link Review

Version 1.0.0 · 7 December 2026 · Browser-local, no sign-in required.

Review expiry and access scope for sharing links in a supplied list.

## Input

Custom reshaped UTF-8 CSV (not a native SharePoint or Graph report), at most
1 MiB and 1–1,000 rows, with the exact header:

`LinkId,Resource,Scope,Expiry,Owner`

- `LinkId` — your own unique label per link (required, at most 100 characters).
  Do not use a real sharing URL as the label.
- `Resource` — your own label for the shared item (required, at most 500 characters).
- `Scope` — exactly `anonymous`, `organization`, `existingAccess` or `users`,
  following the Microsoft Graph sharingLink scope values. `anonymous` means anyone
  with the link, without sign-in.
- `Expiry` — a real `YYYY-MM-DD` date from 2000-01-01 to 2099-12-31, or the literal
  `NoExpiry`. Reduce any source timestamp to its date before pasting; times are not accepted.
- `Owner` — a bare ASCII email address (lowercased after validation). No display names.

CSV quoting, a BOM and CRLF line endings are supported. Duplicate LinkIds, extra
columns, blank rows and bare CR line endings are rejected.

## Options

- `reviewDate` (required) — the date expiry is assessed against. The page defaults it to today.
- `expiringSoonDays` — default 30, whole number 0–365.
- `longLivedDays` — default 90, whole number 1–3,650; must exceed `expiringSoonDays`.
- `ownerLinkThreshold` — default 10, whole number 1–1,000.

## Findings

`ExpiredLink`, `ExpiringSoonLink` (review date itself counts here, not as expired),
`LongLivedLink`, `NoExpiryLink`, `AnonymousLink`, and `OwnerWithManyLinks`.
Day counts are calendar days between the expiry date and the review date
(computed from the dates themselves, with no timezone involvement).

## Outputs

- JSON: every normalized input row, owner summaries, every finding object, counts
  by finding type, the options used and the limitation statement.
- CSV (formula-protected): every input row with its `DaysUntilExpiry`
  (blank for `NoExpiry`), owner link count, all finding types applying to the row
  or its owner, the review date, all three thresholds and the limitation.

Downloads are explicit user actions. Nothing is uploaded or stored; clearing or
reloading discards page memory only, not original files or previous downloads.

## Limits

Supplied metadata only. No live tenant, link opening or validity check, password,
download-blocking, actual-recipient, inherited-permission, sharing-policy or usage
evidence, and no security or readiness verdict. No tenant changes occur, so there
is no tenant rollback.
