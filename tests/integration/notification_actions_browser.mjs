// QA may change fixture notifications only; --public only opens the UI and blocks all notification writes.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomBytes} from 'node:crypto'
import {execFileSync} from 'node:child_process'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),isPublic=process.argv.includes('--public'),base=isPublic?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,isPublic?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-notification-actions.txt'),'utf8').replace(/^\uFEFF/,'').trim(),adminPassword=isPublic?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD,uid='qa_notice_ui_'+randomBytes(4).toString('hex'),secret='Aa1!'+randomBytes(20).toString('hex')
const browser=await chromium.launch({headless:true}),admin=await browser.newPage({viewport:{width:1440,height:1000}}),page=isPublic?admin:await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
for(const p of new Set([admin,page]))p.on('pageerror',e=>errors.push(e.message))
if(isPublic)await page.route('**/api/**',r=>{const p=new URL(r.request().url()).pathname;return !p.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.request().method())?r.abort('blockedbyclient'):r.continue()})
async function login(p,id,password){await p.goto(base+'/login');await p.getByLabel('ユーザーID',{exact:true}).fill(id);await p.getByLabel('パスワード',{exact:true}).fill(password);await p.getByRole('button',{name:'ログイン',exact:true}).click();await expect(p).toHaveURL(/\/home$/)}
async function get(p,path){const r=await p.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
async function mutate(path,method,data){const csrf=await get(admin,'/auth/csrf'),r=await admin.request.fetch(base+'/api'+path,{method,data,headers:{'X-XSRF-TOKEN':csrf.token}});expect(r.ok()).toBe(true);return r.json()}
let created=false
try{
 await login(admin,isPublic?env.ADMIN_USER:'qa_admin',adminPassword)
 if(!isPublic){
  await mutate('/admin/users','POST',{userId:uid,userName:'QA notification UI',roleCode:'USER',enabled:true,password:secret});created=true
  const seed="from workbook_test_support import assert_isolated,sql;import sys;assert_isolated();uid=sys.argv[1];assert uid.startswith('qa_notice_ui_') and uid.replace('_','').isalnum();sql(\"INSERT INTO t_notification(recipient_id,event_key,event_type,message,read_at) SELECT '\"+uid+\"','qa-ui-'||n,'DATA_UPDATE','QA UI notification '||n,CASE WHEN n IN (2,26) THEN CURRENT_TIMESTAMP ELSE NULL END FROM generate_series(1,27) n\")"
  execFileSync('python',['-c',seed,uid],{cwd:resolve(root,'tests/integration'),encoding:'utf8'});await login(page,uid,secret)
 }
 const loaded=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/notifications'&&r.request().method()==='GET');await page.getByRole('button',{name:/^通知：未読/}).click();await loaded;const panel=page.locator('.notification-popover');await expect(panel.getByRole('button',{name:'すべて既読',exact:true})).toBeVisible();await expect(panel.getByRole('button',{name:'既読を削除',exact:true})).toBeVisible();await expect(panel.locator('.notification-list')).toHaveAttribute('aria-busy','false')
 await expect(panel).toHaveCSS('opacity','1');const before=await get(page,'/notifications/unread-count');expect(typeof before.readCount).toBe('number')
 for(const width of [1440,390,320]){await page.setViewportSize({width,height:1000});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);const box=await panel.boundingBox();expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(width+1);await panel.screenshot({path:resolve(out,`${isPublic?'public':'qa'}-notifications-${width}.png`)})}
 if(!isPublic){
  await page.setViewportSize({width:1440,height:1000});expect(before).toEqual({unreadCount:25,readCount:2});await expect(panel.locator('.notification-item')).toHaveCount(20);await panel.locator('.notification-item.unread .notification-content').first().focus();await page.keyboard.press('Enter');await expect.poll(async()=>get(page,'/notifications/unread-count')).toEqual({unreadCount:24,readCount:3});await expect(panel.locator('.notification-list')).toHaveAttribute('aria-busy','false')
  await panel.locator('.notification-item.unread').first().getByRole('button',{name:'通知を削除',exact:true}).click();await expect.poll(async()=>get(page,'/notifications/unread-count')).toEqual({unreadCount:23,readCount:3});await expect(panel.locator('.notification-list')).toHaveAttribute('aria-busy','false')
  await panel.getByRole('button',{name:'既読を削除',exact:true}).click();await expect.poll(async()=>get(page,'/notifications/unread-count')).toEqual({unreadCount:23,readCount:0});await expect(panel.locator('.notification-list')).toHaveAttribute('aria-busy','false');await expect(panel.getByRole('button',{name:'既読を削除',exact:true})).toBeDisabled();await panel.getByRole('button',{name:'以前の通知を表示',exact:true}).click();await expect(panel.locator('.notification-item')).toHaveCount(23)
  await panel.getByRole('button',{name:'すべて既読',exact:true}).click();await expect.poll(async()=>get(page,'/notifications/unread-count')).toEqual({unreadCount:0,readCount:23});await expect(panel.getByRole('button',{name:'すべて既読',exact:true})).toBeDisabled();await panel.getByRole('button',{name:'既読を削除',exact:true}).click();await expect(panel.locator('.notification-empty')).toHaveText('通知はありません');await expect(panel.getByRole('button',{name:'既読を削除',exact:true})).toBeDisabled()
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,(isPublic?'public':'qa')+'-browser-verification.json'),JSON.stringify({readOnly:isPublic,ordinaryUser:!isPublic,allReadAndClearControls:true,individualDelete:true,qaFullReadDeleteFlow:!isPublic,viewports:[1440,390,320],errors},null,2));console.log('PASS: '+(isPublic?'public read-only notification controls':'QA ordinary-user mark read/delete/clear-read/pagination/empty state')+'; responsive layout')
}catch(e){await page.screenshot({path:resolve(out,(isPublic?'public':'qa')+'-failure.png')});console.error(e.message.replaceAll(secret,'[redacted]').replaceAll(adminPassword,'[redacted]'));process.exitCode=1}finally{
 if(created){const row=(await get(admin,'/admin/users?keyword='+uid)).rows.find(r=>r.userId===uid);await mutate('/admin/users/'+uid,'PUT',{...row,enabled:false,importAllowed:false})}await browser.close()
}
