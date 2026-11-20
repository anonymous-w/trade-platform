// Read-only wording check; no account or business mutations.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),live=process.argv.includes('--public'),base=live?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,live?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-account-status-wording.txt'),'utf8').replace(/^\uFEFF/,'').trim(),password=live?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],writes=[]
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const path=new URL(r.url()).pathname;if(path.startsWith('/api/')&&!path.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.method()))writes.push(path)})
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(live?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(password);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 await page.goto(base+'/admin/users');await expect(page.getByRole('columnheader',{name:'アカウント状態',exact:true})).toBeVisible();await expect(page.getByRole('columnheader',{name:'利用状態',exact:true})).toHaveCount(0)
 await page.locator('.user-search .el-select').last().click();for(const label of ['利用可能','利用停止'])await expect(page.getByRole('option',{name:label,exact:true})).toBeVisible();await page.keyboard.press('Escape')
 await page.getByLabel('ユーザーID・氏名・メール',{exact:true}).fill(live?env.ADMIN_USER:'qa_admin');await page.getByRole('button',{name:'検索',exact:true}).click();await expect(page.locator('.user-row-actions')).toHaveCount(1);await expect(page.locator('.el-table__body-wrapper .el-tag')).toHaveText('利用可能')
 await page.locator('.user-row-actions').getByRole('button',{name:'編集',exact:true}).click();const dialog=page.getByRole('dialog',{name:'ユーザー編集',exact:true});await expect(dialog.getByLabel('アカウント状態',{exact:true})).toBeVisible();await expect(dialog.locator('.el-select').last()).toContainText('利用可能');await dialog.getByRole('button',{name:'キャンセル',exact:true}).click();await page.screenshot({path:resolve(out,(live?'public':'qa')+'-account-status.png')})
 expect(errors).toEqual([]);expect(writes).toEqual([]);writeFileSync(resolve(out,(live?'public':'qa')+'-verification.json'),JSON.stringify({label:'アカウント状態',options:['利用可能','利用停止'],lockedLabelRetained:'一時ロック',errors,writes},null,2));console.log('PASS:',live?'public':'isolated','clear account status header/filter/form wording; no account writes')
}catch(e){await page.screenshot({path:resolve(out,(live?'public':'qa')+'-failure.png')});console.error(e.message.replaceAll(password,'[redacted]'));process.exitCode=1}finally{await browser.close()}
