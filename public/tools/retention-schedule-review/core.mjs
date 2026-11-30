import {validate} from '../purview-shared/common.mjs';
export const definition = {
  "slug": "retention-schedule-review",
  "name": "Retention Schedule Duration Review",
  "purpose": "Compare entered retention durations with business minimum/maximum day bounds for the same declared trigger.",
  "example": {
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
  },
  "limitations": [
    "No legal compliance, record deletion date, native calendar-year conversion, retention precedence, hold/eDiscovery, event occurrence or effective tenant retention determination.",
    "Business bounds must be supplied and justified externally. Indefinite with no maximum is not blanket compliance or a finite numeric duration."
  ],
  "schema": {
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
};
function rejectControlTokens(value) {
  if (typeof value === 'string' && /\p{Cc}/u.test(value)) throw new Error('Control character in input token');
  if (value !== null && typeof value === 'object') for (const child of Object.values(value)) rejectControlTokens(child);
}
export function evaluate(input) {
  validate(input,definition.schema);
  rejectControlTokens(input);
  if(new Set(input.requirements.map(r=>r.id)).size!==input.requirements.length) throw new Error('Duplicate requirement IDs');
  if(new Set(input.schedules.map(s=>s.id)).size!==input.schedules.length) throw new Error('Duplicate schedule IDs');
  for(const r of input.requirements) {
    if(r.minimumDays===null && r.maximumDays===null) throw new Error('At least one business bound required');
    if(r.minimumDays!==null && r.maximumDays!==null && r.minimumDays>r.maximumDays) throw new Error('Reversed business bounds');
  }
  for(const s of input.schedules) if(s.mode==='finite' ? s.days===null : s.days!==null) throw new Error('Days required only for finite mode; otherwise null');
  const rows=input.schedules.map((s,sourceRowIndex)=>{
    const r=input.requirements.find(r=>r.id===s.requirementId);
    if (!r || r.trigger!==s.trigger) return {requirementId:s.requirementId,scheduleId:s.id,sourceRowIndex,sourceCollection:'schedules',triggerComparable:false,belowMinimum:false,aboveMaximum:false,daysBelowMinimum:null,daysAboveMaximum:null,durationStatus:r?'incomparable-trigger':'unresolved-requirement'};
    if (s.mode!=='finite') return {requirementId:s.requirementId,scheduleId:s.id,sourceRowIndex,sourceCollection:'schedules',triggerComparable:true,belowMinimum:false,aboveMaximum:s.mode==='indefinite'&&r.maximumDays!==null,daysBelowMinimum:null,daysAboveMaximum:null,durationStatus:s.mode==='unknown'?'unavailable':r.maximumDays!==null?'above-maximum':'no-finite-maximum-comparison'};
    const belowMinimum=r.minimumDays!==null && s.days<r.minimumDays;
    const aboveMaximum=r.maximumDays!==null && s.days>r.maximumDays;
    return {requirementId:s.requirementId,scheduleId:s.id,sourceRowIndex,sourceCollection:'schedules',triggerComparable:true,
      belowMinimum,aboveMaximum,daysBelowMinimum:belowMinimum?r.minimumDays-s.days:0,
      daysAboveMaximum:aboveMaximum?s.days-r.maximumDays:0,
      durationStatus:belowMinimum?'below-minimum':aboveMaximum?'above-maximum':'within-entered-bounds'};
  });
  const requirementRows=input.requirements.map((r,sourceRowIndex)=>{
    const scheduleIds=input.schedules.filter(s=>s.requirementId===r.id).map(s=>s.id).sort();
    return {...r,sourceRowIndex,scheduleIds,missingSchedule:scheduleIds.length===0,multipleSchedules:scheduleIds.length>1};
  });
  for(const row of rows) {
    const r=requirementRows.find(r=>r.id===row.requirementId);
    row.requirementSourceRowIndex=r?.sourceRowIndex??null;
    row.missingSchedule=false; row.multipleSchedules=r?.multipleSchedules??false;
  }
  for(const r of requirementRows.filter(r=>r.missingSchedule)) rows.push({requirementId:r.id,scheduleId:null,sourceRowIndex:r.sourceRowIndex,sourceCollection:'requirements',requirementSourceRowIndex:r.sourceRowIndex,triggerComparable:false,durationStatus:'missing-schedule',belowMinimum:false,aboveMaximum:false,daysBelowMinimum:null,daysAboveMaximum:null,missingSchedule:true,multipleSchedules:false});
  return {summary:{evidenceState:input.requirements.length+input.schedules.length?'supplied-evidence':'no-supplied-evidence',schedules:input.schedules.length,requirements:input.requirements.length,belowMinimum:rows.filter(r=>r.belowMinimum).length,aboveMaximum:rows.filter(r=>r.aboveMaximum).length,unavailable:rows.filter(r=>r.durationStatus==='unavailable').length,incomparableTrigger:rows.filter(r=>r.durationStatus==='incomparable-trigger').length,unresolvedRequirement:rows.filter(r=>r.durationStatus==='unresolved-requirement').length,withinEnteredBounds:rows.filter(r=>r.durationStatus==='within-entered-bounds').length,noFiniteMaximumComparison:rows.filter(r=>r.durationStatus==='no-finite-maximum-comparison').length,missingSchedules:requirementRows.filter(r=>r.missingSchedule).length,multipleSchedules:requirementRows.filter(r=>r.multipleSchedules).length},rows,details:{requirementRows,scheduleRows:input.schedules.map((s,sourceRowIndex)=>({...s,sourceRowIndex}))}};
}
