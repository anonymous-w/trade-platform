import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-recycle-row-selection.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const path of ['/admin/deleted','/exports/deleted?scope=exports','/exports/deleted?scope=monitor']){
  await page.goto(base+path);await expect(page.getByRole('button',{name:'検索',exact:true})).toBeEnabled();const row=page.locator('.deleted-records tbody tr').first();if(!await row.count())continue;const checkbox=row.getByRole('checkbox'),summary=page.locator('.deleted-summary')
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});const cell=row.locator('td').nth(1);await cell.click({position:{x:12,y:12}});await expect(checkbox).toBeChecked();await expect(row).toHaveClass(/deleted-selected-row/);await expect(summary).toContainText('選択中 1 件');await cell.click({position:{x:12,y:12}});await expect(checkbox).not.toBeChecked();await expect(summary).not.toContainText('選択中')
   await row.locator('.el-checkbox').click();await expect(checkbox).toBeChecked();await cell.click({position:{x:12,y:12}});await expect(checkbox).not.toBeChecked()
  }
  await page.setViewportSize({width:1440,height:1000});const text=row.locator('td').nth(2).locator('.cell');await text.dblclick({position:{x:12,y:10}});await expect(checkbox).not.toBeChecked();await page.evaluate(()=>window.getSelection()?.removeAllRanges())
  await row.locator('td').nth(1).click({position:{x:12,y:12}});await expect(checkbox).toBeChecked();await row.getByRole('button',{name:'復元',exact:true}).click();const dialog=page.getByRole('dialog',{name:'復元の確認'});await expect(dialog).toBeVisible();await expect(checkbox).toBeChecked();await dialog.getByRole('button',{name:'キャンセル',exact:true}).click();await expect(dialog).not.toBeVisible();await expect(checkbox).toBeChecked()
  if(path==='/admin/deleted'){await page.locator('.page-heading-row').evaluate(el=>el.scrollIntoView({block:'center'}));await page.mouse.move(0,0);await page.screenshot({path:resolve(out,`${publicMode?'public':'qa'}-selected.png`)})}
  await row.getByRole('button',{name:'詳細',exact:true}).click();await expect(page).toHaveURL(/returnTo=/)
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,(publicMode?'public':'qa')+'-verification.json'),JSON.stringify({readOnly:true,rowToggle:true,checkboxNoDoubleToggle:true,selectedHighlight:true,textSelectionExcluded:true,restoreOnlyConfirmationCancelled:true,detailNavigation:true,widths:[1440,390],errors},null,2));console.log('PASS: real row select/deselect, checkbox synchronization, blue highlight, text selection exclusions, restore cancellation and details; no data mutations')
}catch(e){await page.screenshot({path:resolve(out,'failure.png')});console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
