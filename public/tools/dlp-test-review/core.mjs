import { validate } from '../purview-shared/common.mjs';
export const definition = {
  "slug": "dlp-test-review",
  "name": "DLP Test Evidence Review",
  "purpose": "Compare expected and observed outcome categories for explicitly listed test cases without running a policy.",
  "example": {
    "cases": [
      {
        "id": "T1",
        "policy": "P1",
        "workload": "exchange",
        "expected": "block",
        "observed": "audit",
        "evidenceRef": "run-01/row-2"
      },
      {
        "id": "T2",
        "policy": "P1",
        "workload": "exchange",
        "expected": "allow",
        "observed": "unavailable",
        "evidenceRef": null
      }
    ]
  },
  "limitations": [
    "Allow/block/audit are mutually exclusive worksheet categories chosen by the operator, not a complete native action model; blocking can also audit in reality.",
    "No content upload, classifier execution, service test execution, completeness claim, sensitivity/specificity or detection-accuracy verdict. Evidence references are inert text."
  ],
  "schema": {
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
};
function unique(values, path) {
  if (new Set(values).size !== values.length) throw new Error(`${path}: duplicate exact token`);
}
const expectedCategories = ['allow','block','audit'];
const observedCategories = [...expectedCategories,'unavailable'];
function aggregate(cases) {
  const confusionTable = expectedCategories.map(expected => ({expected,...Object.fromEntries(observedCategories.map(observed=>[observed,cases.filter(c=>c.expected===expected&&c.observed===observed).length]))}));
  const supplied=cases.length, unavailable=cases.filter(c=>c.observed==='unavailable').length;
  const evaluated=supplied-unavailable, passed=cases.filter(c=>c.expected===c.observed).length;
  return {supplied,evaluated,passed,mismatched:evaluated-passed,unavailable,agreement:evaluated?passed/evaluated:null,agreementDenominator:evaluated,confusionTable};
}
export function evaluate(input) {
  validate(input, definition.schema);
  unique(input.cases.map(c => c.id), 'cases.id');
  input.cases.forEach((c,i) => {
    if (c.observed !== 'unavailable' && c.evidenceRef === null) throw new Error(`cases[${i}].evidenceRef: required for observed outcome`);
  });
  const rows=input.cases.map((c,sourceRowIndex)=>({caseId:c.id,policy:c.policy,workload:c.workload,expected:c.expected,observed:c.observed,evidenceRef:c.evidenceRef,reviewStatus:c.observed==='unavailable'?'unavailable':c.observed===c.expected?'passed':'mismatched',sourceRowIndex}));
  const totals=aggregate(input.cases);
  const {confusionTable,...summary}=totals;
  const groups = new Map();
  input.cases.forEach((c, sourceRowIndex) => {
    const key=JSON.stringify([c.policy,c.workload]);
    if(!groups.has(key)) groups.set(key,{policy:c.policy,workload:c.workload,cases:[],sourceRowIndexes:[]});
    groups.get(key).cases.push(c); groups.get(key).sourceRowIndexes.push(sourceRowIndex);
  });
  const perPolicyWorkload=[...groups.values()].sort((a,b)=>a.policy<b.policy?-1:a.policy>b.policy?1:a.workload<b.workload?-1:a.workload>b.workload?1:0).map(g=>({policy:g.policy,workload:g.workload,sourceRowIndexes:g.sourceRowIndexes,...aggregate(g.cases)}));
  return {summary:{status:rows.length?'supplied-cases-reviewed':'no-supplied-evidence',...summary},rows,details:{confusionTable,perPolicyWorkload}};
}
