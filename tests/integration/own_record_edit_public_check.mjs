// Read-only public UI verification. No grant, account mutation or business upload.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),base='https://graduates-sara-integral-expo.trycloudflare.com'
const env=Object.fromEntries(readFileSync(resolve(root,'.env.lab'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-own-record-edit.txt'),'utf8').replace(/^\uFEFF/,'').trim()
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],writes=[]
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.startsWith('/api/')&&!p.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.method()))writes.push(p)})
await page.route('**/api/**',r=>{const p=new URL(r.request().url()).pathname;return !p.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.request().method())?r.abort('blockedbyclient'):r.continue()})
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(env.ADMIN_USER);await page.getByLabel('パスワード',{exact:true}).fill(env.ADMIN_PASSWORD);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 const me=await (await page.request.get(base+'/api/auth/me')).json();expect(me.permissions).toContain('DATA_IMPORT')
 await page.goto(base+'/admin/users');await expect(page.getByRole('columnheader',{name:'登録・取込み',exact:true})).toBeVisible();await page.getByRole('button',{name:'ユーザー追加',exact:true}).click();const dialog=page.getByRole('dialog',{name:'ユーザー追加',exact:true});await expect(dialog.getByRole('checkbox',{name:'登録・取込みを許可',exact:true})).not.toBeChecked();await expect(dialog).toContainText('自分のデータを編集できます');await dialog.screenshot({path:resolve(out,'public-grant-dialog.png')});await dialog.getByRole('button',{name:'キャンセル',exact:true}).click()
 for(const type of ['packing','invoice','monitor']){await page.goto(base+'/import?type='+type);await expect(page.getByRole('button',{name:'プレビュー',exact:true})).toBeVisible()}
 await page.goto(base+'/registration');await expect(page.getByLabel('契約番号',{exact:true})).toBeEnabled();await page.getByRole('button',{name:'ログアウト',exact:true}).click();await expect(page).toHaveURL(/\/login$/);expect(errors).toEqual([]);expect(writes).toEqual([]);writeFileSync(resolve(out,'public-verification.json'),JSON.stringify({existingAdminLogin:true,permissionsApi:true,grantCheckboxDefaultOff:true,threeImportPanels:true,logout:true,errors,writes},null,2));console.log('PASS: public unified grant label/default, own-edit description, admin registration/import access and logout; no data writes')
}catch(e){await page.screenshot({path:resolve(out,'public-failure.png')});console.error(e.message.replaceAll(env.ADMIN_PASSWORD,'[redacted]'));process.exitCode=1}finally{await browser.close()}
