// Read-only UI verification; destructive API calls are blocked.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicCheck=process.argv.includes('--public'),base=publicCheck?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicCheck?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-recycle-detail-return.txt'),'utf8').replace(/^\uFEFF/,'').trim(),password=publicCheck?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],writes=[],checked=[]
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.startsWith('/api/')&&!p.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.method()))writes.push(p)})
await page.route('**/api/**',r=>{const p=new URL(r.request().url()).pathname;return !p.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.request().method())?r.abort('blockedbyclient'):r.continue()})
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicCheck?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(password);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 const response=await page.request.get(base+'/api/business-records/deleted?type=all&page=0'),data=await response.json();expect(response.ok()).toBe(true);expect(data.rows.length).toBeGreaterThan(0)
 const samples=[...new Map(data.rows.map(row=>[row.kind,row])).values()]
 for(const entry of ['/admin/deleted','/exports/deleted?scope=exports','/exports/deleted?scope=monitor']){
  for(const row of samples){
   const origin=entry+(entry.includes('?')?'&':'?')+new URLSearchParams({type:row.kind,keyword:row.contract_no||'',page:'1'});await page.goto(base+origin);await expect(page.locator('.deleted-actions')).not.toHaveCount(0);const before=new URL(page.url()).pathname+new URL(page.url()).search
   await page.locator('.deleted-actions').first().getByRole('button',{name:'詳細',exact:true}).click();await expect(page.getByRole('button',{name:'削除済みデータに戻る',exact:true})).toBeVisible();expect(new URL(page.url()).searchParams.get('returnTo')).toBe(before);await page.reload();await page.getByRole('button',{name:'削除済みデータに戻る',exact:true}).click();await expect(page).toHaveURL(base+before);await expect(page.getByLabel('削除済みデータの検索',{exact:true})).toHaveValue(row.contract_no||'')
   await page.locator('.deleted-actions').first().getByRole('button',{name:'詳細',exact:true}).click();await expect(page.getByRole('button',{name:'削除済みデータに戻る',exact:true})).toBeVisible();await page.locator('.el-breadcrumb').getByText('削除済みデータ',{exact:true}).click();await expect(page).toHaveURL(base+before);checked.push({entry,kind:row.kind,refreshReturn:true,breadcrumbReturn:true})
  }
 }
 await page.locator('.deleted-records .el-table .el-checkbox').nth(1).click();await page.getByRole('button',{name:'選択したデータを完全削除',exact:true}).click();const dialog=page.getByRole('dialog',{name:'選択データの確認'});await expect(dialog).toContainText('選択した 1 件');await expect(dialog.locator('ul,li')).toHaveCount(0);await dialog.screenshot({path:resolve(out,(publicCheck?'public':'qa')+'-compact-confirm.png')});await dialog.getByRole('button',{name:'キャンセル',exact:true}).click();expect(errors).toEqual([]);expect(writes).toEqual([])
 writeFileSync(resolve(out,(publicCheck?'public':'qa')+'-verification.json'),JSON.stringify({checked,summaryListRemoved:true,confirmationCancelled:true,errors,writes},null,2));console.log('PASS: '+(publicCheck?'public':'QA')+' recycle detail refresh/button/breadcrumb return, preserved filters; concise confirmation; no data writes')
}catch(e){await page.screenshot({path:resolve(out,(publicCheck?'public':'qa')+'-failure.png')});console.error(e.message.replaceAll(password,'[redacted]'));process.exitCode=1}finally{await browser.close()}
