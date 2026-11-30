# Purview worksheet cores — group B

Version: System8 worksheet JSON v1. Changed: 2026-11-30.

## Scope, permissions and custody

These three pure local-review cores implement operator-supplied normalized worksheets, not Microsoft native exports, policy simulation, tenant validation or approval verification. No permissions, admin consent, API access or licensing determination is required for local evaluation. Evidence acquisition and reshaping is a separately authorized customer activity. No tenant connection, Graph, runtime network, secret/content ingestion or browser storage is used by these cores. Input is not logged or placed in URLs. Download custody, rendering, clearing and reset are the separate shared interface layer; this unit-test scope does not claim browser or live-tenant verification.

Input must pass `validate(input, definition.schema)` before semantic checks or calculation. JSON text must first pass the shared `parseStrict` parser to reject duplicate keys and malformed JSON: an already parsed JavaScript object cannot expose discarded duplicate JSON keys. Unknown fields reject. Strings are exact, case-sensitive and untrimmed; there is no wildcard matching, group expansion or token normalization. IDs are nonempty printable strings up to 160 Unicode code points, as specified below. Strings and keys cannot contain C0/DEL controls. All dates must be real Gregorian dates in 2000..2099. Integers are safe integers, never booleans. Input is bounded to 1 MiB UTF-8, depth 12, and schema array bounds; overflow fails without partial output.

Each core exports `definition = {slug,name,purpose,example,schema,limitations}` and `evaluate(input)`. Results contain primitive-valued `summary`, input-ordered base `rows` with zero-based `sourceRowIndex`, and optional `details` for complete secondary evidence. Nothing is truncated to 100 rows. Empty collections return `evidenceStatus: "no-supplied-evidence"`; nonempty results say `"supplied-evidence-only"`, never healthy/safe/authorized. Derived ID lists are lexical and deterministic; alert identity rows and metadata variants retain first occurrence order. Supplied references and names remain inert strings.

## Algorithms and output semantics

### DLP Exception Register Review

IDs must be unique. `expiresOn`, when present, is strictly after `startsOn`. Lifecycle is future before start, expired at or after expiry, otherwise active. UTC midnight calendar-day subtraction produces `daysUntilExpiry` (null without expiry; negative when expired). The operator-entered `asOf` is the only review clock. Active expiry within the inclusive horizon sets `expiringSoon`; expired and future rows never do.

Rows preserve all input fields and add `exceptionId`, `lifecycle`, `daysUntilExpiry`, `missingOwner`, `missingApprovalFields` (ordered missing approver/date names), `approvalInFuture`, `approvalAfterStart`, `currentRecordedApproval`, `noExpiry`, `expiringSoon` and provenance. `currentRecordedApproval` means only non-null approver/date with date not after asOf: not authentic approval or permission. Late-start approval remains a separate flag. Summary reports supplied/lifecycle counts and each independent flag, plus separate missing-approver/date counts and review inputs.

### DLP Alert Metadata Review

Nested Maps group exact `(source,id)` tuples without delimiter or prototype collisions. Within each identity, exact policy/severity/status variants retain every source index and count. Group `copyCount` is all supplied rows in that group. `duplicateCopyCount` is the sum of copies beyond the first within each identical variant, including variants inside conflicted groups; distinct contradictory variants are not duplicate copies. Multiple variants set `conflicted`; no latest-wins inference is made.

Rows contain `source`, `alertId`, `sourceRowIndex`, `inputRowIndexes`, `copyCount`, `variants`, `conflicted`, and `duplicateCopyCount`. Each variant includes original fields plus provenance and copy count. Summary exposes `inputRows`, `identityGroups`, `nonconflictingGroups`, `conflictGroups`, `conflictIdentityCount`, and duplicate-copy total. `details.nonconflictingCountsByPolicySeverity` counts each nonconflicting identity once; conflicts are excluded entirely. Null policy is preserved as null with `policyBucket: "unknown-policy"`, distinct from a literal policy named "unknown-policy" whose bucket is "declared-policy". Unknown severity is a separate severity bucket. Derived count rows sort null policy first, then exact policy and severity lexically. Reconciliation: inputRows = sum(group copyCount); identityGroups = nonconflictingGroups + conflictGroups.

### Sensitivity Label Structure Review

Duplicate IDs reject; missing parents remain review findings. Classic accepts only label nodes and label parents. Modern groups must be roots with null rank; label parents, when supplied, must be groups. Unsupported shapes, orphan parents and wrong-kind parents are separate findings; no scheme conversion occurs. Iterative parent traversal reports each cycle once, including self-cycles. Components contain sorted exact IDs and are sorted by their smallest member; only actual cycle members receive that component, not downstream descendants.

Integer label ranks are compared inside each exact parent bucket (null root bucket is distinct from token strings); group ranks are not sibling-label ranks. `missing-rank` and `duplicate-rank` are worksheet-order findings. Duplicate sibling IDs are lexical. Rank ambiguity does not remove an otherwise finite path. Rows preserve input fields and add `nodeId`, `scheme`, `structureFindings`, `cycleComponent` (sorted member IDs or null), `siblingRankFindings`, `duplicateRankSiblingIds`, `declaredPath` (root-to-node exact IDs or null) and `pathStatus`.

Paths and `details.forest` are emitted only when the whole ancestor chain is finite and free of structure findings; malformed descendants do not inherit a seemingly valid path. `forest` is a flat evidence list of nodeId/parent/sourceRowIndex/declaredPath, not recursive renderer data. `details.cycleComponents` retains all cycles. Summary includes supplied, orphan/wrong-kind/unsupported/cycle-node counts, cycle-component count, missing/duplicate rank node counts, and finite path count.

## Exact schemas, synthetic examples and tool limits

### `dlp-exception-review`

Review supplied exception ownership, approval and expiry against an explicit review date.

#### Exact input schema

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "asOf",
    "expiringWithinDays",
    "exceptions"
  ],
  "properties": {
    "asOf": {
      "type": "string",
      "format": "date",
      "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    },
    "expiringWithinDays": {
      "type": "integer",
      "minimum": 0,
      "maximum": 366
    },
    "exceptions": {
      "type": "array",
      "maxItems": 500,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "policy",
          "scope",
          "owner",
          "approver",
          "approvalDate",
          "startsOn",
          "expiresOn"
        ],
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "policy": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "scope": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "owner": {
            "anyOf": [
              {
                "type": "string",
                "minLength": 1,
                "maxLength": 160
              },
              {
                "type": "null"
              }
            ]
          },
          "approver": {
            "anyOf": [
              {
                "type": "string",
                "minLength": 1,
                "maxLength": 160
              },
              {
                "type": "null"
              }
            ]
          },
          "approvalDate": {
            "anyOf": [
              {
                "type": "string",
                "format": "date",
                "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
              },
              {
                "type": "null"
              }
            ]
          },
          "startsOn": {
            "type": "string",
            "format": "date",
            "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
          },
          "expiresOn": {
            "anyOf": [
              {
                "type": "string",
                "format": "date",
                "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
              },
              {
                "type": "null"
              }
            ]
          }
        }
      }
    }
  }
}
```

#### Synthetic example only

```json
{
  "asOf": "2026-11-30",
  "expiringWithinDays": 30,
  "exceptions": [
    {
      "id": "E1",
      "policy": "P1",
      "scope": "Finance transfer",
      "owner": null,
      "approver": "A1",
      "approvalDate": "2026-11-01",
      "startsOn": "2026-11-01",
      "expiresOn": "2026-11-30"
    }
  ]
}
```

#### Interpretation limits

- An administrative register only; not proof an exclusion/override exists, is approved, or has been removed in Purview.
- Does not read justification text or determine legal approval, risk acceptance or permission to continue.

### `dlp-alert-review`

Deduplicate supplied alert IDs and separate contradictory metadata before producing severity/policy counts.

#### Exact input schema

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "alerts"
  ],
  "properties": {
    "alerts": {
      "type": "array",
      "maxItems": 2000,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "source",
          "id",
          "policy",
          "severity",
          "status"
        ],
        "properties": {
          "source": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "policy": {
            "anyOf": [
              {
                "type": "string",
                "minLength": 1,
                "maxLength": 160
              },
              {
                "type": "null"
              }
            ]
          },
          "severity": {
            "enum": [
              "high",
              "medium",
              "low",
              "informational",
              "unknown"
            ]
          },
          "status": {
            "enum": [
              "new",
              "in-progress",
              "resolved",
              "unknown"
            ]
          }
        }
      }
    }
  }
}
```

#### Synthetic example only

```json
{
  "alerts": [
    {
      "source": "purview-prod",
      "id": "A1",
      "policy": "P1",
      "severity": "high",
      "status": "new"
    },
    {
      "source": "purview-prod",
      "id": "A1",
      "policy": "P1",
      "severity": "low",
      "status": "resolved"
    }
  ]
}
```

#### Interpretation limits

- Not event counts: native alert aggregation can combine events; no incident correlation, alert freshness, resolution or notification operations.
- Requires a manually selected source namespace; identifiers from different consoles are never equated automatically. No payload, user, path or message-body fields.

### `sensitivity-label-tree`

Review an explicitly classic or modern label hierarchy for dangling parents, cycles and declared sibling-order ambiguity.

#### Exact input schema

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "scheme",
    "nodes"
  ],
  "properties": {
    "scheme": {
      "enum": [
        "classic",
        "modern"
      ]
    },
    "nodes": {
      "type": "array",
      "maxItems": 500,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "kind",
          "parent",
          "rank",
          "name"
        ],
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "kind": {
            "enum": [
              "label",
              "group"
            ]
          },
          "parent": {
            "anyOf": [
              {
                "type": "string",
                "minLength": 1,
                "maxLength": 160
              },
              {
                "type": "null"
              }
            ]
          },
          "rank": {
            "anyOf": [
              {
                "type": "integer",
                "minimum": 0,
                "maximum": 100000
              },
              {
                "type": "null"
              }
            ]
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          }
        }
      }
    }
  }
}
```

#### Synthetic example only

```json
{
  "scheme": "modern",
  "nodes": [
    {
      "id": "G1",
      "kind": "group",
      "parent": null,
      "rank": null,
      "name": "Confidential"
    },
    {
      "id": "L1",
      "kind": "label",
      "parent": "G1",
      "rank": 1,
      "name": "Internal"
    },
    {
      "id": "L2",
      "kind": "label",
      "parent": "G1",
      "rank": 1,
      "name": "Restricted"
    }
  ]
}
```

#### Interpretation limits

- Classic parent labels and modern label groups differ; never infer scheme from dates or treat a group as an applied label.
- No effective sensitivity, auto-label winner, justification behavior, encryption, scope compatibility or Microsoft priority-validator claims; only entered sibling order is reviewed.

## Sources and change record

Specification: internal research batch `purview-batch-20261130`, schema_version 1, retrieved 2026-11-30. The normalized algorithms are System8 worksheet conventions, not Microsoft API contracts. Microsoft documentation provides product context, not a certification of these local results.

- Data Loss Prevention policy reference | Microsoft Learn: https://learn.microsoft.com/en-us/purview/dlp-policy-reference
- Create and deploy a data loss prevention policy | Microsoft Learn: https://learn.microsoft.com/en-us/purview/dlp-create-deploy-policy
- Export policy configuration in Microsoft Purview | Microsoft Learn: https://learn.microsoft.com/en-us/purview/purview-policy-export
- Get started with the DLP Alerts dashboard | Microsoft Learn: https://learn.microsoft.com/en-us/purview/dlp-alerts-dashboard-get-started
- Learn about sensitivity labels | Microsoft Learn: https://learn.microsoft.com/en-us/purview/sensitivity-labels
- Create and publish sensitivity labels | Microsoft Learn: https://learn.microsoft.com/en-us/purview/create-sensitivity-labels

2026-11-30 — Initial three-core implementation with exact schemas, strict validation delegation, preserved provenance, conflict-aware alert counts and bounded iterative hierarchy review. Unit acceptance and adversarial verification only; no browser, UI, integration, publication or tenant assertions.

## Local verification

`node --test tests/purview-group-b.test.mjs`

Sequential per-behavior RED/GREEN receipts are internal under `receipts/purview-batch-20261130/group-b-*`. The shared parser/validator is owned separately; this suite verifies its integration through these cores. Download rendering and browser custody gates remain with the coordinator.
