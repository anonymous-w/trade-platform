// Only opens and cancels confirmation. No deletion/restore/purge requests are permitted.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),live=process.argv.includes('--public'),base=live?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const out=readFileSync(resolve(root,'backups/current-simplify-notices.txt'),'utf8').replace(/^\uFEFF/,'').trim(),env=Object.fromEntries(readFileSync(resolve(root,live?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]}))
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],writes=[],dimensions=[]
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.startsWith('/api/')&&!p.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.method()))writes.push(p)})
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(live?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(live?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 const response=await page.request.get(base+'/api/business-exports?type=packing&size=100');expect(response.status()).toBe(200);const row=(await response.json()).rows.find(r=>['source','invoice-source','registration'].includes(r.kind));expect(row).toBeTruthy()
 await page.goto(base+`/exports/results/${row.kind}/${row.record_id}`);await page.getByRole('button',{name:'削除',exact:true}).click();const dialog=page.getByRole('dialog',{name:'削除の確認'});await expect(dialog).toContainText(row.contract_no);await expect(dialog.locator('.record-confirm-source,.record-confirm-note')).toHaveCount(0)
 for(const width of [3840,1920,1440,768,390,320]){
  await page.setViewportSize({width,height:900});const bounds=await dialog.locator('.el-message-box').boundingBox();expect(bounds.width).toBeLessThanOrEqual(461);expect(bounds.width).toBeLessThanOrEqual(width-31);expect(Math.abs(bounds.x+bounds.width/2-width/2)).toBeLessThan(2);expect(await dialog.locator('.el-message-box').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);await expect(dialog.getByRole('button',{name:'キャンセル',exact:true})).toBeVisible();dimensions.push({viewport:width,...bounds})
  if(width===1440){await dialog.locator('.el-message-box').screenshot({path:resolve(out,(live?'public':'qa')+'-dialog.png')});await page.screenshot({path:resolve(out,(live?'public':'qa')+'-desktop.png')})}
  if(width===390)await page.screenshot({path:resolve(out,(live?'public':'qa')+'-mobile.png')})
 }
 await dialog.getByRole('button',{name:'キャンセル',exact:true}).click();await expect(dialog).not.toBeVisible();await page.goto(base+'/exports/deleted?scope=exports');await expect(page.locator('.deleted-summary>span')).toHaveCount(1);await expect(page.locator('.deleted-summary')).not.toContainText('Excel');await expect(page.locator('.deleted-search .el-select')).toBeVisible();await expect(page.locator('.output-toolbar')).toBeVisible();await page.screenshot({path:resolve(out,(live?'public':'qa')+'-deleted-simplified.png')});expect(errors).toEqual([]);expect(writes).toEqual([])
 writeFileSync(resolve(out,(live?'public':'qa')+'-verification.json'),JSON.stringify({dimensions,errors,writes,cancelled:true},null,2));console.log('PASS:',live?'public':'isolated','compact centered confirmation from 320 to 3840 px; cancelled without business writes')
}catch(e){await page.screenshot({path:resolve(out,(live?'public':'qa')+'-failure.png')});console.error(e.message);process.exitCode=1}finally{await browser.close()}
