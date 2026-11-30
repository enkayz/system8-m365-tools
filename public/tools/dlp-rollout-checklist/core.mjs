import {validate} from '../purview-shared/common.mjs';
export const definition = {
  "slug": "dlp-rollout-checklist",
  "name": "DLP Rollout Evidence Checklist",
  "purpose": "Review owner, approval, tests and rollback evidence for an explicitly ordered policy rollout plan.",
  "example": {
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
  },
  "limitations": [
    "Checklist completeness is not approval, test authenticity, rollout safety, effective policy state or rollback feasibility. References are inert text with no fetch.",
    "Simulation/pilot/enforcement are worksheet stages, not exact native enum values. No tenant changes, scheduling or policy execution."
  ],
  "schema": {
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
};
function rejectControlTokens(value) {
  if (typeof value === 'string' && /\p{Cc}/u.test(value)) throw new Error('Control character in input token');
  if (value !== null && typeof value === 'object') for (const child of Object.values(value)) rejectControlTokens(child);
}
export function evaluate(input) {
  validate(input,definition.schema);
  rejectControlTokens(input);
  if(new Set(input.stages.map(s=>s.id)).size!==input.stages.length)throw new Error('Duplicate stage IDs');
  const groups=new Map(),order=['simulation','pilot','enforcement'];
  for(const s of input.stages){if(!groups.has(s.policy))groups.set(s.policy,[]);groups.get(s.policy).push(s);}
  for(const stages of groups.values()) {
    const sorted=[...stages].sort((a,b)=>a.sequence-b.sequence);
    for(let i=1;i<sorted.length;i++) {
      if(sorted[i].sequence===sorted[i-1].sequence)throw new Error('Duplicate policy sequence');
      if(order.indexOf(sorted[i].stage)<=order.indexOf(sorted[i-1].stage))throw new Error('Named stage order must be strictly monotonic');
    }
  }
  const rows=input.stages.map((s,sourceRowIndex)=>{
    const missingEvidence=[];
    if(s.owner===null)missingEvidence.push('missing-owner');
    if(s.approver===null)missingEvidence.push('missing-approver');
    if(s.approvedOn===null)missingEvidence.push('missing-approval-date');
    else if(s.approvedOn>input.asOf)missingEvidence.push('future-approval');
    if(s.decision!=='approved')missingEvidence.push(s.decision==='rejected'?'decision-rejected':'decision-not-recorded');
    if(s.testState!=='pass')missingEvidence.push(s.testState==='fail'?'tests-failed':'tests-unavailable');
    if(s.testRef===null)missingEvidence.push('missing-test-reference');
    if(s.rollbackRef===null)missingEvidence.push('missing-rollback-reference');
    return {stageId:s.id,policy:s.policy,sequence:s.sequence,stage:s.stage,sourceRowIndex,enteredDecision:s.decision,missingEvidence,localEvidenceStatus:missingEvidence.length?'incomplete-entered-evidence':'complete-entered-evidence'};
  });
  const stageOrder=['simulation','pilot','enforcement'];
  const policies=new Map();
  for(const row of rows){if(!policies.has(row.policy))policies.set(row.policy,[]);policies.get(row.policy).push(row);}
  const missingNamedStages=[];
  for(const policy of [...policies.keys()].sort()) {
    const planned=policies.get(policy).sort((a,b)=>a.sequence-b.sequence);
    const missingStages=stageOrder.filter(stage=>!planned.some(r=>r.stage===stage));
    if(missingStages.length)missingNamedStages.push({policy,missingStages,sourceRowIndexes:planned.map(r=>r.sourceRowIndex)});
    for(const row of planned) {
      row.prerequisiteStageIds=planned.filter(r=>r.sequence<row.sequence).map(r=>r.stageId).sort();
      row.prerequisiteBlockers=stageOrder.slice(0,stageOrder.indexOf(row.stage)).filter(stage=>!planned.some(r=>r.stage===stage&&r.sequence<row.sequence)).map(stage=>'missing-stage:'+stage).sort();
      row.prerequisiteBlockers.push(...planned.filter(r=>r.sequence<row.sequence&&r.localEvidenceStatus!=='complete-entered-evidence').map(r=>'incomplete-stage:'+r.stageId));
      row.prerequisiteBlockers.sort();
      row.stageEvidenceStatus=row.prerequisiteBlockers.length?'prerequisite-blocked':row.localEvidenceStatus;
    }
  }
  return {summary:{evidenceState:rows.length?'supplied-evidence':'no-supplied-evidence',stages:rows.length,locallyComplete:rows.filter(r=>r.localEvidenceStatus==='complete-entered-evidence').length,locallyIncomplete:rows.filter(r=>r.localEvidenceStatus==='incomplete-entered-evidence').length,prerequisiteBlocked:rows.filter(r=>r.prerequisiteBlockers.length).length,missingNamedStagePolicies:missingNamedStages.length,...Object.fromEntries(['missing-owner','missing-approver','missing-approval-date','future-approval','decision-rejected','decision-not-recorded','tests-failed','tests-unavailable','missing-test-reference','missing-rollback-reference'].map(flag=>[flag,rows.filter(r=>r.missingEvidence.includes(flag)).length]))},rows,details:{missingNamedStages,stageRows:input.stages.map((s,sourceRowIndex)=>({...s,sourceRowIndex}))}};
}
