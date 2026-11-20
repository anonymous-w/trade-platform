// QA creates real test records; --public is strictly read-only and uses an existing record.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),live=process.argv.includes('--public'),base=live?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,live?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-registration-return.txt'),'utf8').replace(/^\uFEFF/,'').trim()
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],writes=[],ids=[];let detailChecked=false
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const path=new URL(r.url()).pathname;if(path.startsWith('/api/')&&!path.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.method()))writes.push(path)})
async function get(path){const r=await page.request.get(base+'/api/'+path);expect(r.status()).toBe(200);return r.json()}
async function cleanForm(){await expect(page).toHaveURL(/\/registration$/);for(const label of ['契約番号','設備名称','メーカー','数量'])await expect(page.getByLabel(label,{exact:true})).toHaveValue('')}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(live?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(live?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 if(!live){
  await page.goto(base+'/registration');const stamp=Date.now()
  for(let i=0;i<2;i++){
   await cleanForm();await page.getByLabel('契約番号',{exact:true}).fill('QA-RETURN-'+stamp+'-'+i);await page.getByLabel('設備名称',{exact:true}).fill('QA continuous registration');await page.getByLabel('数量',{exact:true}).fill('1.250000');await page.getByRole('button',{name:'登録',exact:true}).click();await expect(page).toHaveURL(/\/registrations\/\d+\?from=registration$/);ids.push(Number(new URL(page.url()).pathname.split('/').at(-1)))
   await expect(page.locator('.main-menu .is-active')).toContainText('データ登録');await expect(page.locator('.el-breadcrumb')).toContainText('データ登録');await page.reload();await expect(page.getByRole('button',{name:'続けて登録',exact:true})).toBeVisible()
   await page.getByRole('button',{name:'編集',exact:true}).click();await expect(page).toHaveURL(/\/edit\?from=registration$/);await page.getByRole('button',{name:'戻る',exact:true}).click();await expect(page).toHaveURL(/\/registrations\/\d+\?from=registration$/)
   await page.screenshot({path:resolve(out,'qa-saved-'+i+'.png'),fullPage:true});await page.getByRole('button',{name:'続けて登録',exact:true}).click()
  }
  await cleanForm();expect(writes.filter(path=>path==='/api/export-registrations')).toHaveLength(2);detailChecked=true
 }else{
  const candidates=await get('business-exports?type=packing&size=100');let manual=candidates.rows.find(row=>row.kind==='registration')
  for(let pageNo=1;!manual&&pageNo*100<candidates.total;pageNo++){const data=await get('business-exports?type=packing&size=100&page='+pageNo);manual=data.rows.find(row=>row.kind==='registration')}
  if(manual){
   const before=await get('export-registrations/'+manual.record_id);await page.goto(base+'/registrations/'+manual.record_id+'?from=registration');await expect(page.locator('.el-breadcrumb')).toContainText('データ登録');await page.reload();await page.getByRole('button',{name:'編集',exact:true}).click();await expect(page).toHaveURL(/\/edit\?from=registration$/);await page.getByRole('button',{name:'戻る',exact:true}).click();await page.getByRole('button',{name:'続けて登録',exact:true}).click();await cleanForm();expect(await get('export-registrations/'+manual.record_id)).toEqual(before);detailChecked=true
  }else{await page.goto(base+'/registration');await cleanForm()}
  expect(writes).toEqual([])
 }
 await page.screenshot({path:resolve(out,(live?'public':'qa')+'-continue-form.png'),fullPage:true});await page.getByRole('button',{name:'ログアウト',exact:true}).click();await expect(page).toHaveURL(/\/login$/);expect(errors).toEqual([])
 writeFileSync(resolve(out,(live?'public':'qa')+'-verification.json'),JSON.stringify({createdIds:ids,emptyFormAfterContinue:true,moduleContext:detailChecked,refreshContext:detailChecked,writes,errors,logout:true},null,2));console.log('PASS:',live?'read-only public':'actual isolated','registration return, origin context, edit cancellation and clean form')
}catch(e){await page.screenshot({path:resolve(out,(live?'public':'qa')+'-failure.png'),fullPage:true});console.error(e.message);process.exitCode=1}finally{await browser.close()}
