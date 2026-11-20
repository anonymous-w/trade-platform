// Real UI and real isolated API; no production mutation and no success fixtures.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json'))
const {chromium,expect}=require('@playwright/test'),base='http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]}))
const out=readFileSync(resolve(root,'backups/current-record-maintenance.txt'),'utf8').trim()
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],report=[]
page.on('pageerror',e=>errors.push(e.message))
async function get(path){const r=await page.request.get(base+'/api/'+path);expect(r.status()).toBe(200);return r.json()}
try{
 await page.goto(base+'/login');await expect(page.getByLabel('パスワードを保存',{exact:true})).not.toBeChecked()
 await page.getByLabel('ユーザーID',{exact:true}).fill('qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(env.WORKBOOK_ADMIN_PASSWORD)
 await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 const packing=(await get('business-exports?type=packing&source=packing&size=1')).rows[0],invoice=(await get('business-exports?type=invoice&source=invoice&size=1')).rows[0],monitor=(await get('deadlines?size=1')).rows[0]
 const manual=(await get('business-exports?type=packing&contract=QA-RECOVERABLE-REG')).rows.find(r=>r.kind==='registration');expect(manual).toBeTruthy()
 for(const item of [{kind:'source',id:packing.record_id,label:'設備名称',key:'equipmentName'}, {kind:'invoice-source',id:invoice.record_id,label:'商品名',key:'goods'}, {kind:'deadline',id:monitor.permit_id,label:'1年目の記録',key:'year1Text'}, {kind:'registration',id:manual.record_id,label:'設備名称',key:'equipmentName'}]){
  const path=`business-records/${item.kind}/${item.id}`,before=await get(path),detail=item.kind==='deadline'?`/monitor/${item.id}`:item.kind==='registration'?`/registrations/${item.id}`:`/exports/results/${item.kind}/${item.id}`
  await page.goto(base+detail);await page.getByRole('button',{name:'編集',exact:true}).click()
  const input=page.getByLabel(item.label,{exact:true}),original=before.fields[item.key]??'',changed=original+' QA-UI'
  await expect(input).toHaveValue(original);await input.fill(changed);await page.getByRole('button',{name:'更新',exact:true}).click();await expect(page).toHaveURL(base+detail)
  expect((await get(path)).fields[item.key]).toBe(changed)
  await page.getByRole('button',{name:'編集',exact:true}).click();await page.getByLabel(item.label,{exact:true}).fill(original);await page.getByRole('button',{name:'更新',exact:true}).click();await expect(page).toHaveURL(base+detail)
  const actions=page.locator('.record-actions');await actions.getByRole('button',{name:'削除',exact:true}).click()
  let dialog=page.getByRole('dialog',{name:'削除の確認'});await expect(dialog).toContainText(before.fields.contractNo);await dialog.getByRole('button',{name:'キャンセル',exact:true}).click();await expect(dialog).not.toBeVisible()
  expect((await get(path)).deleted).toBe(false)
  await actions.getByRole('button',{name:'削除',exact:true}).click();await page.getByRole('dialog',{name:'削除の確認'}).getByRole('button',{name:'削除',exact:true}).click();await expect(page).toHaveURL(base+'/exports/deleted')
  await expect(page.locator('.el-table')).toContainText(before.fields.contractNo);expect((await get(path)).deleted).toBe(true)
  await page.getByRole('button',{name:'復元',exact:true}).click();await page.getByRole('dialog',{name:'復元の確認'}).getByRole('button',{name:'復元',exact:true}).click()
  await expect(page.locator('.el-table__empty-text')).toContainText('削除済みのデータはありません');expect((await get(path)).deleted).toBe(false)
  await page.goto(base+detail);await page.getByText('変更履歴',{exact:true}).click();await expect(page.locator('.record-history')).toContainText('復元')
  await page.screenshot({path:resolve(out,`${item.kind}-maintained.png`),fullPage:true})
  for(const width of [1440,768,390]){await page.setViewportSize({width,height:950});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
  await page.setViewportSize({width:1440,height:1000});report.push({kind:item.kind,id:item.id,realUiEdit:true,deleteCancel:true,deleteRestore:true,auditVisible:true,responsive:true});console.log(item.kind,'real browser maintenance passed')
 }
 await page.getByRole('button',{name:'ログアウト',exact:true}).click();await expect(page).toHaveURL(/\/login$/);expect(errors).toEqual([])
 writeFileSync(resolve(out,'browser-verification.json'),JSON.stringify({report,errors,logout:true},null,2));console.log('PASS: all four record types through actual UI and API')
}catch(e){await page.screenshot({path:resolve(out,'maintenance-browser-failure.png'),fullPage:true});console.error(e.message);process.exitCode=1}finally{await browser.close()}
