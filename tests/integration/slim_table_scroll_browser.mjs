import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-slim-table-scroll.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const type of ['packing','invoice','monitor']){
  await page.goto(base+(type==='monitor'?'/monitor':'/exports?type='+type));const table=page.locator(type==='packing'?'.packing-results':type==='invoice'?'.invoice-results':'.business-table-wrap .el-table'),wrap=table.locator('.el-table__body-wrapper .el-scrollbar__wrap'),rail=page.getByRole('slider',{name:'表を左右に移動'});await expect(table.locator('tbody tr').first()).toBeVisible()
  for(const width of [1024,390,320]){
   await page.setViewportSize({width,height:1000});await wrap.evaluate(el=>{el.scrollLeft=0;el.scrollTop=el.scrollHeight});await expect(rail).toBeVisible();await rail.evaluate(el=>el.scrollIntoView({block:'center'}));const b=await rail.boundingBox();expect(b.height).toBeGreaterThanOrEqual(24)
   await page.mouse.move(b.x+24,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+94,b.y+b.height/2,{steps:5});await page.mouse.up();await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0)
   await rail.focus();await page.keyboard.press('Home');await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBe(0);await page.mouse.move(b.x+24,b.y+12);await page.mouse.down();await page.mouse.move(b.x+b.width+10,b.y+12,{steps:8});await page.mouse.up();await expect.poll(()=>wrap.evaluate(el=>Math.abs(el.scrollWidth-el.clientWidth-el.scrollLeft))).toBeLessThanOrEqual(1)
   await page.mouse.move(b.x+b.width-24,b.y+12);await page.mouse.down();await page.mouse.move(b.x-10,b.y+12,{steps:8});await page.mouse.up();await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBe(0);await table.locator('.el-table__body-wrapper').hover();await page.mouse.wheel(180,0);await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0)
   expect(await rail.locator('..').evaluate(el=>getComputedStyle(el).borderTopWidth)).toBe('0px');expect(await rail.locator('..').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');await expect(table.locator('.el-scrollbar__bar.is-horizontal')).toBeHidden()
   await wrap.evaluate(el=>el.scrollLeft=0);await page.evaluate(()=>document.activeElement.blur());await table.locator('.el-table__body-wrapper').hover();await page.keyboard.press('ArrowRight');await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);await page.keyboard.press('ArrowLeft');await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBe(0)
   await page.getByLabel('契約番号',{exact:true}).focus();await table.locator('.el-table__body-wrapper').hover();await page.keyboard.press('ArrowRight');expect(await wrap.evaluate(el=>el.scrollLeft)).toBe(0);await page.evaluate(()=>document.activeElement.blur());await page.mouse.move(0,0);await expect(rail).toBeVisible()
   if(type==='packing'&&width!==320)await rail.evaluate(el=>el.scrollIntoView({block:'center'}));if(type==='packing'&&width!==320)await page.screenshot({path:resolve(out,`${publicMode?'public':'qa'}-rail-${width}.png`)})
  }
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,(publicMode?'public':'qa')+'-verification.json'),JSON.stringify({readOnly:true,tables:['packing','invoice','monitor'],persistentSlider:true,mouseDrag:true,hoverArrowKeys:true,editingUnaffected:true,widths:[1024,390,320],errors},null,2));console.log('PASS: persistent sliders, drag, hover arrow keys without click, and input protection; three real tables, read-only')
}catch(e){await page.screenshot({path:resolve(out,'failure.png')});console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
