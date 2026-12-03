import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewSettings} from '../public/tools/copilot-deployment-settings/core.mjs';
const native={EnvironmentVariables:[{SchemaName:'demo_Stage',Value:'Test'}],ConnectionReferences:[]};
test('only acknowledged nonsecret native settings can be exported; blank draft remains explicit',()=>{
 assert.equal(reviewSettings(native,false).ok,false);
 const r=reviewSettings(native,true);assert.equal(r.ok,true);assert.deepEqual(JSON.parse(r.json),native);assert.equal(r.draft,false);
 assert.equal(reviewSettings({...native,EnvironmentVariables:[{SchemaName:'demo_Stage',Value:''}]},true).draft,true);
 assert.equal(reviewSettings({...native,Secret:true},true).ok,false);
});
