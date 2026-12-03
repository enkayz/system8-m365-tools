import {exactObject} from '../copilot-config-shared/native-validation.mjs';
const GUID=/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
function path(s,label){if(typeof s!=='string'||s.length<1||s.length>1024||/[\x00-\x1f\x7f]/.test(s)||s.startsWith('-')||s.split(/[\\/]/).includes('..'))throw new Error(`${label}: use a nonempty local path, at most 1024 characters, without control characters, .. segments or a leading dash`);return s;}
export function buildOperation(v){
 exactObject(v,['operation','environmentId','agentId','tenantId','path','output','prefix'],'Operation');
 for(const k of ['environmentId','agentId','tenantId'])if(typeof v[k]!=='string'||!GUID.test(v[k]))throw new Error(`${k}: enter an exact GUID without surrounding spaces`);
 let args,local=false;
 switch(v.operation){
 case 'list':args=['copilot','list','--environment',v.environmentId];break;
 case 'status':args=['copilot','status','--environment',v.environmentId,'--bot-id',v.agentId];break;
 case 'clone':args=['copilot','clone','--environment',v.environmentId,'--bot',v.agentId,'--output-dir',path(v.output,'Clone output root')];break;
 case 'extract-template':args=['copilot','extract-template','--environment',v.environmentId,'--bot',v.agentId,'--templateFileName',path(v.output,'Template output file')];break;
 case 'pack':
 if(typeof v.prefix!=='string'||! /^[A-Za-z][A-Za-z0-9]{1,7}$/.test(v.prefix))throw new Error('Publisher prefix: this tool accepts 2–8 ASCII letters/digits beginning with a letter; use your existing solution publisher prefix');
 args=['copilot','pack','--publisher-prefix',v.prefix,'--project-dir',path(v.path,'Workspace directory'),'--output-path',path(v.output,'Package output path')];local=true;break;
 default:throw new Error('Unsupported operation');
 }
 const identity=local?'# Local packaging: no PAC authentication or cloud request is needed.':`pac auth who
printf '%s' 'Compare the displayed identity/tenant with the expected target above. Type VERIFIED to continue: '
read -r confirmation
[[ $confirmation == VERIFIED ]] || { printf '%s\\n' 'Stopped: identity not acknowledged.' >&2; exit 2; }
# Acknowledgement is operator evidence, not machine-verified identity.`;
 const script=`#!/usr/bin/env bash
# System8 Agent Operations Builder 1.0.0 — Bash command file. Inspect before running.
# Prerequisite: separately installed PAC with these exact documented flags (pac copilot ${v.operation} --help).
# Remote reads need a separately authorized active PAC profile and target-environment privileges.
# Never supply tokens or secrets here. No automatic sign-in or tenant write.
# Clone/extract write local files: back up and use a new empty destination; no overwrite flag.
# Pack reads an existing compatible workspace and writes a solution zip; it does NOT deploy.
# Usage: bash operation.sh (plan); bash operation.sh --execute ENV_GUID TENANT_GUID
set -euo pipefail
args=(${args.map(quote).join(' ')})
printf 'PLAN ONLY — target environment %s, agent %s, expected tenant %s\\n' ${quote(v.environmentId)} ${quote(v.agentId)} ${quote(v.tenantId)}
printf 'pac'; printf ' %q' "\${args[@]}"; printf '\\n'
if [[ $# == 0 ]]; then exit 0; fi
if [[ $# != 3 || $1 != --execute || $2 != ${quote(v.environmentId)} || $3 != ${quote(v.tenantId)} ]]; then
 printf '%s\\n' 'Execution requires --execute EXACT_ENVIRONMENT_ID EXACT_TENANT_ID after your identity review.' >&2; exit 2
fi
command -v pac >/dev/null || { printf '%s\\n' 'PAC not found.' >&2; exit 127; }
${identity}
printf '%s\\n' 'Executing requested operation; PAC output and exit status follow. No completion is inferred by this file.'
pac "\${args[@]}"
`;
 return {version:'1.0.0',args,script,local};
}
