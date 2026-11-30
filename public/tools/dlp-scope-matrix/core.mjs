import { validate } from '../purview-shared/common.mjs';
export const definition = {
  "slug": "dlp-scope-matrix",
  "name": "DLP Scope Matrix",
  "purpose": "Compare explicitly required workload/audience pairs with declared policy modes and exclusions.",
  "example": {
    "requirements": [
      {
        "id": "R1",
        "workload": "sharepoint",
        "audience": "Finance",
        "minimumMode": "enforce"
      }
    ],
    "policies": [
      {
        "id": "P1",
        "workload": "sharepoint",
        "includeAudiences": [
          "Finance"
        ],
        "excludeAudiences": [],
        "mode": "simulation"
      }
    ]
  },
  "limitations": [
    "Not effective tenant coverage: no group expansion, administrative-unit resolution, item locations, rule evaluation, licensing or deployment propagation.",
    "Audience tokens are operator-defined assertions, not Entra identities. No native policy state names accepted automatically."
  ],
  "schema": {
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
};
function unique(values, path) {
  if (new Set(values).size !== values.length) throw new Error(`${path}: duplicate exact token`);
}
export function evaluate(input) {
  validate(input, definition.schema);
  unique(input.requirements.map(r => r.id), 'requirements.id');
  unique(input.policies.map(p => p.id), 'policies.id');
  input.policies.forEach((p,i) => {
    unique(p.includeAudiences, `policies[${i}].includeAudiences`);
    unique(p.excludeAudiences, `policies[${i}].excludeAudiences`);
  });
  const rows = input.requirements.map((r, sourceRowIndex) => {
    const candidates = input.policies.filter(p => p.workload === r.workload && (p.includeAudiences.includes(r.audience) || p.excludeAudiences.includes(r.audience)));
    const ids = predicate => candidates.filter(predicate).map(p => p.id).sort();
    const excludedPolicyIds = ids(p => p.excludeAudiences.includes(r.audience));
    const active = p => !p.excludeAudiences.includes(r.audience);
    const enforcePolicyIds = ids(p => active(p) && p.mode === 'enforce');
    const simulationPolicyIds = ids(p => active(p) && p.mode === 'simulation');
    const unknownPolicyIds = ids(p => active(p) && p.mode === 'unknown');
    const disabledPolicyIds = ids(p => active(p) && p.mode === 'disabled');
    const qualifyingPolicyIds = [...enforcePolicyIds, ...(r.minimumMode === 'simulation' ? simulationPolicyIds : [])].sort();
    const status = qualifyingPolicyIds.length ? 'declared-requirement-met' : unknownPolicyIds.length ? 'unknown-declaration' : simulationPolicyIds.length && r.minimumMode === 'enforce' ? 'simulation-only' : candidates.length && excludedPolicyIds.length === candidates.length ? 'excluded-only' : 'no-qualifying-declaration';
    return {requirementId:r.id,workload:r.workload,audience:r.audience,minimumMode:r.minimumMode,status,qualifyingPolicyIds,enforcePolicyIds,simulationPolicyIds,unknownPolicyIds,disabledPolicyIds,excludedPolicyIds,sourceRowIndex};
  });
  return {summary:{status:rows.length ? 'supplied-requirements-reviewed' : 'no-supplied-evidence', suppliedRequirements:rows.length,suppliedPolicies:input.policies.length,met:rows.filter(r=>r.status==='declared-requirement-met').length},rows};
}
