// Actual QA UI only. Fixture account is disabled in finally; no real users are changed.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomBytes} from 'node:crypto'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),base='http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-import-permission.txt'),'utf8').replace(/^\uFEFF/,'').trim(),uid='qa_import_ui_'+randomBytes(4).toString('hex'),secret='Aa1!'+randomBytes(20).toString('hex')
const browser=await chromium.launch({headless:true}),admin=await browser.newPage({viewport:{width:1440,height:1000}}),operator=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
for(const page of [admin,operator])page.on('pageerror',e=>errors.push(e.message))
async function login(page,id,password){await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(id);await page.getByLabel('パスワード',{exact:true}).fill(password);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)}
async function mutation(path,method,data){const csrf=await (await admin.request.get(base+'/api/auth/csrf')).json();const res=await admin.request.fetch(base+'/api'+path,{method,data,headers:{'X-XSRF-TOKEN':csrf.token}});expect(res.ok()).toBe(true);return res.json()}
let created=false
try{
 await login(admin,'qa_admin',env.WORKBOOK_ADMIN_PASSWORD);await mutation('/admin/users','POST',{userId:uid,userName:'QA UI import operator',roleCode:'USER',enabled:true,password:secret});created=true
 await login(operator,uid,secret);await operator.goto(base+'/import');await expect(operator.locator('.el-alert')).toContainText('取込権限がありません')
 await admin.goto(base+'/admin/users');await admin.getByLabel('ユーザーID・氏名・メール',{exact:true}).fill(uid);await admin.getByRole('button',{name:'検索',exact:true}).click();await expect(admin.locator('.user-row-actions')).toHaveCount(1);await admin.locator('.user-row-actions').getByRole('button',{name:'編集',exact:true}).click();let dialog=admin.getByRole('dialog',{name:'ユーザー編集',exact:true});await dialog.getByText('データ取込みを許可',{exact:true}).click();await expect(dialog.getByRole('checkbox',{name:'データ取込みを許可',exact:true})).toBeChecked();await dialog.screenshot({path:resolve(out,'qa-import-grant.png')});await dialog.getByRole('button',{name:'更新',exact:true}).click();await admin.getByRole('dialog',{name:'ロール・状態の変更',exact:true}).getByRole('button',{name:'変更する',exact:true}).click();await expect(dialog).not.toBeVisible()
 await operator.reload();await expect(operator).toHaveURL(/\/login(?:\?.*)?$/);await login(operator,uid,secret)
 for(const [type,kind] of [['packing','packing'],['invoice','invoices'],['monitor','deadlines']]){
  await operator.goto(base+'/import?type='+type);await operator.locator('input[type=file]').setInputFiles(resolve(out,'fixture-'+kind+'.xlsx'));const response=operator.waitForResponse(r=>r.url().endsWith('/imports/'+kind+'/preview')&&r.request().method()==='POST');await operator.getByRole('button',{name:'プレビュー',exact:true}).click();const r=await response;expect(r.status()).toBe(200);expect((await r.json()).rowCount).toBe(1);await expect(operator.locator('.admin-navigation')).toHaveCount(0)
  if(type==='monitor'){await operator.locator('.el-table__body-wrapper .el-select').first().click();await expect(operator.getByRole('option',{name:'原資料を更新',exact:true})).toHaveCount(0);await operator.keyboard.press('Escape')}
 }
 await operator.goto(base+'/admin/deleted');await expect(operator.locator('.el-alert')).toContainText('管理者権限');expect(errors).toEqual([])
 writeFileSync(resolve(out,'browser-verification.json'),JSON.stringify({fixtureUser:uid,realGrantUi:true,ungrantedDenied:true,permissionChangeRelogin:true,allThreePreviews:true,noMonitorOverwriteOption:true,noAdminEntries:true,noRecycleAccess:true,errors},null,2));console.log('PASS: actual QA grant UI, session change, three Excel previews and administrative UI restrictions')
}catch(e){await admin.screenshot({path:resolve(out,'qa-admin-failure.png')});await operator.screenshot({path:resolve(out,'qa-operator-failure.png')});console.error(e.message.replaceAll(secret,'[redacted]').replaceAll(env.WORKBOOK_ADMIN_PASSWORD,'[redacted]'));process.exitCode=1}finally{
 if(created){const r=await admin.request.get(base+'/api/admin/users?keyword='+uid),rows=(await r.json()).rows,row=rows.find(r=>r.userId===uid);await mutation('/admin/users/'+uid,'PUT',{...row,enabled:false,importAllowed:false})}
 await browser.close()
}
