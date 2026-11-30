import {validate} from '../purview-shared/common.mjs';
export const definition = {
  "slug": "purview-classifier-dependencies",
  "name": "Purview Classifier Dependency Review",
  "purpose": "Trace declared rule-to-classifier and classifier-to-resource dependencies for missing references and change-impact paths.",
  "example": {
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
  },
  "limitations": [
    "Custom dependency inventory, not native XML/regex import or classifier execution. No credential values, keyword dictionaries, regex bodies or training content accepted.",
    "No content-detection, native support, safe deletion or full tenant dependency claim. Built-ins/external resources omitted from the inventory appear unresolved, not nonexistent."
  ],
  "schema": {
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
};
function rejectControlTokens(value) {
  if (typeof value === 'string' && /\p{Cc}/u.test(value)) throw new Error('Control character in input token');
  if (value !== null && typeof value === 'object') for (const child of Object.values(value)) rejectControlTokens(child);
}
export function evaluate(input) {
  validate(input,definition.schema);
  rejectControlTokens(input);
  if(new Set(input.nodes.map(n=>n.id)).size!==input.nodes.length) throw new Error('Duplicate node IDs');
  if(new Set(input.changedIds).size!==input.changedIds.length) throw new Error('Duplicate changed IDs');
  const edgeKeys=new Map();
  for(const e of input.edges){if(!edgeKeys.has(e.fromId))edgeKeys.set(e.fromId,new Set());const targets=edgeKeys.get(e.fromId);if(targets.has(e.toId))throw new Error('Duplicate edges');targets.add(e.toId);}
  const nodes=new Map(input.nodes.map((n,i)=>[n.id,{...n,sourceRowIndex:i}]));
  const forward=new Map(input.nodes.map(n=>[n.id,[]]));
  const reverse=new Map(input.nodes.map(n=>[n.id,[]]));
  for(const e of input.edges) if(nodes.has(e.fromId)&&nodes.has(e.toId)) {
    forward.get(e.fromId).push(e.toId);reverse.get(e.toId).push(e.fromId);
  }
  for(const values of [...forward.values(),...reverse.values()]) values.sort();
  let pathNodeEntries=0;
  const rows=input.changedIds.map((changedId,sourceRowIndex)=>{
    if(!nodes.has(changedId)) return {changedId,sourceRowIndex,status:'unavailable',affectedSuppliedRuleIds:[],shortestPaths:[]};
    const next=new Map([[changedId,null]]),queue=[changedId];
    for(let i=0;i<queue.length;i++) for(const parent of reverse.get(queue[i])??[]) if(!next.has(parent)) {next.set(parent,queue[i]);queue.push(parent);}
    const affectedSuppliedRuleIds=[...next.keys()].filter(id=>nodes.get(id)?.kind==='rule').sort();
    const shortestPaths=affectedSuppliedRuleIds.map(ruleId=>{const path=[];let id=ruleId;while(id!==null){if(++pathNodeEntries>50000)throw new Error('Total path-node entries exceed 50000; results blocked');path.push(id);id=next.get(id);}return {ruleId,path};});
    return {changedId,sourceRowIndex,status:'available',affectedSuppliedRuleIds,shortestPaths};
  });
  // Iterative Kosaraju: each known vertex and valid edge visited finitely.
  const visited=new Set(),finish=[];
  for(const root of [...nodes.keys()].sort()) if(!visited.has(root)) {
    visited.add(root);const stack=[[root,0]];
    while(stack.length) {
      const frame=stack[stack.length-1],children=forward.get(frame[0]);
      if(frame[1]<children.length) {const child=children[frame[1]++];if(!visited.has(child)){visited.add(child);stack.push([child,0]);}}
      else {finish.push(frame[0]);stack.pop();}
    }
  }
  const assigned=new Set(),cycleComponents=[];
  for(const root of finish.reverse()) if(!assigned.has(root)) {
    const component=[],stack=[root];assigned.add(root);
    while(stack.length) {const id=stack.pop();component.push(id);for(const parent of reverse.get(id)) if(!assigned.has(parent)){assigned.add(parent);stack.push(parent);}}
    component.sort();if(component.length>1 || forward.get(root).includes(root)) cycleComponents.push(component);
  }
  cycleComponents.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
  const reached=new Set(input.nodes.filter(n=>n.kind==='rule').map(n=>n.id));
  const pending=[...reached];for(let i=0;i<pending.length;i++) for(const id of forward.get(pending[i])) if(!reached.has(id)){reached.add(id);pending.push(id);}
  const unreachableFromSuppliedRules=[...nodes.keys()].filter(id=>!reached.has(id)).sort();
  const inbound=new Set(input.edges.map(e=>e.toId));
  const zeroInboundNonRuleIds=input.nodes.filter(n=>n.kind!=='rule'&&!inbound.has(n.id)).map(n=>n.id).sort();
  const missingReferences=input.edges.map((e,sourceRowIndex)=>({...e,sourceRowIndex,missingEndpointIds:[...new Set([e.fromId,e.toId].filter(id=>!nodes.has(id)))].sort()})).filter(e=>e.missingEndpointIds.length);
  return {summary:{evidenceState:input.nodes.length+input.edges.length+input.changedIds.length?'supplied-evidence':'no-supplied-evidence',changed:rows.length,nodes:input.nodes.length,edges:input.edges.length,unavailableChanges:rows.filter(r=>r.status==='unavailable').length,cycleComponents:cycleComponents.length,unreachableNodes:unreachableFromSuppliedRules.length,zeroInboundNonRuleNodes:zeroInboundNonRuleIds.length,emittedPathNodeEntries:pathNodeEntries,missingReferences:missingReferences.length},rows,details:{unreachableFromSuppliedRules,zeroInboundNonRuleIds,cycleComponents,missingReferences,edgeRows:input.edges.map((e,sourceRowIndex)=>({...e,sourceRowIndex})),nodeRows:[...nodes.values()]}};
}
