import { validate } from '../purview-shared/common.mjs';
export const definition = {
  "slug": "dlp-threshold-review",
  "name": "DLP Threshold Review",
  "purpose": "Find count/confidence worksheet overlaps and uncovered regions inside an explicitly entered finite domain.",
  "example": {
    "domain": {
      "minCount": 1,
      "maxCount": 20
    },
    "bands": [
      {
        "id": "B1",
        "classifier": "C1",
        "minCount": 1,
        "maxCount": 10,
        "minConfidence": "low",
        "maxConfidence": "high",
        "outcome": "audit"
      },
      {
        "id": "B2",
        "classifier": "C1",
        "minCount": 10,
        "maxCount": 20,
        "minConfidence": "high",
        "maxConfidence": "high",
        "outcome": "block"
      }
    ]
  },
  "limitations": [
    "Pure normalized two-dimensional geometry; not Microsoft matching, confidence-score conversion, SIT detection, unique-instance counting, policy precedence or simulation.",
    "Worksheet outcome is an annotation only; gaps are within the supplied finite domain, not proof of policy bypass."
  ],
  "schema": {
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
};
function unique(values, path) {
  if (new Set(values).size !== values.length) throw new Error(`${path}: duplicate exact token`);
}
const tiers = ['low', 'medium', 'high'];
export function evaluate(input) {
  validate(input, definition.schema);
  unique(input.bands.map(b => b.id), 'bands.id');
  if (!input.bands.length) throw new Error('bands: empty bands; no supplied evidence');
  if (input.domain.minCount > input.domain.maxCount) throw new Error('domain: reversed count bounds');
  input.bands.forEach((b,i) => {
    if (b.minCount > b.maxCount || tiers.indexOf(b.minConfidence) > tiers.indexOf(b.maxConfidence)) throw new Error(`bands[${i}]: reversed bounds`);
    if (b.minCount < input.domain.minCount || b.maxCount > input.domain.maxCount) throw new Error(`bands[${i}]: outside declared domain`);
  });
  const rows = [];
  const classifiers = [...new Set(input.bands.map(b => b.classifier))].sort();
  for (const classifier of classifiers) {
    const indexed = input.bands.map((b, sourceRowIndex) => ({...b, sourceRowIndex})).filter(b => b.classifier === classifier);
    const cuts = [...new Set([input.domain.minCount, input.domain.maxCount+1, ...indexed.flatMap(b => [b.minCount,b.maxCount+1])])].sort((a,b)=>a-b);
    for (const confidenceTier of tiers) {
      let previous = null;
      for(let i=0;i<cuts.length-1;i++) {
        const countStart=cuts[i], countEndInclusive=cuts[i+1]-1;
        const members=indexed.filter(b => b.minCount<=countStart && b.maxCount>=countStart && tiers.indexOf(b.minConfidence)<=tiers.indexOf(confidenceTier) && tiers.indexOf(b.maxConfidence)>=tiers.indexOf(confidenceTier)).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
        const bandIds=members.map(b=>b.id);
        const outcomes=[...new Set(members.map(b=>b.outcome))].sort();
        if(previous && previous.countEndInclusive+1===countStart && JSON.stringify(previous.bandIds)===JSON.stringify(bandIds)) { previous.countEndInclusive=countEndInclusive; continue; }
        const regionKind=bandIds.length===0?'uncovered':bandIds.length===1?'single-band':outcomes.length===1?'same-outcome-overlap':'differing-outcome-overlap';
        previous={classifier,countStart,countEndInclusive,confidenceTier,bandIds,outcomes,regionKind,sourceRowIndex:members.length===1?members[0].sourceRowIndex:null,sourceRowIndexes:members.map(b=>b.sourceRowIndex)};
        rows.push(previous);
      }
    }
  }
  return {summary:{status:rows.length?'supplied-regions-reviewed':'no-supplied-evidence',suppliedBands:input.bands.length,classifiers:classifiers.length,regions:rows.length,uncovered:rows.filter(r=>r.regionKind==='uncovered').length},rows};
}
