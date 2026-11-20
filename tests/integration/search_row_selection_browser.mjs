import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-search-row-selection.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const type of ['packing','invoice','monitor']){
  await page.goto(base+(type==='monitor'?'/monitor':'/exports?type='+type));const table=page.locator(type==='packing'?'.packing-results':type==='invoice'?'.invoice-results':'.search-output .el-table').first(),row=table.locator('tbody tr').first(),checkbox=row.getByRole('checkbox'),counter=page.locator('.output-selection');await expect(row).toBeVisible()
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000});const cell=row.locator('td').nth(1);await cell.click({position:{x:12,y:12}});await expect(checkbox).toBeChecked();await expect(counter).toContainText('1 件選択');await expect(row).toHaveClass(/output-selected-row/);await cell.click({position:{x:12,y:12}});await expect(checkbox).not.toBeChecked();await expect(counter).toContainText('0 件選択')
  }
  await page.setViewportSize({width:1440,height:1000});const info=await get(type==='monitor'?'/deadlines':'/business-exports?type='+type),total=info.total
  await page.getByRole('button',{name:'検索結果をすべて選択（'+total+' 件）',exact:true}).click();await expect(counter).toContainText(total+' 件選択');await row.locator('td').nth(1).click({position:{x:12,y:12}});await expect(counter).toContainText((total-1)+' 件選択');await row.locator('td').nth(1).click({position:{x:12,y:12}});await expect(counter).toContainText(total+' 件選択');await page.getByRole('button',{name:'選択解除',exact:true}).click();await expect(checkbox).not.toBeChecked()
  await row.locator('td').nth(1).click({position:{x:12,y:12}});await expect(checkbox).toBeChecked();await page.locator('.page-heading-row').evaluate(el=>el.scrollIntoView({block:'center'}));await page.mouse.move(0,0);await page.screenshot({path:resolve(out,`${publicMode?'public':'qa'}-${type}-selected.png`)})
  await row.getByRole('button',{name:'詳細',exact:true}).click();await expect(page.locator('#page-header-actions').getByRole('button',{name:'一覧に戻る',exact:true})).toBeVisible();await page.locator('#page-header-actions').getByRole('button',{name:'一覧に戻る',exact:true}).click();await expect(checkbox).toBeChecked();await expect(counter).toContainText('1 件選択')
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,(publicMode?'public':'qa')+'-verification.json'),JSON.stringify({readOnly:true,tables:['packing','invoice','monitor'],rowToggle:true,blueHighlight:true,allResultExclusions:true,detailReturnKeepsSelection:true,widths:[1440,390],errors},null,2));console.log('PASS: three real query tables toggle rows, highlight selection, preserve all-result exclusions and keep selection through details; read-only')
}catch(e){await page.screenshot({path:resolve(out,'failure.png')});console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
