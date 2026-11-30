import {validate} from '../purview-shared/common.mjs';

export const definition = {
  "slug": "dlp-exception-review",
  "name": "DLP Exception Register Review",
  "purpose": "Review supplied exception ownership, approval and expiry against an explicit review date.",
  "example": {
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
  },
  "limitations": [
    "An administrative register only; not proof an exclusion/override exists, is approved, or has been removed in Purview.",
    "Does not read justification text or determine legal approval, risk acceptance or permission to continue."
  ],
  "schema": {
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
};

export function evaluate(input) {
  validate(input, definition.schema);
  const ids = new Set();
  input.exceptions.forEach((item, index) => {
    if (ids.has(item.id)) throw new Error(`exceptions[${index}].id: duplicate id`);
    ids.add(item.id);
    if (item.expiresOn !== null && item.expiresOn <= item.startsOn) throw new Error(`exceptions[${index}].expiresOn must be strictly after startsOn`);
  });

  const rows = input.exceptions.map((item, sourceRowIndex) => ({
    ...item, sourceRowIndex, exceptionId: item.id,
    lifecycle: input.asOf < item.startsOn ? 'future' : item.expiresOn !== null && input.asOf >= item.expiresOn ? 'expired' : 'active',
    daysUntilExpiry: item.expiresOn === null ? null : (Date.parse(item.expiresOn + 'T00:00:00Z') - Date.parse(input.asOf + 'T00:00:00Z')) / 86400000,
  }));
  for (const row of rows) {
    row.missingOwner = row.owner === null;
    row.missingApprovalFields = ['approver', 'approvalDate'].filter(field => row[field] === null);
    row.approvalInFuture = row.approvalDate !== null && row.approvalDate > input.asOf;
    row.approvalAfterStart = row.approvalDate !== null && row.approvalDate > row.startsOn;
    row.currentRecordedApproval = row.missingApprovalFields.length === 0 && !row.approvalInFuture;
    row.noExpiry = row.expiresOn === null;
    row.expiringSoon = row.lifecycle === 'active' && row.daysUntilExpiry !== null && row.daysUntilExpiry <= input.expiringWithinDays;
  }
  const summary = {supplied: rows.length, evidenceStatus: rows.length ? 'supplied-evidence-only' : 'no-supplied-evidence', asOf: input.asOf, expiringWithinDays: input.expiringWithinDays};
  for (const lifecycle of ['future', 'active', 'expired']) summary[lifecycle] = rows.filter(row => row.lifecycle === lifecycle).length;
  for (const flag of ['missingOwner', 'approvalInFuture', 'approvalAfterStart', 'noExpiry', 'expiringSoon', 'currentRecordedApproval']) summary[flag] = rows.filter(row => row[flag]).length;
  summary.missingApprover = rows.filter(row => row.approver === null).length;
  summary.missingApprovalDate = rows.filter(row => row.approvalDate === null).length;
  summary.missingApprovalFields = rows.filter(row => row.missingApprovalFields.length > 0).length;
  return {summary, rows};

}
