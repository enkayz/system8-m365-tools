export const LIMITS=Object.freeze({input:1048576,rows:2000,columns:50,distinct:100,cell:2000,output:12582912});
const bytes=s=>new TextEncoder().encode(s).length;
function validCell(s){if(typeof s!=='string'||s.length>LIMITS.cell||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(s)||/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(s))throw Error('Cells must be valid Unicode, up to 2,000 characters, with no controls except tab, CR and newline.');}
function validateData(data){
 if(!Array.isArray(data.headers)||data.headers.length<1||data.headers.length>LIMITS.columns)throw Error('Supply 1–50 comma-separated headers.');
 data.headers.forEach(validCell);
 if(data.headers.some(h=>!h.trim())||new Set(data.headers).size!==data.headers.length)throw Error('Headers must be nonblank and unique. Fix the CSV and read columns again.');
 if(!Array.isArray(data.rows)||data.rows.length<1||data.rows.length>LIMITS.rows)throw Error('Supply 1–2,000 data rows below the header.');
 for(const r of data.rows){if(!Array.isArray(r)||r.length!==data.headers.length)throw Error('Every data row must have the same number of fields as the header.');r.forEach(validCell);}
 return data;
}
export function parseCSV(text) {
 if(typeof text!=='string'||!text.length||bytes(text)>LIMITS.input)throw Error('Supply a nonempty CSV up to 1 MiB in UTF-8.');
 const source=text.replace(/^\uFEFF/,'');
 const records=[]; let row=[],cell='',quoted=false,closed=false,start=true;
 const field=()=>{row.push(cell);cell='';start=true;closed=false;};
 const record=()=>{field();records.push(row);row=[];};
 for(let i=0;i<source.length;i++) {
  const c=source[i];
  if(quoted){if(c==='"'){if(source[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
  if(c==='"'){if(!start||closed)throw Error('Unexpected quote. Quote the entire field and double embedded quotes.');quoted=true;start=false;}
  else if(c===',')field();
  else if(c==='\r'||c==='\n'){if(c==='\r'&&source[i+1]==='\n')i++;record();}
  else {if(closed)throw Error('Unexpected text after a closing quote.');cell+=c;start=false;}
 }
 if(quoted)throw Error('Unclosed quote. Close the quoted field and read columns again.');
 if(cell!==''||row.length||closed)record();
 return validateData({headers:records[0],rows:records.slice(1)});
}
function columnCheck(data,column){validateData(data);if(!Number.isInteger(column)||column<0||column>=data.headers.length)throw Error('Choose a valid column.');}
export function values(data,column){
 columnCheck(data,column);const all=new Map();
 data.rows.forEach((row,i)=>{const source=row[column];if(!all.has(source))all.set(source,{source,count:0,rows:[]});const v=all.get(source);v.count++;v.rows.push(i+2);});
 if(all.size>LIMITS.distinct)throw Error('This column has more than 100 distinct values. Choose another column or reduce the source.');
 return [...all.values()];
}
function keys(o,allowed){if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).sort().join('|')!==[...allowed].sort().join('|'))throw Error('Unsupported structure or extra fields. Use an unchanged handoff from this tool.');}
export function remap(data,column,decisions){
 const v=values(data,column);
 if(!Array.isArray(decisions)||decisions.length!==v.length)throw Error('Every exact source value needs one explicit decision.');
 const lookup=new Map();
 for(const d of decisions){keys(d,['source','action','target']);validCell(d.source);validCell(d.target);
  if(lookup.has(d.source)||!v.some(x=>x.source===d.source)||!['keep','map','blank'].includes(d.action)||(d.action==='keep'&&d.target!==d.source)||(d.action==='blank'&&d.target!=='')||(d.action==='map'&&d.target===''))throw Error('Invalid decision. Use Keep, a nonempty target, or Set blank.');
  lookup.set(d.source,d.target);
 }
 const targets=new Map();
 for(const x of v){const target=lookup.get(x.source);if(!targets.has(target))targets.set(target,[]);targets.get(target).push(x.source);}
 const merges=[...targets].filter(([,sources])=>sources.length>1).map(([target,sources])=>({target,sources}));
 let changed=0;
 const rows=data.rows.map(row=>{const copy=[...row];copy[column]=lookup.get(row[column]);if(copy[column]!==row[column])changed++;return copy;});
 return {rows,changed,merges};
}
export const VERSION='1.0.0';
function bounded(s){if(bytes(s)>LIMITS.output)throw Error('Handoff exceeds 12 MiB. Reduce the source rows or target length and review again.');return s;}
function packet(sourceCSV,column,decisions,mergeAcknowledged){
 const source=parseCSV(sourceCSV),results=remap(source,column,decisions);
 if(typeof mergeAcknowledged!=='boolean'||(results.merges.length&&!mergeAcknowledged))throw Error('Acknowledge the disclosed merges before downloading.');
 return {tool:'csv-choice-remap',version:VERSION,schema:1,sourceCSV,column,decisions:decisions.map(d=>({source:d.source,action:d.action,target:d.target})),mergeAcknowledged,results};
}
export function exportJSON(sourceCSV,column,decisions,mergeAcknowledged){return bounded(JSON.stringify(packet(sourceCSV,column,decisions,mergeAcknowledged),null,2));}
export function resumeJSON(text){
 if(typeof text!=='string'||bytes(text)>LIMITS.output)throw Error('Choose a handoff JSON up to 12 MiB.');
 let p;try{p=JSON.parse(text);}catch{throw Error('Invalid JSON. Choose a complete handoff JSON from this tool.');}
 keys(p,['tool','version','schema','sourceCSV','column','decisions','mergeAcknowledged','results']);
 if(p.tool!=='csv-choice-remap'||p.version!==VERSION||p.schema!==1)throw Error('Unsupported tool or schema version. Use a 1.0.0 handoff.');
 const computed=packet(p.sourceCSV,p.column,p.decisions,p.mergeAcknowledged);
 keys(p.results,['rows','changed','merges']);
 if(JSON.stringify(p.results)!==JSON.stringify(computed.results))throw Error('Saved results do not match the source and decisions. Restore the unchanged handoff.');
 bounded(JSON.stringify(computed));return computed;
}
function csvCell(s){const protectedValue=/^[\s\uFEFF]*[=+@-]/u.test(s)||/^[\t\r\n]/u.test(s)?"'"+s:s;return '"'+protectedValue.replaceAll('"','""')+'"';}
export function auditCSV(sourceCSV,column,decisions,mergeAcknowledged){
 const p=packet(sourceCSV,column,decisions,mergeAcknowledged),d=parseCSV(sourceCSV);
 const records=[['Source record','Column','Before','After','Changed',...d.headers.map(h=>'Original: '+h)],...d.rows.map((r,i)=>[String(i+2),d.headers[column],r[column],p.results.rows[i][column],r[column]!==p.results.rows[i][column]?'Yes':'No',...r])];
 return bounded(records.map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n');
}
