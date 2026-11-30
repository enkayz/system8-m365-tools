# Purview group C — local worksheet cores

Version: 1.0.0. Input schema version: 1. Date: 2026-11-30.

This document covers four pure ES-module review cores, their unit tests, and the exact normalized worksheet contracts. These are System8 worksheet JSON v1 inputs, **not Microsoft native exports**. The synthetic examples below are not tenant evidence.

## API and execution boundary

Each `public/tools/<slug>/core.mjs` exports `definition` (slug, name, purpose, example, exact schema, limitations) and `evaluate(input)`. Call `parseStrict(text)` from `purview-shared/common.mjs` before evaluation when starting with text: duplicate keys cannot be detected after ordinary JSON.parse has overwritten them. Evaluation calls shared `validate` before semantic checks and calculation. Failures throw; no partial result is returned.

The result has primitive-valued `summary`, complete `rows`, and complete secondary `details`. All indexes are zero-based. Base rows retain source input order; derived ID sets use exact lexical ordering. Named rollout stages intentionally use semantic order. Every supplied publication, known label, retention requirement/schedule, graph node/edge, and rollout stage remains represented in rows or source tables in details. Empty collections explicitly produce `no-supplied-evidence`; no tenant health assertion follows from any count.

These cores require no permissions, credentials, sign-in, admin consent, tenant access, or network. They do not fetch reference strings, read storage, log input, schedule work, or mutate the supplied worksheet. Obtaining tenant evidence is a separately authorized operator activity. No product licensing determination is made. Hosting/UI/download lifecycle is outside these core files and was not changed by this task. Shared JSON packet/CSV unit checks preserve all details, including nested paths; browser download and rendering checks remain the coordinator's responsibility.

## Common limits and handling

- Maximum input: 1 MiB UTF-8; maximum object/array nesting depth 12; reject overflow rather than truncate.
- Exact schemas below prohibit extra fields and require every listed required field. Nullable means explicit JSON null, not an omitted field or empty string.
- IDs/tokens: nonempty printable strings, maximum 160 Unicode code points; control characters reject. No trimming, case folding, delimiter splitting, wildcards, inheritance, group expansion, or normalization.
- The shared validator currently checks ASCII controls; each core also rejects all Unicode Cc controls, including C1 U+0080..U+009F, before calculation. The shared-parser-only C1 gap is recorded in `group-c-shared-control-probe.log` for the shared owner.
- Integer values must be safe integers, not booleans; field-specific numeric and collection limits apply.
- Dates must be real Gregorian dates in 2000..2099. Rollout uses its explicit `asOf`, never the current clock.
- UI pagination must not limit core calculation or export. Tests exercise 130 base rows and the full dependency path boundary.
- References/markup/formula-like IDs remain inert text in core results. Shared CSV quoting/formula protection must be used by any consumer; these cores do not render HTML.
- JSON/CSV downloads contain internal policy metadata and input snapshots, not automatically anonymized data; downloaded files persist until the operator deletes them.

## Per-tool behavior and output

### Label publication

Reject duplicate requirement IDs, publication IDs, known labels, per-publication label/audience/exclusion lists, and exact `(audience,label)` requirement pairs. Tuple encoding is collision-safe; arbitrary printable identifier punctuation remains valid.

For each required pair, classify nonexcluded mappings by enabled, disabled or unknown state, retaining policy-specific exclusions independently. A separate enabled mapping can qualify despite another mapping's exclusion. Unknown required labels always yield `unknown-label` and no qualifying publication IDs, even if an enabled publication names them. Otherwise precedence is `declared-published`, `unknown-declaration`, `not-declared-published`.

Rows contain requirement ID, audience, label, source index, status, and qualifying/unknown/disabled/excluded publication IDs. `details.unknownLabelReferences` preserves required and publication references with source collection/index and publication label index. `details.notListedInEnabledPublications` is a separate sorted list of known labels absent from every enabled publication (listing only, not audience visibility). `publicationRows` and `knownLabelRows` retain every source row. Summary exposes each status count and independent reference/absence/exclusion counts.

### Retention schedule

Reject duplicate IDs, requirements with no business bound, reversed bounds, finite mode with null days, and nonfinite modes with nonnull days. Zero is a genuine finite numeric duration. Join exact requirement IDs, then require exact trigger equality before comparison. An unresolved requirement is `unresolved-requirement`; different triggers are `incomparable-trigger`; neither receives a duration pass.

Finite same-trigger days use inclusive business bounds, reporting `below-minimum`, `above-maximum`, or `within-entered-bounds`, booleans, and day deficit/excess. Unknown is `unavailable`. Indefinite exceeds a finite maximum; otherwise it is `no-finite-maximum-comparison`, not a numeric pass. Noncomparable/unavailable day differences are null.

Schedule rows remain in input order, followed by missing-schedule requirement rows in requirement order. `sourceCollection` disambiguates indexes; `requirementSourceRowIndex` links joins. Missing and multiple schedules are independent flags, never merged into effective retention. Details include complete requirement and schedule tables; summary counts each review state and missing/multiple requirements separately.

### Classifier dependencies

Reject duplicate node IDs, exact directed edge tuples, and changed-ID list entries. Use Maps/Sets (not object-property keys or ambiguous concatenation) so prototype-like and delimiter-bearing IDs stay distinct. An edge means `fromId depends on toId`. Missing endpoints remain findings with edge source indexes; dangling edges do not manufacture graph vertices or impact paths.

Known-vertex directed SCCs are computed by iterative Kosaraju traversal; multi-node SCCs and self-edges are reported, diamonds are not cycles. Reachability starts at every supplied rule and follows valid dependency edges. Separately, zero-inbound nonrule IDs have no incoming reference in any supplied edge, including references from a missing source. Neither set is called globally unused.

For each changed ID, reverse BFS with sorted neighbor traversal returns sorted reverse-reachable supplied rule IDs and one deterministic shortest rule-to-change path each. An unknown changed ID is `unavailable`. A changed rule includes itself by its one-node path. Cycles do not cause path recursion. Total emitted path-node entries across every changed ID/rule pair are capped at 50,000: exactly 50,000 is allowed, exceeding it throws and blocks the entire result. There is no truncation.

Rows are change findings; details retain `missingReferences`, `cycleComponents`, `unreachableFromSuppliedRules`, `zeroInboundNonRuleIds`, `nodeRows`, and `edgeRows` even when no changes are supplied. Summary exposes graph findings, unavailable changes and emitted path-node total.

### DLP rollout checklist

Reject duplicate stage IDs, duplicate exact `(policy,sequence)` pairs, and non-strict named ordering per policy after sequence sorting. Named order is simulation -> pilot -> enforcement, so repeated or reversed named stages reject. Sequences may contain numeric gaps and may be reused by another exact policy ID.

Every stage independently lists missing owner, approver, approval date, future approval, rejected or unrecorded decision, failing or unavailable tests, missing test reference, and missing rollback reference. All required fields and recorded approved/pass evidence with nonfuture date are needed for `complete-entered-evidence`. This describes entered fields, not approval authenticity or safety.

Rows preserve original input order and separate `localEvidenceStatus` from `prerequisiteBlockers` and `stageEvidenceStatus`. Missing earlier named stages produce `missing-stage:<name>`; earlier locally incomplete planned rows produce `incomplete-stage:<id>`. A locally complete enforcement row can still be `prerequisite-blocked`. Blockers and prerequisite IDs are deterministic sorted sets. `details.missingNamedStages` retains all missing plan stages per supplied policy, including later names that do not yet block an earlier stage. `stageRows` retains all original evidence fields. Summary exposes local, prerequisite, missing-plan and independent evidence counts. No execute/apply control, native commands, approval verdict, or safety verdict is provided.

## Exact schemas and examples

The schemas below are copied from `receipts/purview-batch-20261130/spec.json`; unit tests compare every exported schema/example/limitation against that specification.

### Label Publication Mapping Review (`label-publication-review`)

Compare required audience/label pairs with explicit publication mappings and exclusions.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "required",
    "knownLabels",
    "publications"
  ],
  "properties": {
    "required": {
      "type": "array",
      "maxItems": 500,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "audience",
          "label"
        ],
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "audience": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "label": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          }
        }
      }
    },
    "knownLabels": {
      "type": "array",
      "maxItems": 500,
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 160
      }
    },
    "publications": {
      "type": "array",
      "maxItems": 500,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "labels",
          "audiences",
          "excludeAudiences",
          "state"
        ],
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "labels": {
            "type": "array",
            "maxItems": 500,
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 160
            }
          },
          "audiences": {
            "type": "array",
            "maxItems": 500,
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 160
            }
          },
          "excludeAudiences": {
            "type": "array",
            "maxItems": 500,
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 160
            }
          },
          "state": {
            "enum": [
              "enabled",
              "disabled",
              "unknown"
            ]
          }
        }
      }
    }
  }
}
```

Synthetic example:

```json
{
  "required": [
    {
      "id": "R1",
      "audience": "Finance",
      "label": "L2"
    }
  ],
  "knownLabels": [
    "L1",
    "L2"
  ],
  "publications": [
    {
      "id": "PUB1",
      "labels": [
        "L1"
      ],
      "audiences": [
        "Finance"
      ],
      "excludeAudiences": [],
      "state": "enabled"
    }
  ]
}
```

Limitations:

- No group expansion, licensing, propagation, application/client scope, default/mandatory label setting, actual visibility or effective publication calculation.
- Labels are exact IDs; no automatic inheritance of parent/group membership or policy priority.

Specification research sources:

- Learn about sensitivity labels | Microsoft Learn — https://learn.microsoft.com/en-us/purview/sensitivity-labels
- Create and publish sensitivity labels | Microsoft Learn — https://learn.microsoft.com/en-us/purview/create-sensitivity-labels
- Export policy configuration in Microsoft Purview | Microsoft Learn — https://learn.microsoft.com/en-us/purview/purview-policy-export

### Retention Schedule Duration Review (`retention-schedule-review`)

Compare entered retention durations with business minimum/maximum day bounds for the same declared trigger.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "requirements",
    "schedules"
  ],
  "properties": {
    "requirements": {
      "type": "array",
      "maxItems": 500,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "recordClass",
          "trigger",
          "minimumDays",
          "maximumDays"
        ],
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "recordClass": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "trigger": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "minimumDays": {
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
          "maximumDays": {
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
          }
        }
      }
    },
    "schedules": {
      "type": "array",
      "maxItems": 500,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "requirementId",
          "trigger",
          "mode",
          "days"
        ],
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "requirementId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "trigger": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "mode": {
            "enum": [
              "finite",
              "indefinite",
              "unknown"
            ]
          },
          "days": {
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
          }
        }
      }
    }
  }
}
```

Synthetic example:

```json
{
  "requirements": [
    {
      "id": "B1",
      "recordClass": "Supplier records",
      "trigger": "contract-ended",
      "minimumDays": 365,
      "maximumDays": 730
    }
  ],
  "schedules": [
    {
      "id": "S1",
      "requirementId": "B1",
      "trigger": "contract-ended",
      "mode": "finite",
      "days": 180
    }
  ]
}
```

Limitations:

- No legal compliance, record deletion date, native calendar-year conversion, retention precedence, hold/eDiscovery, event occurrence or effective tenant retention determination.
- Business bounds must be supplied and justified externally. Indefinite with no maximum is not blanket compliance or a finite numeric duration.

Specification research sources:

- Learn about retention policies & labels to retain or delete | Microsoft Learn — https://learn.microsoft.com/en-us/purview/retention
- Export policy configuration in Microsoft Purview | Microsoft Learn — https://learn.microsoft.com/en-us/purview/purview-policy-export

### Purview Classifier Dependency Review (`purview-classifier-dependencies`)

Trace declared rule-to-classifier and classifier-to-resource dependencies for missing references and change-impact paths.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "nodes",
    "edges",
    "changedIds"
  ],
  "properties": {
    "nodes": {
      "type": "array",
      "maxItems": 500,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "kind"
        ],
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "kind": {
            "enum": [
              "rule",
              "classifier",
              "pattern",
              "resource"
            ]
          }
        }
      }
    },
    "edges": {
      "type": "array",
      "maxItems": 1000,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "fromId",
          "toId"
        ],
        "properties": {
          "fromId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "toId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          }
        }
      }
    },
    "changedIds": {
      "type": "array",
      "maxItems": 100,
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 160
      }
    }
  }
}
```

Synthetic example:

```json
{
  "nodes": [
    {
      "id": "R1",
      "kind": "rule"
    },
    {
      "id": "C1",
      "kind": "classifier"
    },
    {
      "id": "K1",
      "kind": "resource"
    }
  ],
  "edges": [
    {
      "fromId": "R1",
      "toId": "C1"
    },
    {
      "fromId": "C1",
      "toId": "K-missing"
    }
  ],
  "changedIds": [
    "C1"
  ]
}
```

Limitations:

- Custom dependency inventory, not native XML/regex import or classifier execution. No credential values, keyword dictionaries, regex bodies or training content accepted.
- No content-detection, native support, safe deletion or full tenant dependency claim. Built-ins/external resources omitted from the inventory appear unresolved, not nonexistent.

Specification research sources:

- Learn about sensitive information types | Microsoft Learn — https://learn.microsoft.com/en-us/purview/sit-sensitive-information-type-learn-about
- Data Loss Prevention policy reference | Microsoft Learn — https://learn.microsoft.com/en-us/purview/dlp-policy-reference

### DLP Rollout Evidence Checklist (`dlp-rollout-checklist`)

Review owner, approval, tests and rollback evidence for an explicitly ordered policy rollout plan.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "asOf",
    "stages"
  ],
  "properties": {
    "asOf": {
      "type": "string",
      "format": "date",
      "pattern": "^[0-9]{4}-[0-9]{2}-[0-9]{2}$"
    },
    "stages": {
      "type": "array",
      "maxItems": 100,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "policy",
          "sequence",
          "stage",
          "owner",
          "approver",
          "approvedOn",
          "testState",
          "testRef",
          "rollbackRef",
          "decision"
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
          "sequence": {
            "type": "integer",
            "minimum": 1,
            "maximum": 100
          },
          "stage": {
            "enum": [
              "simulation",
              "pilot",
              "enforcement"
            ]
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
          "approvedOn": {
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
          "testState": {
            "enum": [
              "pass",
              "fail",
              "unavailable"
            ]
          },
          "testRef": {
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
          "rollbackRef": {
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
          "decision": {
            "enum": [
              "not-recorded",
              "approved",
              "rejected"
            ]
          }
        }
      }
    }
  }
}
```

Synthetic example:

```json
{
  "asOf": "2026-11-30",
  "stages": [
    {
      "id": "S1",
      "policy": "P1",
      "sequence": 1,
      "stage": "simulation",
      "owner": "O1",
      "approver": "A1",
      "approvedOn": "2026-11-29",
      "testState": "pass",
      "testRef": "test-run-1",
      "rollbackRef": null,
      "decision": "approved"
    }
  ]
}
```

Limitations:

- Checklist completeness is not approval, test authenticity, rollout safety, effective policy state or rollback feasibility. References are inert text with no fetch.
- Simulation/pilot/enforcement are worksheet stages, not exact native enum values. No tenant changes, scheduling or policy execution.

Specification research sources:

- Create and deploy a data loss prevention policy | Microsoft Learn — https://learn.microsoft.com/en-us/purview/dlp-create-deploy-policy
- Learn about data loss prevention simulation mode | Microsoft Learn — https://learn.microsoft.com/en-us/purview/dlp-simulation-mode-learn
- Test your DLP policies | Microsoft Learn — https://learn.microsoft.com/en-us/purview/dlp-test-dlp-policies

## Verification and evidence

Run from the project root:

```sh
node --test tests/purview-group-c.test.mjs
```

The suite contains 38 sequential behavioral RED/GREEN cycles plus regression/characterization checks for inherited shared behavior, schema identity, parser adversarial cases, exact path budget boundary, determinism, frozen inputs, prototype-like identifiers, raw-string preservation, full-result exports, inclusive bounds, and an independent exhaustive 512-graph SCC/reachability oracle. Initial GREEN attempts that failed are retained beside their successful `green-retry` logs; no result was backfilled. The final unit log (`group-c-final-unit-v2.log`) records 50 passing tests. Logs are internal `receipts/purview-batch-20261130/group-c-*` files.

Only group-C core files, its test file, this document, and group-C receipts were authored here. Shared code, HTML/UI, integration files, archive/inventory, tenant state, deployment, and repository publication are outside this work. Unit export checks are not browser/download or real-tenant verification.

## Changelog

- 2026-11-30 / 1.0.0: Implemented four exact-schema local review cores with independent findings, complete provenance/source evidence, fail-closed validation/path limits, and per-behavior RED/GREEN unit evidence. No tenant access or publication.
