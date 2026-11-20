// Public read-only check. Business mutations are blocked.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),base='https://graduates-sara-integral-expo.trycloudflare.com'
const env=Object.fromEntries(readFileSync(resolve(root,'.env.lab'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-remove-source-badge.txt'),'utf8').replace(/^\uFEFF/,'').trim(),browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],checked=[]
page.on('pageerror',e=>errors.push(e.message));await page.route('**/api/**',r=>{const p=new URL(r.request().url()).pathname;return !p.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.request().method())?r.abort('blockedbyclient'):r.continue()})
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(env.ADMIN_USER);await page.getByLabel('パスワード',{exact:true}).fill(env.ADMIN_PASSWORD);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const view of ['packing','invoice']){
  const r=await page.request.get(base+'/api/business-exports?'+new URLSearchParams({type:view,source:view,size:'1'})),data=await r.json();expect(r.ok()).toBe(true);expect(data.rows.length).toBeGreaterThan(0);const row=data.rows[0];await page.goto(base+`/exports/results/${row.kind}/${row.record_id}`);await expect(page.locator('.detail-summary')).toBeVisible();await expect(page.locator('.summary-labels .el-tag')).toHaveCount(0);await expect(page.locator('.record-kind')).toHaveText(view==='packing'?'パッキングリスト':'インボイス');await expect(page.locator('.detail-provenance')).toBeVisible();await expect(page.getByRole('button',{name:'編集',exact:true})).toBeVisible();await page.locator('.detail-summary').screenshot({path:resolve(out,'public-'+view+'.png')});checked.push(view)
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,'public-verification.json'),JSON.stringify({checked,badgeRemoved:true,provenancePreserved:true,editEntryPreserved:true,errors},null,2));console.log('PASS: public Packing and Invoice detail badges removed; source provenance and editing retained; read-only')
}catch(e){await page.screenshot({path:resolve(out,'public-failure.png')});console.error(e.message.replaceAll(env.ADMIN_PASSWORD,'[redacted]'));process.exitCode=1}finally{await browser.close()}
