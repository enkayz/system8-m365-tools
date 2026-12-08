#!/usr/bin/env python3
"""Run the complete programme suite with isolated batch evidence."""
import json, os, pathlib, re, subprocess, sys
R=pathlib.Path(__file__).resolve().parents[1]
if R.name.startswith('source-'): R=R.parent
G=R/'source-release-20261208'
E=R/'receipts/2026-12-08'
E.mkdir(parents=True,exist_ok=True)
label=sys.argv[1]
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
args=['node','--test','--test-reporter=tap',*map(str,sorted((G/'tests').glob('*.test.mjs')))]
p=subprocess.run(args,cwd=work,env=env,capture_output=True,text=True)
log=p.stdout+p.stderr;(E/(label+'-full.log')).write_text(log)
counts={name:int(re.search(r'^# '+name+r' (\d+)$',log,re.M).group(1)) for name in ['tests','pass','fail','skipped']}
result={'command':args,'cwd':str(work),'origin':origin,'exit':p.returncode,'counts':counts}
(E/(label+'-results.json')).write_text(json.dumps(result,indent=2))
print(json.dumps(result,indent=2))
assert p.returncode==0 and counts['tests']==counts['pass'] and counts['fail']==counts['skipped']==0