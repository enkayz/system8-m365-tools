# DLP worksheet cores — group A

Version: 1.0.0. Schema version: 1. Change date: 2026-11-30.

These pure ES modules review normalized System8 worksheet JSON. They do not accept native Purview exports, execute policies, query a tenant, or determine effective coverage/compliance. Definitions include a deliberately synthetic example. Schemas below are copied exactly from the batch specification; semantic checks are additional, never schema replacements.

## Setup and permissions

No package install, Microsoft account, API key, tenant role, license lookup or admin consent is required for local computation. From the repository root, run `node --test tests/purview-group-a.test.mjs` (verified with Node 22). A consumer imports `definition` and `evaluate` from each tool's `core.mjs`, uses shared `parseStrict` for JSON text, then invokes `evaluate(parsedInput)`. Never use ordinary `JSON.parse` on user JSON if duplicate-key detection is required: duplicate keys are unrecoverable once parsed. Shared validation runs before all semantic calculations.

Acquiring and reshaping real tenant evidence is separately authorized customer work; these modules grant no tenant authority. References are inert text, not links to fetch. Keep input out of logs, URLs and persistence. Core functions make no network calls, storage writes or clock reads, do not mutate input, and return deterministic plain data. Browser custody, reset/import/export/download and DOM security are the shared shell's responsibilities, outside this unit-task's verification.

## Common limits and result contract

Input: at most 1 MiB UTF-8, depth 12, exact schema keys, no control characters, no unsafe integers, and per-array bounds below. Identifiers are exact strings: no trimming, case folding, group expansion, wildcard or identity resolution. Duplicate IDs and duplicate policy audience lists are errors. Inclusion and exclusion may contain the same audience; exclusion wins for that policy only.

`evaluate` returns `{summary, rows, details?}`. Summary values are primitive counts/statuses. Base rows preserve input order and zero-based `sourceRowIndex`; derived ID sets use deterministic lexical ordering. Errors reject the whole input without partial findings. No empty input is a healthy-tenant result: scope/test review return `no-supplied-evidence`; threshold rejects empty bands explicitly because there is no classifier/domain evidence to evaluate.

- Scope: at most 500 requirements, 500 policies and 500 entries per include/exclude list. One output row per requirement includes all specification fields plus workload, audience, minimumMode, enforcePolicyIds and sourceRowIndex. Candidate arrays are independent; even when a requirement is met, simulation/unknown/disabled/excluded declarations remain visible. A policy naming an audience only in exclusions is still an excluded candidate. `other` is a literal workload bucket. Summary `met` counts requirements, not policies.
- Threshold: at most 100 bands and count bounds 0..10000 inclusive. A classifier must have at least one band. The algorithm evaluates finite boundary segments, not every count or any content. Rows include `sourceRowIndexes` for the original bands; `sourceRowIndex` is the band index for a single-band region and null for gaps or multiple-band regions. `sourceRowIndexes` follow lexical band-ID order. Rows order by lexical classifier, low/medium/high tier, then ascending count. Adjacent count segments merge only with identical tier and complete band-ID set. Summary counts are regions, not underlying individual counts. Multiple outcomes are annotations without a winner. No classifiers absent from input are invented.
- Test review: at most 1000 cases. A non-unavailable observation requires a non-null evidenceRef. One row per case includes exact expected/observed/ref/policy/workload, caseId, reviewStatus and sourceRowIndex. `details.confusionTable` has three expected rows with allow/block/audit/unavailable integer columns. `details.perPolicyWorkload` is lexical policy/workload order with separate totals, agreementDenominator, confusionTable and original sourceRowIndexes. Groups use JSON tuple keys in a Map, not delimiter concatenation or object-property keys. Agreement is the fraction passed/evaluated (not percent); zero evaluated yields null. Unavailable is neither mismatch nor pass. Empty input has a zero table and no groups.

## Verification boundary

`receipts/purview-batch-20261130/group-a-tdd.json` records actual serial RED/GREEN runs: a behavior test was written, run against the missing behavior, then implemented and rerun with all existing group-A tests. Later shared-validation/oracle tests are explicit regression coverage of the already implemented shared validator; they did not justify new core behavior. Tests cover all listed acceptance cases, exact schemas, input/order preservation, outcome denominators, source rows, numeric/list bounds, malformed JSON, duplicate keys, real dates through the common validator, malicious HTML/formula-like strings and prototype-shaped tokens. These three schemas contain no date fields. Geometry is cross-checked against a small exhaustive independent oracle; that test is not a production simulation.

No UI/integration, deployment, tenant execution or independent release review is claimed here. Export/UI pagination and formula protection require their own verification. Existing recorded research is reused below, not represented as newly fetched documentation.

## Change log

- 2026-11-30 — Added schema-exact pure cores, semantic validation, finite geometry, overall/grouped confusion tables, unit evidence and this setup reference.

## DLP Scope Matrix

Compare explicitly required workload/audience pairs with declared policy modes and exclusions.

### Exact input schema (worksheet v1)

```json

{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "requirements",
    "policies"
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
          "workload",
          "audience",
          "minimumMode"
        ],
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "workload": {
            "enum": [
              "exchange",
              "sharepoint",
              "onedrive",
              "teams",
              "devices",
              "other"
            ]
          },
          "audience": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "minimumMode": {
            "enum": [
              "simulation",
              "enforce"
            ]
          }
        }
      }
    },
    "policies": {
      "type": "array",
      "maxItems": 500,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "workload",
          "includeAudiences",
          "excludeAudiences",
          "mode"
        ],
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "workload": {
            "enum": [
              "exchange",
              "sharepoint",
              "onedrive",
              "teams",
              "devices",
              "other"
            ]
          },
          "includeAudiences": {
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
          "mode": {
            "enum": [
              "enforce",
              "simulation",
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

### Algorithm

- Require unique requirement IDs and policy IDs; validate lists as unique exact tokens. Workload other is an explicit bucket, never a wildcard.

- For each requirement retain policies of the same workload naming its exact audience. An explicit exclusion overrides that policy inclusion only; a separate inclusion policy can still qualify.

- Partition candidates into enforce, simulation, disabled, unknown and excluded. Enforce qualifies either minimum; simulation qualifies simulation only. Unknown never qualifies.

- Return declared-requirement-met if a qualifying policy exists; otherwise unknown-declaration if a nonexcluded unknown candidate exists, simulation-only if enforce required but simulation exists, excluded-only if all named candidates exclude, or no-qualifying-declaration. Retain independent candidate-mode flags.

### Limitations

- Not effective tenant coverage: no group expansion, administrative-unit resolution, item locations, rule evaluation, licensing or deployment propagation.

- Audience tokens are operator-defined assertions, not Entra identities. No native policy state names accepted automatically.

### Recorded primary sources

- Data Loss Prevention policy reference | Microsoft Learn — https://learn.microsoft.com/en-us/purview/dlp-policy-reference

- Learn about data loss prevention simulation mode | Microsoft Learn — https://learn.microsoft.com/en-us/purview/dlp-simulation-mode-learn

- Export policy configuration in Microsoft Purview | Microsoft Learn — https://learn.microsoft.com/en-us/purview/purview-policy-export

- Microsoft Purview posture reports overview | Microsoft Learn — https://learn.microsoft.com/en-us/purview/purview-reports

## DLP Threshold Review

Find count/confidence worksheet overlaps and uncovered regions inside an explicitly entered finite domain.

### Exact input schema (worksheet v1)

```json

{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "domain",
    "bands"
  ],
  "properties": {
    "domain": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "minCount",
        "maxCount"
      ],
      "properties": {
        "minCount": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        },
        "maxCount": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      }
    },
    "bands": {
      "type": "array",
      "maxItems": 100,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "classifier",
          "minCount",
          "maxCount",
          "minConfidence",
          "maxConfidence",
          "outcome"
        ],
        "properties": {
          "id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "classifier": {
            "type": "string",
            "minLength": 1,
            "maxLength": 160
          },
          "minCount": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "maxCount": {
            "type": "integer",
            "minimum": 0,
            "maximum": 10000
          },
          "minConfidence": {
            "enum": [
              "low",
              "medium",
              "high"
            ]
          },
          "maxConfidence": {
            "enum": [
              "low",
              "medium",
              "high"
            ]
          },
          "outcome": {
            "enum": [
              "allow",
              "block",
              "audit"
            ]
          }
        }
      }
    }
  }
}

```

### Algorithm

- Reject reversed count/confidence bounds, duplicate IDs, empty bands and bands extending outside the declared domain. Classifiers are exact independent groups.

- Use the worksheet ordinal low < medium < high, inclusive bounds on both dimensions. For each classifier collect domain start/end+1 and band start/end+1, then evaluate each integer-count segment at each confidence tier.

- Output uncovered segments, single-band segments, same-outcome overlaps and differing-outcome overlaps, including original band IDs. Merge only adjacent count segments with identical confidence tier and identical band-ID set.

- Inspect each classifier independently; absent classifiers cannot be inferred. No priority winner is chosen.

### Limitations

- Pure normalized two-dimensional geometry; not Microsoft matching, confidence-score conversion, SIT detection, unique-instance counting, policy precedence or simulation.

- Worksheet outcome is an annotation only; gaps are within the supplied finite domain, not proof of policy bypass.

### Recorded primary sources

- Data Loss Prevention policy reference | Microsoft Learn — https://learn.microsoft.com/en-us/purview/dlp-policy-reference

- Learn about data loss prevention simulation mode | Microsoft Learn — https://learn.microsoft.com/en-us/purview/dlp-simulation-mode-learn

- Learn about sensitive information types | Microsoft Learn — https://learn.microsoft.com/en-us/purview/sit-sensitive-information-type-learn-about

## DLP Test Evidence Review

Compare expected and observed outcome categories for explicitly listed test cases without running a policy.

### Exact input schema (worksheet v1)

```json

{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "cases"
  ],
  "properties": {
    "cases": {
      "type": "array",
      "maxItems": 1000,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": [
          "id",
          "policy",
          "workload",
          "expected",
          "observed",
          "evidenceRef"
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
          "workload": {
            "enum": [
              "exchange",
              "sharepoint",
              "onedrive",
              "teams",
              "devices",
              "other"
            ]
          },
          "expected": {
            "enum": [
              "allow",
              "block",
              "audit"
            ]
          },
          "observed": {
            "enum": [
              "allow",
              "block",
              "audit",
              "unavailable"
            ]
          },
          "evidenceRef": {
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
          }
        }
      }
    }
  }
}

```

### Algorithm

- Reject duplicate case IDs; do not deduplicate or merge by policy/workload. An observed category other than unavailable requires an evidence reference, otherwise fail validation.

- Count a 3-by-4 expected/observed table overall and per policy/workload. Exact diagonal entries pass; all other observed categories mismatch; unavailable is its own category, neither mismatch nor pass.

- Report supplied, evaluated, passed, mismatched, unavailable totals. Agreement = passed/evaluated with null when evaluated is zero; include denominator, never treat unavailable as zero-valued observations.

### Limitations

- Allow/block/audit are mutually exclusive worksheet categories chosen by the operator, not a complete native action model; blocking can also audit in reality.

- No content upload, classifier execution, service test execution, completeness claim, sensitivity/specificity or detection-accuracy verdict. Evidence references are inert text.

### Recorded primary sources

- Test your DLP policies | Microsoft Learn — https://learn.microsoft.com/en-us/purview/dlp-test-dlp-policies

- Learn about data loss prevention simulation mode | Microsoft Learn — https://learn.microsoft.com/en-us/purview/dlp-simulation-mode-learn

- Get started with the DLP Alerts dashboard | Microsoft Learn — https://learn.microsoft.com/en-us/purview/dlp-alerts-dashboard-get-started
