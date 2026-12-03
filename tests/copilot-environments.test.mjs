import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewEnvironments,parseReview} from '../public/tools/copilot-environment-review/core.mjs';
const settings=v=>({EnvironmentVariables:[{SchemaName:'demo_Stage',Value:v}],ConnectionReferences:[{LogicalName:'demo_Connection',ConnectionId:'',ConnectorId:'/providers/Microsoft.PowerApps/apis/shared_github'}]});
export const example=()=>({schemaVersion:1,solution:'DemoAgent',release:'1.0.0.0',environments:[{name:'Test',target:'11111111-1111-1111-1111-111111111111',settings:settings('Test')},{name:'Production',target:'22222222-2222-2222-2222-222222222222',settings:settings('Production')}],intentions:[{kind:'EnvironmentVariables',identifier:'demo_Stage',reason:'Stage-specific value'}]});
test('same release multi-target matrix distinguishes intentional difference and unset',()=>{
 const r=reviewEnvironments(example(),true);assert.equal(r.ok,true);assert.equal(r.matrix.length,2);assert.equal(r.matrix[0].status,'intentional difference');assert.equal(r.matrix[1].status,'unset');assert.equal(r.nativeFiles.length,2);assert.equal(JSON.parse(r.bundle).schemaVersion,1);assert.equal('schemaVersion' in JSON.parse(r.nativeFiles[0].json),false);
 assert.equal(reviewEnvironments(example(),false).ok,false);
 assert.deepEqual(parseReview(r.bundle).value,example());
 const tampered=JSON.parse(r.bundle);tampered.matrix[0].status='approved';assert.equal(parseReview(JSON.stringify(tampered)).ok,false);
});
test('comparison is semantic across native object key order, not raw JSON property order',()=>{
 const x=example();x.environments[1].settings.EnvironmentVariables=[{Value:'Test',SchemaName:'demo_Stage'}];assert.equal(reviewEnvironments(x,true).matrix[0].status,'same');
});
test('review container arrays reject extra keys and foreign prototypes',()=>{
 for(const kind of ['environments','intentions'])for(const alter of [a=>{a.extra='not native';},a=>Object.setPrototypeOf(a,[])]){const x=example();alter(x[kind]);assert.equal(reviewEnvironments(x,true).ok,false);}
});
test('invalid multi-environment contracts cannot manufacture review results',()=>{
 for(const mutate of [x=>x.environments.pop(),x=>x.environments[1].target=x.environments[0].target,x=>x.environments[1].name=x.environments[0].name,x=>x.solution='',x=>x.release='',x=>x.environments[0].target=' https://demo.crm.dynamics.com',x=>x.environments[0].token='secret',x=>x.environments[0].settings.EnvironmentVariables[0].Type='Secret',x=>x.intentions[0].reason='',x=>x.intentions[0].identifier='unknown',x=>x.schemaVersion=2,x=>Object.setPrototypeOf(x,{bad:true})]){const x=example();mutate(x);assert.equal(reviewEnvironments(x,true).ok,false);}
 const x=example();x.intentions=[];assert.equal(reviewEnvironments(x,true).matrix[0].status,'unexplained difference');
 x.environments[1].settings.ConnectionReferences[0].ConnectorId='/providers/Microsoft.PowerApps/apis/shared_sharepointonline';x.intentions.push({kind:'ConnectionReferences',identifier:'demo_Connection',reason:'Different connector requires operator compatibility check'});const row=reviewEnvironments(x,true).matrix[1];assert.equal(row.status,'unset');assert.equal(row.different,true);assert.match(row.reason,/compatibility/);
});
