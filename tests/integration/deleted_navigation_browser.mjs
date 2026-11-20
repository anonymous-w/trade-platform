// Real UI/API verification. --public is read-only; writes are hard-bound to isolated QA.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test')
const live=process.argv.includes('--public'),base=live?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188',out=readFileSync(resolve(root,'backups/current-deleted-navigation.txt'),'utf8').replace(/^\uFEFF/,'').trim()
const env=Object.fromEntries(readFileSync(resolve(root,live?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]}))
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],writes=[],deleted=[],report=[]
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const path=new URL(r.url()).pathname;if(path.startsWith('/api/')&&!path.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.method()))writes.push(path)})
async function api(path,method='GET',body){if(live&&method!=='GET')throw Error('Public check is read-only');let headers={};if(method!=='GET'){headers={'X-XSRF-TOKEN':(await (await page.request.get(base+'/api/auth/csrf')).json()).token}}
 const r=await page.request.fetch(base+'/api/'+path,{method,headers,data:body});expect(r.status()).toBe(200);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(live?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(live?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 if(!live){
  expect((await api('business-records/deleted')).total).toBe(0)
  const packing=(await api('business-exports?type=packing&source=packing&size=1')).rows[0],monitor=(await api('deadlines?size=1')).rows[0]
  for(const [kind,id] of [['source',packing.record_id],['deadline',monitor.permit_id]]){const path=`business-records/${kind}/${id}`,meta=await api(path);await api(path,'DELETE',{version:meta.version});deleted.push({path,kind,id})}
 }
 for(const item of [{path:'/exports?type=invoice',scope:'exports',type:'exports',label:'輸出管理一覧'},{path:'/monitor',scope:'monitor',type:'deadline',label:'5年間監視記載'}]){
  await page.goto(base+item.path);const entry=page.getByRole('button',{name:'削除済みデータ',exact:true});await expect(entry).toBeVisible()
  const bounds=await entry.boundingBox();expect(bounds.x).toBeGreaterThan(800)
  await page.screenshot({path:resolve(out,`${live?'public':'qa'}-${item.scope}-entry.png`),fullPage:true})
  const response=page.waitForResponse(r=>r.url().includes('/api/business-records/deleted?')&&r.request().method()==='GET');await entry.click();const data=await (await response).json();expect(data.rows.every(r=>item.type==='exports'?r.kind!=='deadline':r.kind==='deadline')).toBe(true)
  await expect(page.locator('.el-breadcrumb')).toContainText(item.label);await page.reload();await expect(page.locator('.el-breadcrumb')).toContainText(item.label)
  await page.screenshot({path:resolve(out,`${live?'public':'qa'}-${item.scope}-deleted.png`),fullPage:true})
  for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:1000});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
  await page.screenshot({path:resolve(out,`${live?'public':'qa'}-${item.scope}-deleted-mobile.png`),fullPage:true});await page.setViewportSize({width:1440,height:1000})
  if(!live){await expect(page.locator('.el-table__body-wrapper tbody tr')).toHaveCount(1);await page.getByRole('button',{name:'復元',exact:true}).click();await page.getByRole('dialog',{name:'復元の確認'}).getByRole('button',{name:'復元',exact:true}).click();await expect(page.locator('.el-table__empty-text')).toContainText('この区分の削除済みデータはありません')}
  await page.locator('.deleted-search .el-select').click();const all=page.getByRole('option',{name:'すべてのデータ',exact:true});await all.click();await expect(page).toHaveURL(/type=all/)
  await page.getByLabel('削除済みデータの検索',{exact:true}).fill('QA-NO-SUCH-RECORD');await page.getByRole('button',{name:'検索',exact:true}).click();await expect(page.locator('.el-table__empty-text')).toContainText('検索条件に一致する削除済みデータはありません')
  await page.getByRole('button',{name:'一覧に戻る',exact:true}).click();await expect(page).toHaveURL(new RegExp(item.path.split('?')[0]+'(?:\\?|$)'))
  report.push({scope:item.scope,upperRightEntry:true,serverFilter:true,refreshContext:true,responsiveWidths:[1440,768,390,320],returnToOrigin:true,realRestore:!live})
 }
 await page.getByRole('button',{name:'ログアウト',exact:true}).click();await expect(page).toHaveURL(/\/login$/);expect(errors).toEqual([]);if(live)expect(writes).toEqual([])
 writeFileSync(resolve(out,`${live?'public':'qa'}-browser-verification.json`),JSON.stringify({report,errors,writes,logout:true},null,2));console.log('PASS:',live?'read-only public':'actual isolated','entries, filtering, restore/context, narrow layout and logout')
}catch(e){await page.screenshot({path:resolve(out,`${live?'public':'qa'}-failure.png`),fullPage:true});console.error(e.message);process.exitCode=1}
finally{if(!live)for(const item of deleted){try{const meta=await api(item.path);if(meta.deleted)await api(item.path+'/restore','POST',{version:meta.version})}catch{ /* logout already done only after both restores; interrupted runs keep session */ }}await browser.close()}
