import {validate} from '../purview-shared/common.mjs';
export const definition = {
  "slug": "label-publication-review",
  "name": "Label Publication Mapping Review",
  "purpose": "Compare required audience/label pairs with explicit publication mappings and exclusions.",
  "example": {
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
  },
  "limitations": [
    "No group expansion, licensing, propagation, application/client scope, default/mandatory label setting, actual visibility or effective publication calculation.",
    "Labels are exact IDs; no automatic inheritance of parent/group membership or policy priority."
  ],
  "schema": {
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
};
function unique(values, field) { if (new Set(values).size !== values.length) throw new Error(`Duplicate ${field}`); }
function rejectControlTokens(value) {
  if (typeof value === 'string' && /\p{Cc}/u.test(value)) throw new Error('Control character in input token');
  if (value !== null && typeof value === 'object') for (const child of Object.values(value)) rejectControlTokens(child);
}
export function evaluate(input) {
  validate(input,definition.schema);
  rejectControlTokens(input);
  unique(input.required.map(r=>r.id),'requirement IDs');
  unique(input.publications.map(p=>p.id),'publication IDs');
  unique(input.knownLabels,'knownLabels');
  unique(input.required.map(r=>JSON.stringify([r.audience,r.label])),'required pairs');
  for (const p of input.publications) for (const key of ['labels','audiences','excludeAudiences']) unique(p[key],key);
  const rows = input.required.map((r, sourceRowIndex) => {
    const candidates = input.publications.filter(p => p.labels.includes(r.label) && p.audiences.includes(r.audience));
    const ids = state => candidates.filter(p => p.state === state && !p.excludeAudiences.includes(r.audience)).map(p => p.id).sort();
    const qualifyingPublicationIds = input.knownLabels.includes(r.label) ? ids('enabled') : [];
    const unknownPublicationIds = ids('unknown');
    const disabledPublicationIds = ids('disabled');
    const excludedPublicationIds = candidates.filter(p => p.excludeAudiences.includes(r.audience)).map(p=>p.id).sort();
    return {requirementId:r.id, audience:r.audience, label:r.label, sourceRowIndex,
      status:!input.knownLabels.includes(r.label) ? 'unknown-label' : qualifyingPublicationIds.length ? 'declared-published' : unknownPublicationIds.length ? 'unknown-declaration' : 'not-declared-published',
      qualifyingPublicationIds, unknownPublicationIds, disabledPublicationIds, excludedPublicationIds};
  });
  const unknownLabelReferences = [];
  input.required.forEach((r,sourceRowIndex)=>{if(!input.knownLabels.includes(r.label)) unknownLabelReferences.push({sourceCollection:'required',sourceRowIndex,label:r.label,requirementId:r.id});});
  input.publications.forEach((p,sourceRowIndex)=>p.labels.forEach((label,labelIndex)=>{if(!input.knownLabels.includes(label)) unknownLabelReferences.push({sourceCollection:'publications',sourceRowIndex,labelIndex,label,publicationId:p.id});}));
  const listed = new Set(input.publications.filter(p=>p.state==='enabled').flatMap(p=>p.labels));
  const notListedInEnabledPublications = input.knownLabels.map((label,sourceRowIndex)=>({label,sourceRowIndex})).filter(r=>!listed.has(r.label)).sort((a,b)=>a.label<b.label?-1:a.label>b.label?1:0);
  return {summary:{evidenceState:input.required.length+input.publications.length+input.knownLabels.length ? 'supplied-evidence' : 'no-supplied-evidence',required:rows.length,declaredPublished:rows.filter(r=>r.status==='declared-published').length,unknownLabel:rows.filter(r=>r.status==='unknown-label').length,unknownDeclaration:rows.filter(r=>r.status==='unknown-declaration').length,notDeclaredPublished:rows.filter(r=>r.status==='not-declared-published').length,excludedRequirements:rows.filter(r=>r.excludedPublicationIds.length).length,disabledRequirements:rows.filter(r=>r.disabledPublicationIds.length).length,unknownLabelReferences:unknownLabelReferences.length,notListedInEnabledPublications:notListedInEnabledPublications.length},rows,
    details:{unknownLabelReferences,notListedInEnabledPublications,publicationRows:input.publications.map((p,sourceRowIndex)=>({...p,sourceRowIndex})),knownLabelRows:input.knownLabels.map((label,sourceRowIndex)=>({label,sourceRowIndex}))}};
}
