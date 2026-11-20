import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-detail-top-return.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 await page.goto(base+'/admin/deleted');await expect(page.getByRole('button',{name:'検索',exact:true})).toBeEnabled();await page.getByLabel('削除済みデータの検索',{exact:true}).fill('q');const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/business-records/deleted'&&new URL(r.url()).searchParams.get('keyword')==='q');await page.getByRole('button',{name:'検索',exact:true}).click();const data=await (await response).json();await expect(page.locator('.deleted-footer .el-pagination__total')).toContainText(String(data.total));await page.locator('.deleted-records thead .el-checkbox').click();console.log(JSON.stringify({apiTotal:data.total,rows:data.rows.length,toolbar:await page.locator('.output-toolbar').innerText(),footer:await page.locator('.deleted-footer').innerText()}))
}catch(e){console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
