import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-compact-recycle-toolbar.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const path of ['/admin/deleted','/exports/deleted?scope=exports','/exports/deleted?scope=monitor']){
  await page.goto(base+path);await expect(page.getByRole('button',{name:'検索',exact:true})).toBeEnabled();const purge=page.getByRole('button',{name:'選択したデータを完全削除',exact:true}),toolbar=page.locator('.deleted-records .output-toolbar')
  for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:1000});await expect(purge).toBeDisabled();await expect(toolbar.locator('.deleted-summary')).toBeVisible();await expect(page.getByRole('button',{name:'CSV出力',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'一覧印刷',exact:true})).toHaveCount(0)
   if(width===1440){expect((await toolbar.boundingBox()).height).toBeLessThanOrEqual(42);const summary=await toolbar.locator('.output-selection').boundingBox(),action=await purge.boundingBox();expect(Math.abs(summary.y+summary.height/2-action.y-action.height/2)).toBeLessThan(2)}
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
   if(path==='/admin/deleted'&&width!==320){await page.locator('.page-heading-row').evaluate(el=>el.scrollIntoView({block:'center'}));await page.screenshot({path:resolve(out,`${publicMode?'public':'qa'}-${width}.png`)})}
  }
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,(publicMode?'public':'qa')+'-verification.json'),JSON.stringify({readOnly:true,singleDesktopToolbar:true,responsive:true,noCsvOrPrint:true,errors},null,2));console.log('PASS: recycle summary, selection and purge share one compact toolbar; narrow layouts and removed output retained; read-only')
}catch(e){console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
