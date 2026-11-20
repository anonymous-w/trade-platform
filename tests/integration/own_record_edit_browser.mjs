// Real QA UI, own-data edits and denied administrative actions. Fixture user disabled afterwards.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomBytes} from 'node:crypto'
import {execFileSync} from 'node:child_process'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),base='http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-own-record-edit.txt'),'utf8').replace(/^\uFEFF/,'').trim(),uid='qa_own_ui_'+randomBytes(4).toString('hex'),secret='Aa1!'+randomBytes(20).toString('hex')
const browser=await chromium.launch({headless:true}),admin=await browser.newPage({viewport:{width:1440,height:1000}}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],records=[]
for(const p of [admin,page])p.on('pageerror',e=>errors.push(e.message))
async function login(p,id,password){await p.goto(base+'/login');await p.getByLabel('ユーザーID',{exact:true}).fill(id);await p.getByLabel('パスワード',{exact:true}).fill(password);await p.getByRole('button',{name:'ログイン',exact:true}).click();await expect(p).toHaveURL(/\/home$/)}
async function mutate(p,path,method,data){const csrf=await (await p.request.get(base+'/api/auth/csrf')).json(),r=await p.request.fetch(base+'/api'+path,{method,data,headers:{'X-XSRF-TOKEN':csrf.token}});expect(r.ok()).toBe(true);return r.json()}
async function get(p,path){const r=await p.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
async function upload(kind,buffer,fields={},suffix=''){const csrf=await get(page,'/auth/csrf'),r=await page.request.post(base+'/api/imports/'+kind+suffix,{headers:{'X-XSRF-TOKEN':csrf.token},multipart:{...fields,file:{name:'qa-own.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer}}});expect(r.ok()).toBe(true);return r.json()}
let created=false
try{
 await login(admin,'qa_admin',env.WORKBOOK_ADMIN_PASSWORD);await mutate(admin,'/admin/users','POST',{userId:uid,userName:'QA own UI',roleCode:'USER',enabled:true,importAllowed:true,password:secret});created=true;await login(page,uid,secret)
 await page.goto(base+'/registration');await page.getByLabel('契約番号',{exact:true}).fill(uid+'-manual');await page.getByLabel('設備名称',{exact:true}).fill('Own manual machine');await page.getByLabel('数量',{exact:true}).fill('1');await page.getByRole('button',{name:'登録',exact:true}).click();await expect(page).toHaveURL(/\/registrations\/\d+\?from=registration$/)
 const manualId=Number(new URL(page.url()).pathname.split('/').at(-1));records.push({kind:'registration',id:manualId,label:'設備名称',key:'equipmentName',detail:'/registrations/'+manualId+'?from=registration'})
 await expect(page.getByRole('button',{name:'続けて登録',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'削除',exact:true})).toHaveCount(0)
 const workbooks=JSON.parse(execFileSync('python',['-c',"import json,base64,sys;from import_permission_api import files;print(json.dumps({k:base64.b64encode(v).decode() for k,v in files(sys.argv[1]).items()}))",uid],{cwd:resolve(root,'tests/integration'),encoding:'utf8'}))
 for(const [kind,b64] of Object.entries(workbooks)){
  const buffer=Buffer.from(b64,'base64'),p=await upload(kind,buffer,{},'/preview'),fields={acknowledgeReview:'true',validationToken:p.validationToken}
  if(kind==='deadlines'){fields.previewToken=p.previewToken;fields.decisions=JSON.stringify(Object.fromEntries(p.rows.map(r=>[r.data.sourceRow,r.action])))}else fields.previewHash=p.fileHash
  const saved=await upload(kind,buffer,fields);let id
  if(kind==='deadlines')id=(await get(page,'/deadlines?batch='+saved.batchId)).rows[0].permit_id
  else id=(await get(page,'/business-exports?'+new URLSearchParams({type:kind==='packing'?'packing':'invoice',source:kind==='packing'?'packing':'invoice',batch:String(saved.batchId)}))).rows[0].record_id
  const recordKind={packing:'source',invoices:'invoice-source',deadlines:'deadline'}[kind];records.push({kind:recordKind,id,label:kind==='packing'?'設備名称':kind==='invoices'?'商品名':'1年目の記録',key:kind==='packing'?'equipmentName':kind==='invoices'?'goods':'year1Text',detail:kind==='deadlines'?'/monitor/'+id:`/exports/results/${recordKind}/${id}`})
 }
 for(const record of records){
  await page.goto(base+record.detail);await expect(page.getByRole('button',{name:'削除',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'復元',exact:true})).toHaveCount(0);await page.getByRole('button',{name:'編集',exact:true}).click();await page.getByLabel(record.label,{exact:true}).fill('Own UI corrected');await page.getByRole('button',{name:'更新',exact:true}).click();await expect(page).toHaveURL(base+record.detail)
  const metadata=await get(page,`/business-records/${record.kind}/${record.id}`);expect(metadata.fields[record.key]).toBe('Own UI corrected');await page.getByText('変更履歴',{exact:true}).click();await expect(page.locator('.record-history')).toContainText(uid)
 }
 const foreign=await mutate(admin,'/export-registrations','POST',{contractNo:uid+'-admin',equipmentName:'Admin machine',quantity:'1'});await page.goto(base+'/registrations/'+foreign.id);await expect(page.getByRole('button',{name:'編集',exact:true})).toHaveCount(0);await page.goto(base+'/registrations/'+foreign.id+'/edit');await expect(page.getByLabel('契約番号',{exact:true})).toBeDisabled();await expect(page.locator('.el-alert')).toContainText('自分のデータ')
 await page.goto(base+'/admin/deleted');await expect(page.locator('.el-alert')).toContainText('管理者権限');await expect(page.locator('.admin-navigation')).toHaveCount(0)
 await page.goto(base+'/registration');await page.setViewportSize({width:390,height:950});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:resolve(out,'qa-ordinary-registration.png')});expect(errors).toEqual([])
 writeFileSync(resolve(out,'browser-verification.json'),JSON.stringify({fixtureUser:uid,recordIds:records,manualCreate:true,ownFourKindsEditAndHistory:true,noDeleteRestoreButtons:true,otherRecordNoEdit:true,otherManualEditDisabled:true,noRecycleAccess:true,narrowViewport:true,errors},null,2));console.log('PASS: actual ordinary-user manual registration, four own-data edit/history UIs, foreign-record restrictions and narrow layout')
}catch(e){await page.screenshot({path:resolve(out,'qa-failure.png')});console.error(e.message.replaceAll(secret,'[redacted]').replaceAll(env.WORKBOOK_ADMIN_PASSWORD,'[redacted]'));process.exitCode=1}finally{
 if(created){const row=(await get(admin,'/admin/users?keyword='+uid)).rows.find(r=>r.userId===uid);await mutate(admin,'/admin/users/'+uid,'PUT',{...row,enabled:false,importAllowed:false})}await browser.close()
}
