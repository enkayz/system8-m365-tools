# Deployment Settings Editor

Route: `/tools/copilot-deployment-settings/`. No publication or tenant operations performed by this implementation.

## Workflow and custody
Use **Add variable** / **Add connection**, or import a native PAC settings file via local file or paste. The synthetic example deliberately includes an unset connection ID. Edit exact identifiers and non-secret values, confirm the non-secret acknowledgment, review, then explicitly download native JSON. Blank Value/ConnectionId/ConnectorId fields are valid drafts and listed as unset. Missing fields, duplicate exact names, non-string values, unknown fields (including explicit secret/type metadata), prototype keys, malformed JSON, oversized UTF-8 and excessive rows block export. Identifiers are not repaired or normalized. Values such as `=1+1` and HTML-looking strings remain literal JSON and are rendered with textContent, never HTML. No CSV/spreadsheet export.

Bounds: 1 MiB UTF-8 for input/settings, 200 total variable plus connection rows. Schema and logical names use letters/underscore followed by letters/digits/underscore. Connection IDs allow exact alphanumeric, dot, underscore, slash and hyphen identifiers (not GUID-only). Connector IDs use `/providers/Microsoft.PowerApps/apis/<connector>` or the blank draft placeholder.

All processing is in tab memory. No content network calls, uploads, storage, cookies, analytics, frameworks or dependencies. Ordinary static asset hosting receives request metadata. Clear/reload discard tab data, not existing downloads or original files. None of OAuth, admin consent, API or additional licensing is needed for the local editor; obtaining source settings and operating PAC requires the customer's own authorization and tooling. No live inventory, solution compatibility, owner usability, deployment or rollback verification.

Native format has **no variable-type metadata**. The acknowledgment is required; the tool does not infer whether a value is secret. Do not paste secrets. Configure Secret variables separately in Power Apps with Azure Key Vault references (subscription, resource group, vault, secret name), same-tenant and documented access requirements. Microsoft Copilot Studio additionally needs service access and agent-specific AllowedBots tagging. See Microsoft documentation linked beside the acknowledgment. The editor does not grant permissions or test those references.

## Exact CLI context (display only)

```text
pac solution create-settings --solution-zip <solution.zip> --settings-file <settings.json>
pac solution import --path <solution.zip> --settings-file <settings.json> --environment <target-environment-ID-or-URL>
```

Use the same solution artifact to create the template. Check identity, solution dependencies, target connections and the governed deployment/backup plan outside this editor. PAC is not installed/executed here. Connection ownership/sharing is validated by the platform during import, not by this browser.

## Pure ESM APIs

`public/tools/copilot-config-shared/native-validation.mjs` named exports:
- `MAX_BYTES = 1048576`, `MAX_ROWS = 200`.
- `validateSettings(value)` → `{ok, errors, unset, value}`. On valid input `value` is an independent clone; invalid input returns null. Rejects non-plain objects, accessors, sparse/decorated/foreign-prototype row arrays. Does not mutate input.
- `parseSettings(text)` → same result; catches JSON/size/duplicate-key errors.
- `exportSettings(value)` → pretty native JSON plus newline, throws when invalid. No envelope or extra metadata.
- `strictParse(text)` → parsed object or throws; bounded UTF-8, duplicate/prototype-key rejection, depth ≤20.
- `boundedText(text)` → throws for non-string or >1 MiB.
- `exactObject(value, requiredKeys, path?)` → throws for missing/unknown keys, accessors or non-plain prototypes.

`public/tools/copilot-deployment-settings/core.mjs`:
- `reviewSettings(value, acknowledged)` → validation result with `draft` and `json` only on valid, explicitly acknowledged review. `acknowledged` must be true.
- `exampleSettings()` → fresh synthetic native fixture.

## UI integration contract

Stable IDs: `#example`, `#clear`, `#file`, `#paste`, `#import-paste`, `#editor`, `#ack`, `#review`, `#error` (alert/focus target), `#status` (live status), `#results` (hidden unless reviewed), `#results-heading` (focused after review), `#summary`, `#output`, `#download-json`. `#download-matrix` is hidden for this tool. Import controls sit inside the first details element.

Structured inputs carry `data-field=SchemaName|Value|LogicalName|ConnectionId|ConnectorId`. Buttons carry `data-action=add-variable|add-connection|remove-row`. Row fields use generated `field-N` label-linked IDs, not stable row selectors. Every edit/add/remove/import/clear/example invalidates and removes prior output and disables downloads. File reads are revision-bound and ignored if any intervening edit/clear/example occurred. Input errors preserve structured state. Downloads are explicit click actions only.

## Reproduction

```sh
node --test tests/copilot-config-shared.test.mjs tests/copilot-settings.test.mjs tests/copilot-environments.test.mjs tests/copilot-settings-browser.test.mjs
```

Browser suite starts its own loopback-only static server and uses installed Playwright/Chromium (no installation). It exercises both tools at 1440/390/320, explicit actual downloads, focus, literal XSS/formula values, import failures, file roundtrip, stale asynchronous reads and memory-only custody. `PLAYWRIGHT_EXECUTABLE` may override the documented incumbent executable. Private evidence is in `receipts/copilot-studio-batch-20261203/build-a/`, not needed by distributable fixtures. Independent acceptance/publication belongs to the coordinator.
