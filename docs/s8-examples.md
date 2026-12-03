# S8 module examples — 1 December 2026

The public /tools/s8-examples/ page publishes three runnable PowerShell7.2+ scripts importing S8.M365 >=1.1.1 through the isolated S8 runner. Install/configuration instructions live with the toolkit; site deployment serves scripts only as text through exact allowlisted routes.

Get-S8LicenseCapacity adapts the pinned Eilaf Barmare / PnP community sample identified in the script and catalogue. Preserve LICENSE-PNP.txt alongside any redistribution. Other examples are System8 original source under the repository's existing terms. Changes remove embedded-secret/MSAL/email behavior and use delegated read-only S8 access. No PnP binary or upstream script is installed or executed automatically.

Exports are explicit files that must not already exist. Assignment CSV matches UserPrincipalName,SkuId, maximum 5000 pairs/1MiB; the current reconcile page rejects zero-row snapshots. Permission JSON is an allowlist of appId/resourceAppId/resourceAccess/id/type, maximum200 resources/2000 entries/1MiB. Live snapshots can contain internal identities and must remain outside public source/site. Fixture execution does not establish customer-tenant acceptance.

Run: S8_TEST_PWSH=/path/to/pwsh node --test tests/s8-examples.test.mjs. The fixture module stands at the external S8/Graph boundary; assertions parse actual script output with the existing production site parsers.

Configuration requires only the public tenant ID. S8 uses the pinned Microsoft Graph PowerShell SDK’s built-in app for tenant-bound device-code login. User sign-in, consent and tenant policies still apply. A custom client ID remains optional. The permission-manifest example’s `-AppId` selects the application being assessed; it is not a sign-in client ID.
