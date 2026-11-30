import {validate} from '../purview-shared/common.mjs';

export const definition = {
  "slug": "sensitivity-label-tree",
  "name": "Sensitivity Label Structure Review",
  "purpose": "Review an explicitly classic or modern label hierarchy for dangling parents, cycles and declared sibling-order ambiguity.",
  "example": {
    "scheme": "modern",
    "nodes": [
      {
        "id": "G1",
        "kind": "group",
        "parent": null,
        "rank": null,
        "name": "Confidential"
      },
      {
        "id": "L1",
        "kind": "label",
        "parent": "G1",
        "rank": 1,
        "name": "Internal"
      },
      {
        "id": "L2",
        "kind": "label",
        "parent": "G1",
        "rank": 1,
        "name": "Restricted"
      }
    ]
  },
  "limitations": [
    "Classic parent labels and modern label groups differ; never infer scheme from dates or treat a group as an applied label.",
    "No effective sensitivity, auto-label winner, justification behavior, encryption, scope compatibility or Microsoft priority-validator claims; only entered sibling order is reviewed."
  ],
  "schema": {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "type": "object",
    "additionalProperties": false,
    "required": [
      "scheme",
      "nodes"
    ],
    "properties": {
      "scheme": {
        "enum": [
          "classic",
          "modern"
        ]
      },
      "nodes": {
        "type": "array",
        "maxItems": 500,
        "items": {
          "type": "object",
          "additionalProperties": false,
          "required": [
            "id",
            "kind",
            "parent",
            "rank",
            "name"
          ],
          "properties": {
            "id": {
              "type": "string",
              "minLength": 1,
              "maxLength": 160
            },
            "kind": {
              "enum": [
                "label",
                "group"
              ]
            },
            "parent": {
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
            "rank": {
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
            "name": {
              "type": "string",
              "minLength": 1,
              "maxLength": 160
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
  input.nodes.forEach((node,index) => {
    if (ids.has(node.id)) throw new Error(`nodes[${index}].id: duplicate id`);
    ids.add(node.id);
  });

  const byId = new Map(input.nodes.map(node => [node.id, node]));
  const rows = input.nodes.map((node,sourceRowIndex) => {
    const parent = node.parent === null ? null : byId.get(node.parent);
    const findings = [];
    const wrongKind = !!parent && parent.kind !== (input.scheme === 'modern' ? 'group' : 'label');
    if ((input.scheme === 'classic' && node.kind !== 'label') ||
        (input.scheme === 'modern' && node.kind === 'group' && (node.parent !== null || node.rank !== null)) || wrongKind) findings.push('unsupported-shape');
    if (node.parent !== null && !parent) findings.push('orphan');
    if (wrongKind) findings.push('wrong-kind-parent');
    return {...node, sourceRowIndex, nodeId: node.id, scheme: input.scheme, structureFindings: findings};
  });
  const finished = new Set();
  const cycleComponents = [];
  for (const node of input.nodes) {
    if (finished.has(node.id)) continue;
    const path = []; const active = new Map(); let cursor = node.id;
    while (cursor !== null && byId.has(cursor) && !finished.has(cursor)) {
      if (active.has(cursor)) { cycleComponents.push(path.slice(active.get(cursor)).sort()); break; }
      active.set(cursor,path.length); path.push(cursor); cursor = byId.get(cursor).parent;
    }
    for (const id of path) finished.add(id);
  }
  cycleComponents.sort((a,b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  const cycleById = new Map();
  for (const component of cycleComponents) for (const id of component) cycleById.set(id,component);
  for (const row of rows) {
    row.cycleComponent = cycleById.get(row.id) || null;
    if (row.cycleComponent) row.structureFindings.push('cycle');
  }
  const buckets = new Map();
  for (const row of rows) {
    row.siblingRankFindings = []; row.duplicateRankSiblingIds = [];
    if (row.kind !== 'label') continue;
    if (row.rank === null) { row.siblingRankFindings.push('missing-rank'); continue; }
    if (!buckets.has(row.parent)) buckets.set(row.parent,new Map());
    const ranks = buckets.get(row.parent);
    if (!ranks.has(row.rank)) ranks.set(row.rank,[]);
    ranks.get(row.rank).push(row);
  }
  for (const ranks of buckets.values()) for (const siblings of ranks.values()) if (siblings.length > 1) {
    const ids = siblings.map(row => row.id).sort();
    for (const row of siblings) { row.siblingRankFindings.push('duplicate-rank'); row.duplicateRankSiblingIds = ids; }
  }
  const rowsById = new Map(rows.map(row => [row.id,row]));
  const forest = [];
  for (const row of rows) {
    const path = []; const visited = new Set(); let cursor = row; let valid = true;
    while (cursor) {
      if (visited.has(cursor.id) || cursor.structureFindings.length > 0) { valid = false; break; }
      visited.add(cursor.id); path.push(cursor.id);
      cursor = cursor.parent === null ? null : rowsById.get(cursor.parent);
    }
    row.declaredPath = valid ? path.reverse() : null;
    row.pathStatus = valid ? 'finite-declared-path' : row.structureFindings.length ? 'unavailable-invalid-structure' : 'unavailable-invalid-ancestor';
    if (valid) forest.push({nodeId: row.id, parent: row.parent, sourceRowIndex: row.sourceRowIndex, declaredPath: row.declaredPath});
  }
  const summary = {supplied: rows.length, scheme: input.scheme, evidenceStatus: rows.length ? 'supplied-evidence-only' : 'no-supplied-evidence', cycleComponents: cycleComponents.length,
    orphanNodes: rows.filter(row => row.structureFindings.includes('orphan')).length,
    wrongKindParentNodes: rows.filter(row => row.structureFindings.includes('wrong-kind-parent')).length,
    unsupportedShapeNodes: rows.filter(row => row.structureFindings.includes('unsupported-shape')).length,
    cycleNodes: rows.filter(row => row.cycleComponent !== null).length,
    missingRankNodes: rows.filter(row => row.siblingRankFindings.includes('missing-rank')).length,
    duplicateRankNodes: rows.filter(row => row.siblingRankFindings.includes('duplicate-rank')).length,
    finitePaths: forest.length};
  return {summary, rows, details: {cycleComponents, forest}};

}
