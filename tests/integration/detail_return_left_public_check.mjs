// Read-only navigation through a real manual record; no edits submitted.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),base='https://graduates-sara-integral-expo.trycloudflare.com'
const env=Object.fromEntries(readFileSync(resolve(root,'.env.lab'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-detail-return-left.txt'),'utf8').replace(/^\uFEFF/,'').trim(),browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message));await page.route('**/api/**',r=>{const p=new URL(r.request().url()).pathname;return !p.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.request().method())?r.abort('blockedbyclient'):r.continue()})
async function left(){const button=page.getByRole('button',{name:'一覧に戻る',exact:true});await expect(button).toBeVisible();const b=await button.boundingBox(),p=await page.locator('.page-surface').boundingBox();expect(Math.abs(b.x-p.x)).toBeLessThan(2)}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(env.ADMIN_USER);await page.getByLabel('パスワード',{exact:true}).fill(env.ADMIN_PASSWORD);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/);const r=await page.request.get(base+'/api/business-exports?type=packing&size=100'),row=(await r.json()).rows.find(r=>r.kind==='registration');expect(row).toBeTruthy()
 for(const width of [1920,1024,390,320]){
  await page.setViewportSize({width,height:1000});await page.goto(base+'/exports/results/registration/'+row.record_id);await left();await page.getByRole('button',{name:'編集',exact:true}).click();await expect(page).toHaveURL(base+'/registrations/'+row.record_id+'/edit');await page.getByRole('button',{name:'戻る',exact:true}).click();await expect(page).toHaveURL(base+'/registrations/'+row.record_id);await left();await page.reload();await left();await page.locator('.registration-detail-actions').screenshot({path:resolve(out,'public-return-'+width+'.png')})
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,'public-verification.json'),JSON.stringify({beforeEditing:true,afterCancel:true,afterRefresh:true,leftAligned:true,widths:[1920,1024,390,320],errors},null,2));console.log('PASS: public detail return button left aligned before/after edit cancellation and refresh; four widths; no business writes')
}catch(e){await page.screenshot({path:resolve(out,'public-failure.png')});console.error(e.message.replaceAll(env.ADMIN_PASSWORD,'[redacted]'));process.exitCode=1}finally{await browser.close()}
