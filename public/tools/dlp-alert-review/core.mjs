import {validate} from '../purview-shared/common.mjs';

export const definition = {
  "slug": "dlp-alert-review",
  "name": "DLP Alert Metadata Review",
  "purpose": "Deduplicate supplied alert IDs and separate contradictory metadata before producing severity/policy counts.",
  "example": {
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
  },
  "limitations": [
    "Not event counts: native alert aggregation can combine events; no incident correlation, alert freshness, resolution or notification operations.",
    "Requires a manually selected source namespace; identifiers from different consoles are never equated automatically. No payload, user, path or message-body fields."
  ],
  "schema": {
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
};

export function evaluate(input) {
  validate(input, definition.schema);
  // Repeated identities are evidence to reconcile, not a uniqueness error.

  const bySource = new Map();
  const rows = [];
  input.alerts.forEach((item, sourceRowIndex) => {
    if (!bySource.has(item.source)) bySource.set(item.source, new Map());
    const byId = bySource.get(item.source);
    if (!byId.has(item.id)) {
      const group = {source: item.source, alertId: item.id, sourceRowIndex, inputRowIndexes: [], copyCount: 0, variants: []};
      byId.set(item.id, group); rows.push(group);
    }
    const group = byId.get(item.id);
    group.inputRowIndexes.push(sourceRowIndex); group.copyCount++;
    let variant = group.variants.find(row => row.policy === item.policy && row.severity === item.severity && row.status === item.status);
    if (!variant) {
      variant = {...item, sourceRowIndex, inputRowIndexes: [], copyCount: 0};
      group.variants.push(variant);
    }
    variant.inputRowIndexes.push(sourceRowIndex); variant.copyCount++;
  });
  for (const row of rows) {
    row.conflicted = row.variants.length > 1;
    row.duplicateCopyCount = row.variants.reduce((count, variant) => count + variant.copyCount - 1, 0);
  }
  const counts = new Map();
  for (const row of rows) {
    if (row.conflicted) continue;
    const variant = row.variants[0];
    if (!counts.has(variant.policy)) counts.set(variant.policy, new Map());
    const severities = counts.get(variant.policy);
    severities.set(variant.severity, (severities.get(variant.severity) || 0) + 1);
  }
  const nonconflictingCountsByPolicySeverity = [];
  const policies = [...counts.keys()].sort((a,b) => a === b ? 0 : a === null ? -1 : b === null ? 1 : a < b ? -1 : 1);
  for (const policy of policies) for (const severity of [...counts.get(policy).keys()].sort()) {
    nonconflictingCountsByPolicySeverity.push({policy, policyBucket: policy === null ? 'unknown-policy' : 'declared-policy', severity, count: counts.get(policy).get(severity)});
  }
  const conflictIdentityCount = rows.filter(row => row.conflicted).length;
  return {summary: {
    inputRows: input.alerts.length, identityGroups: rows.length,
    nonconflictingGroups: rows.length - conflictIdentityCount, conflictGroups: conflictIdentityCount, conflictIdentityCount,
    duplicateCopyCount: rows.reduce((sum,row) => sum + row.duplicateCopyCount, 0),
    evidenceStatus: rows.length ? 'supplied-evidence-only' : 'no-supplied-evidence',
  }, rows, details: {nonconflictingCountsByPolicySeverity}};

}
