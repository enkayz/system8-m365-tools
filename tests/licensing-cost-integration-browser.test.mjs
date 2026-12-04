import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'/home/hermes/projects/system8-m365-dashboard/node_modules/playwright');
async function page(t){const b=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE||'/home/hermes/projects/system8-m365-dashboard/test-results/playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell',args:['--no-sandbox','--disable-dev-shm-usage','--single-process']});t.after(()=>b.close());const p=await b.newPage();await p.goto(process.env.LICENSING_COST_URL);await p.getByRole('button',{name:'Load example',exact:true}).click();return p;}
test('coordinator recovery: clear filters removes actual product and period drilldowns, then back restores one context',async t=>{
 const p=await page(t);
 await p.getByRole('button',{name:'Microsoft 365 E3',exact:true}).first().click();
 assert.equal(await p.locator('#invoice-rows tr').count(),2);
 await p.getByRole('button',{name:'Clear filters',exact:true}).click();
 assert.equal(await p.locator('#invoice-rows tr').count(),3);
 assert.equal(await p.locator('#currency').inputValue(),'AUD');
 await p.getByRole('button',{name:'Back one filter',exact:true}).click();
 assert.equal(await p.locator('#invoice-rows tr').count(),2);
});
test('coordinator recovery: unallocated dimension selection stays visible in filter context',async t=>{
 const p=await page(t);
 const department=p.getByRole('heading',{name:'Where · department',exact:true}).locator('..');
 await department.getByRole('button',{name:'Unallocated',exact:true}).click();
 assert.equal(await p.locator('#invoice-rows tr').count(),1);
 assert.match(await p.locator('#path').innerText(),/department: Unallocated/);
});
