// Read-only verification of deployed UI. No record save/delete/restore/import requests.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test')
const env=Object.fromEntries(readFileSync(resolve(root,'.env.lab'),'utf8').split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]}))
const out=readFileSync(resolve(root,'backups/current-record-maintenance.txt'),'utf8').trim(),base='https://graduates-sara-integral-expo.trycloudflare.com'
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],writes=[],report=[]
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.startsWith('/api/')&&!['GET','HEAD'].includes(r.method())&&!p.startsWith('/api/auth/'))writes.push({method:r.method(),path:p})})
try{
 await page.goto(base+'/login');await expect(page.getByLabel('パスワードを保存',{exact:true})).not.toBeChecked()
 await page.getByLabel('ユーザーID',{exact:true}).fill(env.ADMIN_USER);await page.getByLabel('パスワード',{exact:true}).fill(env.ADMIN_PASSWORD);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const type of ['packing','invoice']){
  await page.goto(base+'/exports?type='+type);const table=page.locator(type==='packing'?'.packing-results':'.invoice-results');await expect(table.getByRole('columnheader',{name:'No.',exact:true})).toBeVisible();await expect(table.getByRole('columnheader',{name:'明細番号',exact:true})).toHaveCount(0)
  const data=await (await page.request.get(base+'/api/business-exports?type='+type)).json();const item=data.rows.find(r=>['source','invoice-source','registration'].includes(r.kind))
  if(item){await page.goto(base+`/exports/results/${item.kind}/${item.record_id}`);await expect(page.getByRole('button',{name:'削除',exact:true})).toBeVisible();await page.getByRole('button',{name:'編集',exact:true}).click();await expect(page.getByLabel(item.kind==='invoice-source'?'商品名':'設備名称',{exact:true})).toBeVisible();await page.screenshot({path:resolve(out,`public-${type}-edit.png`),fullPage:true})}
  report.push({type,rows:data.total,headers:true,availableDetailEditor:!!item})
 }
 await page.goto(base+'/monitor');await expect(page.getByRole('button',{name:'削除済み',exact:true})).toBeVisible()
 const monitoring=await (await page.request.get(base+'/api/deadlines')).json();if(monitoring.rows.length){const item=monitoring.rows[0];await page.goto(base+'/monitor/'+item.permit_id);await page.getByRole('button',{name:'編集',exact:true}).click();await expect(page.getByLabel('1年目の記録',{exact:true})).toBeVisible()}
 await page.goto(base+'/exports/deleted');await expect(page.getByLabel('削除済みデータの検索',{exact:true})).toBeVisible();await expect(page.locator('.el-alert--error')).toHaveCount(0)
 await page.goto(base+'/registration');for(const width of [1440,768,390]){await page.setViewportSize({width,height:1000});const input=page.getByLabel('奥行 D（mm）',{exact:true});await input.fill('z');await input.blur();const item=page.locator('.el-form-item').filter({has:input});await expect(item.locator('.el-form-item__error')).toContainText('正の数値');expect(await item.locator('.el-form-item__error').evaluate(e=>getComputedStyle(e).position)).toBe('static');await input.fill('');await input.blur()}
 await page.screenshot({path:resolve(out,'public-registration-mobile.png'),fullPage:true});await page.getByRole('button',{name:'ログアウト',exact:true}).click();await expect(page).toHaveURL(/\/login$/)
 expect(errors).toEqual([]);expect(writes).toEqual([]);writeFileSync(resolve(out,'public-verification.json'),JSON.stringify({report,monitorRows:monitoring.total,errors,writes,passwordSaveDefaultOff:true,validationWidths:[1440,768,390],logout:true},null,2));console.log('PASS: public UI, short password label, record editors, No. columns, recycle list, responsive validation and logout; no business writes')
}catch(e){await page.screenshot({path:resolve(out,'public-failure.png'),fullPage:true});console.error(e.message);process.exitCode=1}finally{await browser.close()}
