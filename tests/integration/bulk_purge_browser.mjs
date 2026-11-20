// Actual permanent deletion of QA workbook records only. Never accepts a real-system URL.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),base='http://127.0.0.1:8188'
const out=readFileSync(resolve(root,'backups/current-bulk-purge.txt'),'utf8').replace(/^\uFEFF/,'').trim(),env=Object.fromEntries(readFileSync(resolve(root,'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]}))
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],deleted=[],purges=[]
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url()===base+'/api/business-records/purge')purges.push(r.postDataJSON())})
async function api(path,method='GET',data){let headers={};if(method!=='GET')headers={'X-XSRF-TOKEN':(await (await page.request.get(base+'/api/auth/csrf')).json()).token};const r=await page.request.fetch(base+'/api/'+path,{method,headers,data});expect(r.status()).toBe(200);return r.json()}
async function confirm(){await page.getByRole('button',{name:'選択したデータを完全削除',exact:true}).click();await page.getByRole('dialog',{name:'選択データの確認'}).getByRole('button',{name:'次へ',exact:true}).click();return page.getByRole('dialog',{name:'完全削除の最終確認'})}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill('qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(env.WORKBOOK_ADMIN_PASSWORD);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 expect((await api('business-records/deleted')).total).toBe(0)
 const original=(await api('business-exports?type=packing&source=packing&size=21')).rows
 expect(original).toHaveLength(21)
 for(const row of original){const path='business-records/source/'+row.record_id,meta=await api(path);await api(path,'DELETE',{version:meta.version});deleted.push(path)}
 await page.goto(base+'/exports/deleted?scope=exports&type=source');const table=page.locator('.deleted-records .el-table'),checks=table.locator('.el-checkbox')
 await expect(table.locator('tbody tr')).toHaveCount(20);await checks.first().click();await expect(page.locator('.deleted-summary')).toContainText('選択中 20 件')
 await page.locator('.deleted-footer .el-pager').getByText('2',{exact:true}).click();await expect(page.locator('.deleted-summary')).not.toContainText('選択中');await expect(table.locator('tbody tr')).toHaveCount(1)
 await checks.first().click();await expect(page.locator('.deleted-summary')).toContainText('選択中 1 件');await page.locator('.deleted-footer .el-pager').getByText('1',{exact:true}).click();await expect(page.locator('.deleted-summary')).not.toContainText('選択中');await checks.first().click()
 await page.getByRole('button',{name:'選択したデータを完全削除',exact:true}).click();const first=page.getByRole('dialog',{name:'選択データの確認'});await expect(first).toContainText('20 件');await first.getByRole('button',{name:'キャンセル',exact:true}).click();expect(purges).toHaveLength(0)
 let final=await confirm();await expect(final.getByRole('textbox')).toHaveCount(0);await final.getByRole('button',{name:'キャンセル',exact:true}).click();expect(purges).toHaveLength(0)
 const purgeUrl=base+'/api/business-records/purge';await page.route(purgeUrl,route=>route.fulfill({status:503,json:{error:'QA temporary failure'}}),{times:1})
 final=await confirm();await final.getByRole('button',{name:'完全削除する',exact:true}).click();await expect(page.locator('.deleted-error')).toContainText('QA temporary failure');await expect(page.locator('.deleted-summary')).toContainText('選択中 20 件');expect((await api('business-records/deleted?type=source')).total).toBe(21)
 final=await confirm();const response=page.waitForResponse(r=>r.url()===purgeUrl&&r.status()===200);await final.getByRole('button',{name:'完全削除する',exact:true}).click();expect((await (await response).json()).deletedCount).toBe(20)
 await expect(table.locator('tbody tr')).toHaveCount(1);await expect(page.locator('.deleted-summary')).not.toContainText('選択中');expect(purges.at(-1).records).toHaveLength(20)
 await page.getByText('完全削除の履歴',{exact:true}).click();await expect(page.locator('.purge-history tbody tr')).toHaveCount(20);await page.locator('.purge-history').getByRole('button',{name:'履歴',exact:true}).first().click();await expect(page.getByRole('dialog',{name:/操作履歴/})).toContainText('完全削除');await page.getByRole('dialog',{name:/操作履歴/}).getByRole('button',{name:'閉じる',exact:true}).click()
 await page.screenshot({path:resolve(out,'qa-purge-history.png'),fullPage:true})
 for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:1000});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
 await page.screenshot({path:resolve(out,'qa-purge-mobile.png'),fullPage:true});expect(errors).toEqual([])
 writeFileSync(resolve(out,'browser-verification.json'),JSON.stringify({actualPurgeCount:20,selectedCurrentPageOnly:true,pageChangeClearsSelection:true,twoCancellationsNoWrites:true,typedConfirmationRequired:false,failureRetainsSelection:true,historyVisible:true,widths:[1440,768,390,320],errors},null,2));console.log('PASS: 20 actual QA records purged via UI, current-page select-all, both cancellations, button confirmations, failure preservation and retained history')
}catch(e){await page.screenshot({path:resolve(out,'qa-browser-failure.png'),fullPage:true});console.error(e.message);process.exitCode=1}
finally{for(const path of deleted){const r=await page.request.get(base+'/api/'+path);if(r.status()===200){const meta=await r.json();if(meta.deleted)await api(path+'/restore','POST',{version:meta.version})}}await browser.close()}
