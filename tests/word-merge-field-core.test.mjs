// Synthetic field labels and headings only. No recipient lists or Office access.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as tool from '../public/tools/word-merge-field-check/core.mjs';
const {compare} = tool;

test('exact names are case-sensitive, keep literal spaces, and refer to numbered sources', () => {
  const r = compare('« Acct  ID »\r\nCode\nCode\n', 'Code\t Acct  ID \r\n');
  assert.deepEqual(r.fields, [
    {name:' Acct  ID ', lines:[1], status:'exact', columns:[2]},
    {name:'Code', lines:[2,3], status:'exact', columns:[1]}
  ]);
  assert.equal(compare('Code','code').fields[0].columns.length, 0);
  assert.equal(compare('É','E\u0301').fields[0].columns.length, 0);
});

test('a second Excel record, even empty, blocks comparison without repeating the record', () => {
  for (const row of ['Key\nnot-a-heading','Key\rnot-a-heading','Key\r\nnot-a-heading\tignored\r\n','Key\n\n','Key\r\n\r\n']) {
    assert.throws(() => compare('Key',row), e => e.input === 'headers' && /one.*row/i.test(e.message) && !e.message.includes('not-a-heading'));
  }
  assert.equal(compare('Key','Key\r\n').fields[0].status,'exact');
});

test('blank or multi-column Word entries and blank Excel cells block the whole check at their position', () => {
  for (const [fields,headers,input,reason] of [
    ['','A','fields',/enter/i],['A','','headers',/paste/i],['A\n\nB','A','fields',/line 2.*blank/i],
    ['A\n \n','A','fields',/line 2.*blank/i],['«»','A','fields',/line 1.*blank/i],
    ['A\nB\tC','A','fields',/line 2.*tab/i],['A','\tA','headers',/column 1.*blank/i],
    ['A','A\t \tB','headers',/column 2.*blank/i],['A','A\t\r\n','headers',/column 2.*blank/i]
  ]) assert.throws(() => compare(fields,headers), e => e.input === input && reason.test(e.message));
});

test('reject field codes, switches, partial display wrappers and composite fields without renaming lookalike identifiers', () => {
  for (const unsupported of ['{ MERGEFIELD Code }','MERGEFIELD "Code"','Code \\* MERGEFORMAT', '«Code','Cost»','«A» «B»', ' «Code» ', '«AddressBlock»','Address Block','GREETINGLINE','«Greeting Line»','«Next Record»','IF «A» = 1', '\u0013MERGEFIELD A\u0014A\u0015']) {
    assert.throws(() => compare('Valid\n'+unsupported,'Valid'), e => e.input === 'fields' && /line 2.*(individual|field code|display|control)/i.test(e.message), unsupported);
  }
  for (const literal of ['ADDRESS_BLOCK','Greeting_Line','AddressBlock2','Next','If','Date','MERGEFIELD_ID','Met A/B','"Quoted"','__proto__','constructor',' A:B  ', 'Café','<b>Label</b>','Owner\\Group']) {
    const r = compare(literal, literal);
    assert.equal(r.fields[0].name,literal); assert.equal(r.fields[0].status,'exact');
  }
});

test('duplicate headings are reported even if unreferenced; an ambiguous exact field never picks a column', () => {
  const r = compare('Code\nAbsent','Code\t__proto__\tCode\tOther\t__proto__');
  assert.deepEqual(r.fields.map(f => [f.name,f.status,f.columns]),[['Code','ambiguous-exact',[1,3]],['Absent','missing',[]]]);
  assert.deepEqual(r.duplicates,[{name:'Code',columns:[1,3]},{name:'__proto__',columns:[2,5]}]);
  assert.deepEqual(r.headings,['Code','__proto__','Code','Other','__proto__']);
  assert.deepEqual(r.unused,[2,4,5]);
});

test('spelling suggestions show every candidate column, never create a use, and never erase an exact match', () => {
  const r = compare('Account ID\nExact\nKey\nA-B\n___', 'account_id\tAccountID \tExact\tEXACT\tKEY\tAB\t_');
  assert.deepEqual(r.fields.map(f => [f.status,f.columns,f.suggestions ?? []]), [
    ['ambiguous-similar',[],[1,2]],['exact',[3],[4]],['similar',[],[5]],['missing',[],[]],['missing',[],[]]
  ]);
  assert.deepEqual(r.unused,[1,2,4,5,6,7]);
  assert.deepEqual(compare('name','NAME\tNAME').fields[0].suggestions,[1,2]);
  assert.equal(compare('A','Ａ').fields[0].status,'missing');
});

test('reject unreadable or ambiguous text and oversized input rather than truncating or exporting it', () => {
  const max = 'k'.repeat(128), many = Array.from({length:128},(_,i) => String(i));
  assert.equal(compare(`«${max}»`,max).fields[0].name,max);
  assert.equal(compare(many.join('\n'),many.join('\t')).fields.length,128);
  for (const [fields,headers,input,msg] of [
    [null,'A','fields',/text/i], ['A',null,'headers',/text/i], ['a'.repeat(20001),'A','fields',/20,000/], ['A','a'.repeat(20001),'headers',/20,000/],
    [many.concat('x').join('\n'),'A','fields',/128/], ['A',many.concat('x').join('\t'),'headers',/128/],
    [max+'x','x','fields',/line 1.*128/i], ['x',max+'x','headers',/column 1.*128/i],
    ['A\rB','A','fields',/line 1/i], ['Q','A\tK\u202eY','headers',/column 2/i], ['A\u2028B','A','fields',/line 1/i], ['A','A\u0000','headers',/column 1/i],
    ['A\u200bB','A','fields',/line 1/i],['A','\ud800','headers',/column 1/i], ['A','"A\tB"','headers',/column 1.*quot/i]
  ]) assert.throws(() => compare(fields,headers), e => e.input === input && msg.test(e.message));
  assert.equal(compare('A,B','A,B').fields[0].status,'exact');
});

test('TXT gives exact findings, source locations and a usable manual Word preview checklist', () => {
  const data = compare('A\nCode\nAbsent\nA\n Total \nID', 'A\tcode\tCODE\tOther\t Total \tID\tID');
  const text = tool.checklist(data,new Date('2026-12-22T01:02:03Z'));
  for (const pattern of [/Word Merge Field Check.*1\.0\.0/,/2026-12-22/,/names only/i,
    /Word lines 1, 4.*"A".*Exact.*column 1/i,/Word line 2.*"Code".*no exact.*column 2 "code".*column 3 "CODE"/i,
    /Word line 3.*"Absent".*missing/i,/Word line 5.*" Total ".*column 5/i,/Word line 6.*ambiguous.*columns 6, 7/i,
    /duplicate headings[\s\S]*"ID".*columns 6, 7/i,/unused headings[\s\S]*column 4 "Other"/i,
    /suggestions.*not.*bindings/i,/unused.*(?:keep|leave)/i,/select recipients/i,/correct worksheet/i,
    /preview results/i,/next.*previous|previous.*next/i,/blank/i,/date.*number/i,/expected value/i,
    /address block.*greeting line.*match fields/i,/stop before finish & merge/i]) assert.match(text,pattern);
  const unusual = 'Quo"te\\x';
  assert.ok(tool.checklist(compare(unusual,unusual)).includes(JSON.stringify(unusual)));
});

test('recognizable Word rule instructions are not missing names; ordinary names resembling instructions stay literal', () => {
  for (const code of ['IF Code = "A" "Yes" "No"','NEXTIF Code <> 0','SKIPIF Code = 0','MERGEFIELD "A" \\b "prefix"','MERGESEQ \\* Arabic','Name\\* MERGEFORMAT','Code\\@ "yyyy"','«NextRecordIf»','«SkipIf»']) {
    assert.throws(() => compare(code,code),e => e.input === 'fields' && /line 1.*individual/i.test(e.message),code);
  }
  for (const name of ['IF Approved','NextRecordNumber','Title#','Name_Suffix','MERGEFIELD.Status','Invoice\\Code']) {
    assert.equal(compare(name,name).fields[0].name,name);
  }
  assert.equal(compare('«Value»','«Value»').fields[0].status,'missing');
});

test('ambiguous Excel quoting never splits an embedded tab into fictitious columns', () => {
  for (const text of ['"Has""\tTab"\tKey','Key\t"Open','"A""B"\tKey']) {
    assert.throws(() => compare('Key',text),e => e.input === 'headers' && /quot/i.test(e.message));
  }
  for (const literal of ['"Cost"','Cost"Center','A;B','A/B']) assert.equal(compare(literal,literal).fields[0].status,'exact');
});

test('bound a label before attempting to interpret Word instruction syntax', () => {
  assert.throws(() => compare('MERGEFIELD '+ 'A'.repeat(9000),'A'),e => /line 1.*128/i.test(e.message));
  assert.throws(() => compare('IF '+ ' '.repeat(12000)+'K','A'),e => /line 1.*128/i.test(e.message));
});

test('a standalone checklist tells the reader which positions and quoted spellings they are seeing', () => {
  const r = compare('A"B\nOwner\\Group','A"B\tOwner\\Group');
  const text = tool.checklist(r);
  assert.match(text,/line and column numbers start at 1 in the pasted inputs/i);
  assert.ok(text.includes(String.raw`\" is a literal quote`)); assert.ok(text.includes(String.raw`\\ is a literal backslash`));
  assert.ok(text.includes(JSON.stringify(r.fields[0].name))); assert.ok(text.includes(JSON.stringify(r.fields[1].name)));
});

test('all reported positions agree with an independent scan of the two pasted sources', () => {
  const fields = ['X','P _','k','Café','cafe\u0301','missing','X','¿Código?','123','_','__proto__','Constructor'];
  const headers = ['p','X','¿código?','x','K','X',' p_','Cafe\u0301','Unused','123 ','__','__proto__','CONSTRUCTOR','Unused'];
  const r = compare(fields.join('\r\n'),headers.join('\t')+'\r\n');
  const numbered = (xs, test) => xs.map((s,i) => test(s) ? i+1 : 0).filter(Boolean);
  const clean = s => [...s].filter(c => c !== ' ' && c !== '_').join('').toLowerCase();
  assert.deepEqual(r.fields.map(f => f.name), [...new Set(fields)]);
  for (const f of r.fields) {
    const exact = numbered(headers, h => h === f.name);
    const similar = numbered(headers, h => h !== f.name && clean(h) !== '' && clean(h) === clean(f.name));
    assert.deepEqual(f.lines,numbered(fields,s => s === f.name)); assert.deepEqual(f.columns,exact);
    assert.deepEqual(f.suggestions ?? [],similar);
    assert.equal(f.status, exact.length > 1 ? 'ambiguous-exact' : exact.length ? 'exact' : similar.length > 1 ? 'ambiguous-similar' : similar.length ? 'similar' : 'missing');
  }
  assert.deepEqual(r.unused,numbered(headers,h => !fields.includes(h)));
  assert.deepEqual(r.duplicates,[{name:'X',columns:[2,6]}, {name:'Unused',columns:[9,14]}]);
});
