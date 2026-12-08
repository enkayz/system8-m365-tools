# App Consent Review

Version 1.0.0 · 8 December 2026 · Browser-local, no sign-in required.

Review consented app permissions in a supplied list and flag broad, unverified-publisher and user-consented grants.

## Input

Custom reshaped UTF-8 CSV (not a native Entra or Graph export), at most
1 MiB and 1–1,000 rows, with the exact header:

`AppId,AppName,Publisher,PublisherVerified,Permission,Consent`

- `AppId` — the app GUID (8-4-4-4-12 hex characters, lowercased after validation).
- `AppName` — the app display name as supplied (required, at most 200 characters).
- `Publisher` — the publisher name as supplied (required, at most 200 characters).
- `PublisherVerified` — exactly `yes` or `no`, as stated in your supplied list.
- `Permission` — one dotted permission name such as `Mail.Read.All` or
  `offline_access`, at most 100 characters, without spaces. Expand any
  space-separated scope into one row per permission before pasting.
- `Consent` — exactly `admin` or `user` in this reshaped list. Microsoft Graph
  `oauth2PermissionGrants` use consentType values such as `AllPrincipals` and
  `Principal`; those are not accepted input values here.

AppName, Publisher and PublisherVerified must be consistent across all rows for
the same AppId. CSV quoting, a BOM and CRLF line endings are supported.
Duplicate AppId+Permission+Consent combinations, extra columns, blank rows and
bare CR line endings are rejected. No client secrets, tokens or consent-grant
IDs are needed or accepted.

## Options

- `permissionThreshold` — default 10, whole number 1–100. Apps with at least
  this many distinct supplied permissions are flagged.

## Findings

`BroadAllPermission` (permission name ends in `.All`),
`UnverifiedPublisherBroad` (broad permission with PublisherVerified `no`),
`UserConsentedBroad` (broad permission with Consent `user`),
`MixedConsentApp` (one app has both `admin` and `user` rows), and
`ManyPermissionsApp` (distinct supplied permissions at or above the entered
threshold).

## Outputs

- JSON: every normalized input row, per-app summaries, every finding object,
  counts by finding type, the options used and the limitation statement.
- CSV (formula-protected): every input row with its app's distinct permission
  count, all finding types applying to the row or its app, the permission
  threshold and the limitation.

Downloads are explicit user actions. Nothing is uploaded or stored; clearing or
reloading discards page memory only, not original files or previous downloads.

## Limits

Supplied metadata only. No live tenant, consent-grant check, publisher
verification, app ownership, usage or entitlement evidence, and no security or
readiness verdict. No consent is changed, so there is no tenant rollback.
PublisherVerified reflects only what the supplied list states.
