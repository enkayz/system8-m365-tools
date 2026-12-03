import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSettings,parseSettings,exportSettings} from '../public/tools/copilot-config-shared/native-validation.mjs';
export const fixture = () => ({EnvironmentVariables:[{SchemaName:'tst_EnvironmentType',Value:''}],ConnectionReferences:[{LogicalName:'tst_GHConn',ConnectionId:'',ConnectorId:'/providers/Microsoft.PowerApps/apis/shared_github'}]});
test('native blank draft accepted and unset fields surfaced; exact completed ID roundtrip',()=>{
 const x=fixture(); const r=validateSettings(x); assert.equal(r.ok,true); assert.equal(r.unset.length,2);
 x.ConnectionReferences[0].ConnectionId='d8beb0fb533442c6aee5c18ae164f13d'; x.EnvironmentVariables[0].Value='=1+1 <img src=x onerror=alert(1)>';
 assert.deepEqual(parseSettings(exportSettings(x)).value,x);
});
test('rejects sparse arrays, decorated arrays and foreign array prototypes without silently discarding rows',()=>{
 for(const alter of [a=>{a.length=2;},a=>{a.extra='hidden';},a=>Object.setPrototypeOf(a,[])]){const x=fixture();alter(x.EnvironmentVariables);assert.equal(validateSettings(x).ok,false);}
});
test('strict structural, exact identifier, secret metadata and bounded parsing rejection',()=>{
 const bad=[];
 let x=fixture(); delete x.EnvironmentVariables[0].Value; bad.push(x);
 x=fixture(); x.EnvironmentVariables[0].Value=3; bad.push(x);
 x=fixture(); x.EnvironmentVariables[0].Type='Secret'; bad.push(x);
 x=fixture(); x.EnvironmentVariables.push({...x.EnvironmentVariables[0]}); bad.push(x);
 x=fixture(); x.ConnectionReferences[0].LogicalName=' tst_GHConn'; bad.push(x);
 x=fixture(); x.ConnectionReferences[0].ConnectionId=' repaired '; bad.push(x);
 x=fixture(); x.ConnectionReferences[0].ConnectorId='https://wrong'; bad.push(x);
 x=fixture(); x.EnvironmentVariables=Array.from({length:201},(_,i)=>({SchemaName:'x_'+i,Value:''})); bad.push(x);
 x=fixture(); Object.setPrototypeOf(x,{polluted:true}); bad.push(x);
 for(const v of bad) assert.equal(validateSettings(v).ok,false);
 for(const text of ['{', '{"EnvironmentVariables":[],"EnvironmentVariables":[],"ConnectionReferences":[]}', '{"__proto__":{},"EnvironmentVariables":[],"ConnectionReferences":[]}', ' '.repeat(1048577), JSON.stringify({EnvironmentVariables:[{SchemaName:'x_a',Value:'é'.repeat(524288)}],ConnectionReferences:[]})]) assert.equal(parseSettings(text).ok,false);
});
