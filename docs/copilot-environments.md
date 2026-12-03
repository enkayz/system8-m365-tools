# Environment Configuration Review

Route: `/tools/copilot-environment-review/`. Offline declared configuration for one solution release and 2–10 target environments, not a live tenant inventory or deployment checker. Uses the shared strict native validator documented in `copilot-settings.md`.

## Workflow
Declare a solution unique name and tested release/artifact version; provide distinct environment names and exact environment GUIDs or HTTPS organization origins. Add/edit rows in each target, or import native PAC settings separately in each environment. Add explicit reasons keyed by setting kind and exact schema/logical name for intentional differences. Confirm every Value is non-secret, review the union-of-identifiers matrix, and explicitly download the custom review bundle, custom matrix, or native JSON for each target.

The same declared solution/release applies to all targets. The tool cannot prove that files actually came from that artifact. Generate native templates from the same solution ZIP with the PAC command shown beside the review. Total settings rows across all environments ≤200; imports and authored review drafts ≤1 MiB UTF-8; at most 200 reason records with reasons ≤2,000 characters. Environment names ≤80 characters; solution/release/target text ≤200, no silent trimming.

Matrix states: `same`, `intentional difference`, `unexplained difference`, `unset`. Missing rows and any blank Value/ConnectionId/ConnectorId produce unset. `different` separately records variation even when unset takes precedence. Connector-ID differences are shown exactly; an operator reason never proves compatibility or usability. An intention with an unknown identifier, empty reason or duplicate key is invalid. Reasons are review notes, not approvals. Native files intentionally contain no target binding/release envelope: check the environment name/target in the bundle and your PAC target before use. Filenames are safe numeric `environment-N.settings.json`, never derived from untrusted environment text.

## Pure ESM APIs

`public/tools/copilot-environment-review/core.mjs` named exports:
- `exampleReview()` → fresh synthetic editable draft.
- `validateReview(value)` → cloned validated draft or throws.
- `parseReview(text)` → `{ok,value}` / `{ok:false,errors}`. Accepts strict editable drafts or this tool's exact version-1 exported bundles. Bundle-derived matrix and limitations must match recomputation; no imported stale review or acknowledgment is trusted.
- `reviewEnvironments(value, acknowledged)` → `{ok,errors,matrix,nativeFiles,bundle,matrixJson}` on success. Acknowledgment must be exactly true. Native file entries contain `{name,environment,target,json}`. Failure returns `{ok:false,errors}`. No mutation, I/O or packages.

Editable draft schema (all fields required; no unknown keys):

```json
{
  "schemaVersion": 1,
  "solution": "DemoAgent",
  "release": "1.0.0.0",
  "environments": [
    {"name":"Test","target":"11111111-1111-1111-1111-111111111111","settings":{"EnvironmentVariables":[],"ConnectionReferences":[]}},
    {"name":"Production","target":"22222222-2222-2222-2222-222222222222","settings":{"EnvironmentVariables":[],"ConnectionReferences":[]}}
  ],
  "intentions": []
}
```

Intention record: `{ "kind": "EnvironmentVariables" | "ConnectionReferences", "identifier": "exact_schema_or_logical_name", "reason": "operator reason" }`.

Review bundle is custom, not accepted by PAC: `{schemaVersion:1, kind:"system8-environment-review", solution, release, environments, intentions, matrix, limitations}`. Matrix JSON is custom `{schemaVersion:1,solution,release,matrix}`. Only each environment's downloaded native settings JSON is for `pac solution import --settings-file`.

## UI contract

Common IDs, custody, non-secret limits, CLI display and stale-output behavior: see `copilot-settings.md`.

Additional stable IDs: `#download-matrix`, `#matrix`, `#native-downloads`, `#native-paste-N`, `#native-file-N` (zero-based). Native download buttons use `data-native="N"`. Structured fields additionally use `data-field=solution|release|name|target|identifier|reason`. Actions additionally use `data-action=add-environment|remove-environment|add-reason|remove-reason|import-native`. Reason kind selects use `#kind-N`. Native imports sit in details inside the corresponding fieldset; importing replaces that environment's settings and preserves its name/target. Global import accepts draft/bundle, not unbound native JSON. Generated field-N IDs may change when adding/removing; select fields using data-field plus enclosing environment fieldset.

Results matrix is a keyboard-focusable, labelled scroll region on narrow screens. Text is DOM textContent, not HTML. Every edit removes the matrix and native download controls; no stale file-read can replace later edits. Backtracking to inputs preserves state. No external content request, storage, credentials, sign-in or tenant operation. Clear does not revoke or remove prior downloaded files. Offline validation cannot establish connection ownership, installed connectors, permissions, deployment readiness or rollback; operator checks remain required. No real-tenant or PAC execution claim.

Run the command in `copilot-settings.md` for both unit and real Chromium evidence. Coordinator owns source/archive integration, independent review and publication.
