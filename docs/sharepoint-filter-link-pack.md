# SharePoint Filter Link Pack 1.0.0

Create several named filtered links for one existing SharePoint list view. Everything runs in browser memory; no tenant calls, authentication, storage, tokens, admin consent, API permissions or additional license are needed to author links. Opening a link requires the recipient’s existing SharePoint access.

## Use

1. Enter a clean HTTPS commercial `tenant.sharepoint.com` list-view URL, for example the **synthetic** `https://example.sharepoint.com/sites/Operations/Lists/Tasks/AllItems.aspx`. Root-web `/Lists/...`, `/sites/.../Lists/...` and `/teams/.../Lists/...` paths are accepted, including subsites. A view filename must end in `.aspx`. The tool validates the URL shape, not whether the page exists or is actually a view.
2. Add 1–20 named presets. Each needs 1–10 equality conditions with distinct internal fields. Preset names and fields must be unique case-insensitively within their respective scopes.
3. Find each exact internal name in **List settings → column → Field= in the settings URL**, decoded once. Do not use the display name. Names are never trimmed or repaired. ASCII `[A-Za-z_][A-Za-z0-9_]{0,127}` only.
4. Choose **Text / single choice** or **Yes/No**. Use literal text or 1 for Yes / 0 for No. All conditions within a preset are AND, and may combine with saved-view filters. No person, lookup, numeric, date, taxonomy, multivalue, OR or other operators.
5. Review each named preset’s conditions and full read-only, selectable URL. Use Copy link or its manual selection fallback. No link opens automatically. Test **every** link in its target view before distribution.
6. Download complete TXT or typed CSV for handoff, or JSON to resume inputs. Importing is local, atomic and strict; review again afterwards. Clear/reload discards page data, not your original files, previous downloads or distributed links.

The initial form is blank with one preset and one condition. The explicitly labelled synthetic example is optional and replaces the form.

## Validation and limits

- Only a single-label commercial `.sharepoint.com` tenant, HTTPS, no credentials/fragments/nondefault ports. Explicit default HTTPS port is allowed and canonicalized by the URL parser.
- Only an optional `viewid` GUID query, with or without braces; unknown, existing filtering/sorting/sharing/redirect and duplicate query keys are rejected. Recovery: obtain a clean list-view address and remove unsupported query parameters. No redirect is followed.
- Reject `_layouts`, non-list paths, traversal, backslashes, encoded path delimiters, malformed/double path escaping, controls and invalid Unicode. Shape validation is not an existence or schema check.
- Names: 1–80 characters, no edge spaces. Values: 1–1000 characters, not blank-only. Text values preserve Unicode and `& + % ? #` as data and cannot contain `;#` (SharePoint multivalue delimiter). Controls/lone surrogates are rejected.
- One result above **2000 URL characters** is blocked with no copyable link; other valid results remain available. This conservative tool cap is **not** a SharePoint platform-limit guarantee. Export includes blocked reasons, without truncating any preset.
- Imported JSON: maximum **1 MiB UTF-8**, checked before parsing; actual file size checked before reading. Unknown or missing keys, unsupported schema/version, invalid values, duplicate names/fields and imported output URL fields are rejected. Existing inputs survive a rejected import, but stale results disappear.
- Every input edit, structure change, import selection, clear and example load increments a generation counter, clears prior results, disables exports and invalidates pending reads. A stale read can neither replace the form nor overwrite current errors/status. Import never automatically produces links.

## Data custody and limitations

No network fetch, content upload, browser storage, authentication, telemetry or tenant action is implemented. Static hosting receives ordinary page/asset request metadata. Links disclose tenant/view addresses, internal names and values to recipients, browser history and SharePoint when used. Downloads contain those metadata and values; handle them accordingly. Do not enter secrets or tokens.

These links are **not access control or permission grants**. No list, schema, internal-field existence, list-view filtering behavior, matching items, threshold behavior, authorization or tenant result is verified. The saved view may already filter. Test in the actual target view before distributing. There has been **no tenant verification**. The URL recipe is community guidance, not a claim of official or universal SharePoint support.

## Pure ESM interface

`public/tools/sharepoint-filter-link-pack/core.mjs` has no dependencies or side effects:

- Constants: `SCHEMA = "system8.sharepoint-filter-link-pack"`, `VERSION = 1`, `TOOL_VERSION = "1.0.0"`, `MAX_BYTES = 1048576`, `HANDOFF_NOTE`.
- `validateBaseURL(string) → canonical URL string`; throws an actionable error for unsupported input.
- `validatePack(object) → fresh validated input pack`.
- `reviewPack(object) → { pack, results }`, where each result is `{name, conditions, url, error}`; an overlong link has `url: null` and a reason.
- `importJSON(string) → validated input pack`; does not trust imported outputs.
- `exportJSON(object)`, `exportTXT(object)`, `exportCSV(object) → string`; recompute validation/results as applicable.

Exact JSON resume shape (all keys required; no extra keys at any level):

```json
{
  "schema": "system8.sharepoint-filter-link-pack",
  "version": 1,
  "toolVersion": "1.0.0",
  "baseURL": "https://example.sharepoint.com/Lists/Tasks/AllItems.aspx",
  "presets": [
    {"name": "Synthetic open work", "conditions": [
      {"field": "Complete", "type": "boolean", "value": "0"}
    ]}
  ]
}
```

`type` is exactly `text` or `boolean`; values are strings. JSON is an input-only resume pack, deliberately not an output URL cache. TXT includes schema, version, tool version, base view, limitations, every preset/condition and each link or blocked reason. Typed CSV uses columns `recordType,preset,field,type,value,url,note` and `metadata`, `notice`, `preset`, `condition` records. All cells are quoted and embedded quotes doubled; formula-like text beginning (after whitespace) with `=`, `+`, `-` or `@` is prefixed with an apostrophe. CSV is a protected review handoff, not a lossless resume format; JSON preserves exact values.

## Run and verify

From the project root:

```sh
node --test tests/filter-link-core.test.mjs
python3 -m http.server 3397 --bind 127.0.0.1 --directory public
# In another shell; the evidence directory MUST NOT already exist:
FILTER_LINK_TOOL_URL=http://127.0.0.1:3397/tools/sharepoint-filter-link-pack/ \
FILTER_LINK_EVIDENCE_DIR=/absolute/fresh/build-filter-link-evidence \
node --test tests/filter-link-browser.test.mjs
```

The browser harness requires both environment variables and a fresh absolute evidence directory. It imports the already-installed Playwright library at `/home/hermes/projects/system8-m365-dashboard/node_modules/playwright`, and the installed Chromium headless shell at `/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell`. Override with `PLAYWRIGHT_MODULE` and `PLAYWRIGHT_EXECUTABLE` when running elsewhere; no automatic installation or credential setup is performed.

Acceptance includes pure validation/encoding and export roundtrips, unsupported/malicious inputs, 20×10 bounds, full browser workflows at 320/390/1440px, keyboard focus, clipboard-denied manual fallback, successful clipboard handling, async stale-copy/import guards, edit/clear/replacement invalidation, actual TXT/JSON/CSV downloads and readback, JSON resume, oversized/unknown-field imports, XSS-as-text, overlong result blocking, zero page overflow, runtime storage/network auditing and download-URL revocation. It does not establish actual tenant behavior or cross-browser/assistive-technology certification.

## Changelog

- 2026-12-04 — 1.0.0: named equality presets, encoded list-view links, strict local JSON resume and complete TXT/typed CSV handoff. No tenant action or verification.
