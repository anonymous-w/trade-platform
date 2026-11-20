import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-recycle-clear-selection.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const path of ['/admin/deleted','/exports/deleted?scope=exports','/exports/deleted?scope=monitor']){
  await page.goto(base+path);await expect(page.getByRole('button',{name:'検索',exact:true})).toBeEnabled();const row=page.locator('.deleted-records tbody tr').first(),clear=page.getByRole('button',{name:'選択解除',exact:true}),summary=page.locator('.deleted-summary'),purge=page.getByRole('button',{name:'選択したデータを完全削除',exact:true});await expect(clear).toHaveCount(0);if(!await row.count())continue
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});await row.locator('td').nth(1).click({position:{x:12,y:12}});await expect(clear).toBeEnabled();await expect(summary).toContainText('選択中 1 件')
   if(path==='/admin/deleted'){await page.locator('.page-heading-row').evaluate(el=>el.scrollIntoView({block:'center'}));await page.screenshot({path:resolve(out,`${publicMode?'public':'qa'}-${width}.png`)})}
   await clear.click();await expect(clear).toHaveCount(0);await expect(summary).not.toContainText('選択中');await expect(page.locator('.deleted-selected-row')).toHaveCount(0);await expect(purge).toBeDisabled()
   await page.locator('.deleted-records thead .el-checkbox').click();await expect(clear).toBeEnabled();await clear.focus();await page.keyboard.press('Enter');await expect(clear).toHaveCount(0);await expect.poll(()=>page.locator('.deleted-records input[type=checkbox]').evaluateAll(inputs=>inputs.filter(i=>i.checked).length)).toBe(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  }
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,(publicMode?'public':'qa')+'-verification.json'),JSON.stringify({readOnly:true,clearAppearsOnlyWithSelection:true,clearsAllCheckboxesAndHighlights:true,keyboardActivation:true,widths:[1440,390],errors},null,2));console.log('PASS: recycle clear selection works by mouse and keyboard, resets checks/highlights and disables purge; read-only')
}catch(e){console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
