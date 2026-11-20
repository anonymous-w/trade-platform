import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-recycle-hide-output.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const path of ['/admin/deleted','/exports/deleted?scope=exports','/exports/deleted?scope=monitor']){
  await page.goto(base+path);await expect(page.getByRole('button',{name:'検索',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'CSV出力',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'一覧印刷',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'選択したデータを完全削除',exact:true})).toBeDisabled()
  if(await page.locator('.deleted-records tbody .el-checkbox').count()){await page.locator('.deleted-records tbody .el-checkbox').first().click();await expect(page.getByRole('button',{name:'選択したデータを完全削除',exact:true})).toBeEnabled();await page.locator('.deleted-records tbody .el-checkbox').first().click()}
 }
 for(const path of ['/exports','/monitor']){await page.goto(base+path);await expect(page.getByRole('button',{name:'CSV出力',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'一覧印刷',exact:true})).toBeVisible()}
 expect(errors).toEqual([]);writeFileSync(resolve(out,'public-verification.json'),JSON.stringify({readOnly:true,recycleOutputRemoved:true,recycleSelectionRetained:true,businessOutputRetained:true,errors},null,2));console.log('PASS: recycle CSV/print removed, selection retained, normal business CSV/print retained; read-only')
}catch(e){console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
