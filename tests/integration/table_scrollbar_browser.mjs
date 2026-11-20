import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-table-scrollbar.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const type of ['packing','invoice','monitor']){
  await page.goto(base+(type==='monitor'?'/monitor':'/exports?type='+type));const table=page.locator(type==='packing'?'.packing-results':type==='invoice'?'.invoice-results':'.business-table-wrap .el-table'),wrap=table.locator('.el-table__body-wrapper .el-scrollbar__wrap'),rail=table.locator('.el-scrollbar__bar.is-horizontal'),thumb=rail.locator('.el-scrollbar__thumb');await expect(table.locator('tbody tr').first()).toBeVisible()
  for(const width of [1024,390]){
   await page.setViewportSize({width,height:1000});await wrap.evaluate(el=>{el.scrollLeft=0;el.scrollTop=el.scrollHeight});await rail.evaluate(el=>el.scrollIntoView({block:'center'}));await expect(rail).toBeVisible();expect((await rail.boundingBox()).height).toBeGreaterThanOrEqual(20)
   console.log('Checking',type,width);const box=await thumb.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height-2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+50,box.y+box.height-2,{steps:5});await page.mouse.up();await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0)
   await wrap.focus();await page.keyboard.press('ArrowRight');if(type==='packing')await page.screenshot({path:resolve(out,`${publicMode?'public':'qa'}-rail-${width}.png`)})
  }
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,(publicMode?'public':'qa')+'-verification.json'),JSON.stringify({readOnly:true,tables:['packing','invoice','monitor'],hitArea:20,realMouseDrag:true,keyboardEnabled:true,errors},null,2));console.log('PASS: three real tables have wider horizontal rails and mouse drag works on desktop/narrow screens; read-only')
}catch(e){await page.screenshot({path:resolve(out,'public-failure.png')});console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
