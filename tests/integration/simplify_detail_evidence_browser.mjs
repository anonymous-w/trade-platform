import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-simplify-detail-evidence.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 const cases=[]
 for(const type of ['packing','invoice']){const result=await get('/business-exports?type='+type),row=result.rows[0];if(row)cases.push('/exports/results/'+row.kind+'/'+row.record_id)}
 const monitor=await get('/deadlines');if(monitor.rows[0])cases.push('/monitor/'+monitor.rows[0].permit_id)
 const deleted=await get('/business-records/deleted');if(deleted.rows[0]){const r=deleted.rows[0];cases.push((r.kind==='deadline'?'/monitor/'+r.id:'/exports/results/'+r.kind+'/'+r.id)+'?returnTo='+encodeURIComponent('/admin/deleted'))}
 for(const [i,path] of cases.entries()){
  for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:1000});await page.goto(base+path);await expect(page.locator('.raw-source-evidence')).toHaveCount(0);const button=page.locator('#page-header-actions').getByRole('button',{name:/戻る/});await expect(button).toBeEnabled();await expect(button).toHaveCount(1)
   await expect.poll(async()=>{const b=await button.boundingBox(),h=await page.locator('.page-heading-row').boundingBox();return Math.abs(b.x+b.width-h.x-h.width)}).toBeLessThan(2)
   expect((await button.boundingBox()).y).toBeLessThan(400);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
   if(width!==320)await page.screenshot({path:resolve(out,`${publicMode?'public':'qa'}-detail-${i}-${width}.png`),fullPage:false})
   await button.click();await expect(page).toHaveURL(new RegExp(path.includes('returnTo')?'/admin/deleted$':path.startsWith('/monitor')?'/monitor$':'/exports$'));await expect(page.locator('#page-header-actions .detail-page-actions')).toHaveCount(0)
  }
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,(publicMode?'public':'qa')+'-verification.json'),JSON.stringify({readOnly:true,paths:cases,widths:[1440,390,320],errors},null,2));console.log('PASS: detail buttons upper-right, responsive and correct list/recycle returns; read-only')
}catch(e){console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
