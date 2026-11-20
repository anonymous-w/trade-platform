// Public UI read-only check. Never submits the final purge confirmation.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),base='https://graduates-sara-integral-expo.trycloudflare.com'
const env=Object.fromEntries(readFileSync(resolve(root,'.env.lab'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-bulk-purge.txt'),'utf8').replace(/^\uFEFF/,'').trim()
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],writes=[],report=[]
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const path=new URL(r.url()).pathname;if(path.startsWith('/api/')&&!path.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.method()))writes.push(path)})
await page.route(base+'/api/business-records/purge',r=>r.abort('blockedbyclient'))
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(env.ADMIN_USER);await page.getByLabel('パスワード',{exact:true}).fill(env.ADMIN_PASSWORD);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const scope of ['exports','monitor']){
  await page.goto(base+'/exports/deleted?scope='+scope);const table=page.locator('.deleted-records .el-table'),response=await page.request.get(base+'/api/business-records/deleted?type='+(scope==='exports'?'exports':'deadline'));expect(response.status()).toBe(200);const data=await response.json();const button=page.getByRole('button',{name:'選択したデータを完全削除',exact:true})
  await expect(table.locator('thead .el-checkbox')).toBeVisible();await expect(button).toBeDisabled()
  if(data.rows.length){await table.locator('thead .el-checkbox').click();await expect(page.locator('.deleted-summary')).toContainText('選択中 '+data.rows.length+' 件');await button.click();await page.getByRole('dialog',{name:'選択データの確認'}).getByRole('button',{name:'次へ',exact:true}).click();const final=page.getByRole('dialog',{name:'完全削除の最終確認'});await expect(final).toContainText('復元できません');await final.getByRole('button',{name:'キャンセル',exact:true}).click()}
  await page.getByText('完全削除の履歴',{exact:true}).click();await expect(page.locator('.purge-history .el-alert--error')).toHaveCount(0);await expect(page.locator('.purge-history .el-table')).toBeVisible()
  await page.screenshot({path:resolve(out,'public-'+scope+'-selection.png'),fullPage:true})
  for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:1000});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}await page.setViewportSize({width:1440,height:1000});report.push({scope,rows:data.rows.length,selection:true,confirmationCancelled:data.rows.length>0,history:true})
 }
 await page.getByRole('button',{name:'ログアウト',exact:true}).click();await expect(page).toHaveURL(/\/login$/);expect(errors).toEqual([]);expect(writes).toEqual([]);writeFileSync(resolve(out,'public-verification.json'),JSON.stringify({report,errors,writes,logout:true},null,2));console.log('PASS: public checkbox, current-page selection, confirmation cancellation, history and narrow layout; no business writes')
}catch(e){await page.screenshot({path:resolve(out,'public-failure.png'),fullPage:true});console.error(e.message);process.exitCode=1}finally{await browser.close()}
