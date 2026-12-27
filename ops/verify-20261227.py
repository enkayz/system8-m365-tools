#!/usr/bin/env python3
"""Run the complete programme suite with isolated batch evidence."""
import json, os, pathlib, re, subprocess, sys
G=pathlib.Path(__file__).resolve().parents[1]
E=pathlib.Path(os.environ.get('S8_SUITE_EVIDENCE_ROOT',str(G.parent/'receipts/2026-12-27'))).resolve()
if E.is_relative_to(G): raise ValueError('Evidence must be outside the release checkout')
E.mkdir(parents=True,exist_ok=True)
label=sys.argv[1]
if not re.fullmatch(r'[a-z0-9-]{1,48}',label): raise ValueError('Invalid run label')
origin=sys.argv[2].rstrip('/')
work=E/(label+'-suite');work.mkdir(exist_ok=False)
for date in ['2026-11-19','2026-11-21','2026-11-22','2026-11-23']:
 (work/'receipts'/date).mkdir(parents=True,exist_ok=True)
pairs=[('TOOL_URL','permission-change-review'),('LICENSE_TOOL_URL','license-assignment-reconcile'),('PATH_BUDGET_TOOL_URL','sharepoint-path-budget'),('DNS_TOOL_URL','mail-dns-cutover'),('ALIAS_TOOL_URL','exchange-alias-claims'),('CHANGE_WINDOW_TOOL_URL','change-window-review'),('CREDENTIAL_TOOL_URL','credential-coverage'),('FORWARDING_TOOL_URL','forwarding-route-review'),('ATTENDANCE_TOOL_URL','teams-attendance-segment'),('BATCH_TOOL_URL','batch-response-review'),('ROOM_TOOL_URL','room-turnaround-review'),('HANDOFF_TOOL_URL','handoff-workback-calendar')]
env=dict(os.environ,**{key:origin+'/tools/'+slug+'/' for key,slug in pairs},ALIAS_EVIDENCE_DIR=str(work/'alias-evidence'),CHANGE_WINDOW_EVIDENCE_DIR=str(work/'window-evidence'),CREDENTIAL_EVIDENCE_DIR=str(work/'credential-evidence'),FORWARDING_EVIDENCE_DIR=str(work/'forwarding-evidence'),ATTENDANCE_EVIDENCE_DIR=str(work/'attendance-evidence'),BATCH_EVIDENCE_DIR=str(work/'batch-evidence'),DNS_EVIDENCE_ID=label,ROOM_EVIDENCE_DIR=str(work/'room-evidence'),HANDOFF_EVIDENCE_DIR=str(work/'handoff-evidence'),PURVIEW_ORIGIN=origin,PURVIEW_EVIDENCE_DIR=str(work/'purview-evidence'),FILTER_LINK_TOOL_URL=origin+'/tools/sharepoint-filter-link-pack/',FILTER_LINK_EVIDENCE_DIR=str(work/'filter-link-evidence'),COPILOT_ORIGIN=origin,COPILOT_EVIDENCE_DIR=str(work/'copilot-evidence'))
env.update(LICENSING_COST_URL=origin+'/tools/licensing-cost/',LICENSING_COST_EVIDENCE_DIR=str(work/'licensing-evidence'))
env.update(CSV_CHOICE_TOOL_URL=origin+'/tools/csv-choice-remap/',CSV_CHOICE_EVIDENCE_DIR=str(work/'csv-choice-evidence'))
env.update(DELEGATION_TOOL_URL=origin+'/tools/mailbox-delegation-review/',DELEGATION_EVIDENCE_DIR=str(work/'delegation-evidence'))
env.update(SHARING_LINK_TOOL_URL=origin+'/tools/sharing-link-review/',SHARING_LINK_EVIDENCE_DIR=str(work/'sharing-link-evidence'))
env.update(SCANNER_TOOL_URL=origin+'/tools/site-estate-scanner/',SCANNER_EVIDENCE_DIR=str(work/'scanner-evidence'))
env.update(SCANNER_WASM_TOOL_URL=origin+'/tools/site-estate-scanner-wasm/',SCANNER_WASM_EVIDENCE_DIR=str(work/'scanner-wasm-evidence'))
env.update(APP_CONSENT_TOOL_URL=origin+'/tools/app-consent-review/',APP_CONSENT_EVIDENCE_DIR=str(work/'app-consent-evidence'))
env.update(EXCEL_HANDOFF_TOOL_URL=origin+'/tools/excel-date-handoff/',EXCEL_HANDOFF_EVIDENCE_DIR=str(work/'excel-evidence'))
env.update(POWERPOINT_CUT_TOOL_URL=origin+'/tools/powerpoint-rehearsal-cut/',POWERPOINT_CUT_EVIDENCE_DIR=str(work/'powerpoint-cut-evidence'))
env.update(FORMS_BRANCH_TOOL_URL=origin+'/tools/forms-branch-checklist/',FORMS_BRANCH_EVIDENCE_DIR=str(work/'forms-evidence'))
env.update(EXCEL_TAB_TOOL_URL=origin+'/tools/excel-tab-rename-plan/',EXCEL_TAB_EVIDENCE_DIR=str(work/'tab-rename-evidence'))
env.update(WORD_MERGE_TOOL_URL=origin+'/tools/word-merge-field-check/',WORD_MERGE_EVIDENCE_DIR=str(work/'word-merge-evidence'))
env.update(WSP_TOOL_URL=origin+'/tools/word-section-print-range/',WSP_EVIDENCE_DIR=str(work/'section-print-evidence'))
env.update(POSTER_TOOL_URL=origin+'/tools/powerpoint-poster-scale/',POSTER_EVIDENCE_DIR=str(work/'poster-evidence'))
env.update(ROW_TOOL_URL=origin+'/tools/excel-row-highlight/',ROW_EVIDENCE_DIR=str(work/'row-evidence'))
env.update(CLIP_TOOL_URL=origin+'/tools/powerpoint-clip-captions/',CLIP_EVIDENCE_DIR=str(work/'clip-evidence'))
args=['node','--test','--test-concurrency=2','--test-reporter=tap',*map(str,sorted((G/'tests').glob('*.test.mjs')))]
p=subprocess.run(args,cwd=work,env=env,capture_output=True,text=True)
log=p.stdout+p.stderr;(E/(label+'-full.log')).write_text(log)
counts=dict((k,int(v)) for k,v in re.findall(r'^# (tests|pass|fail|skipped|cancelled|todo) (\d+)$',log,re.M))
if set(counts)!={'tests','pass','fail','skipped','cancelled','todo'}: raise ValueError('Incomplete TAP totals; see full log')
result={'command':args,'cwd':str(work),'origin':origin,'exit':p.returncode,'counts':counts}
(E/(label+'-results.json')).write_text(json.dumps(result,indent=2))
print(json.dumps(result,indent=2))
if p.returncode != 0 or counts['tests'] <= 0 or counts['tests'] != counts['pass'] or any(counts[k] for k in ('fail', 'skipped', 'cancelled', 'todo')):
 raise SystemExit('Programme test suite did not pass completely; see recorded TAP log and counts.')
