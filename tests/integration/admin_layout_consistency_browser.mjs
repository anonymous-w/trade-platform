import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-admin-layout-consistency.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const kind of ['users','deleted']){
  await page.goto(base+'/admin/'+kind);const back=page.locator('#page-header-actions').getByRole('button',{name:'ホームに戻る',exact:true});await expect(back).toBeVisible();const table=page.locator('.panel .el-table').first(),wrap=table.locator('.el-table__body-wrapper .el-scrollbar__wrap'),rail=page.getByRole('slider',{name:'表を左右に移動'}).first();await expect(table.locator('tbody tr').first()).toBeVisible()
  for(const width of [1440,1024,390,320]){
   await page.setViewportSize({width,height:1000});await page.locator('.page-heading-row').evaluate(el=>el.scrollIntoView({block:'center'}));const b=await back.boundingBox(),h=await page.locator('.page-heading-row').boundingBox();expect(Math.abs(b.x+b.width-h.x-h.width)).toBeLessThan(2)
   if(kind==='users')await expect(page.locator('#page-header-actions').getByRole('button')).toHaveText(['ユーザー追加','ホームに戻る'])
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
   if(width<=1024){
    await expect(rail).toBeVisible();await rail.evaluate(el=>el.scrollIntoView({block:'center'}));await rail.focus();await page.keyboard.press('Home');const r=await rail.boundingBox();await page.mouse.move(r.x+24,r.y+12);await page.mouse.down();await page.mouse.move(r.x+r.width+5,r.y+12,{steps:8});await page.mouse.up();await expect.poll(()=>wrap.evaluate(el=>Math.abs(el.scrollWidth-el.clientWidth-el.scrollLeft))).toBeLessThanOrEqual(1);await rail.focus();await page.keyboard.press('Home');await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBe(0)
    await page.evaluate(()=>document.activeElement.blur());await table.locator('.el-table__body-wrapper').hover();await page.keyboard.press('ArrowRight');await expect.poll(()=>wrap.evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);await expect(table.locator('.el-scrollbar__bar.is-horizontal')).toBeHidden()
   }
   if(width===1440||width===390){await page.locator('.page-heading-row').evaluate(el=>el.scrollIntoView({block:'center'}));await page.screenshot({path:resolve(out,`${publicMode?'public':'qa'}-${kind}-${width}.png`)})}
  }
  const header=page.locator('.management-history .el-collapse-item__header');expect(await header.evaluate(el=>getComputedStyle(el).paddingLeft)).toBe('16px');expect(await header.evaluate(el=>getComputedStyle(el).paddingRight)).toBe('16px');await header.screenshot({path:resolve(out,`${publicMode?'public':'qa'}-${kind}-history.png`)})
  await back.click();await expect(page).toHaveURL(/\/home$/)
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,(publicMode?'public':'qa')+'-verification.json'),JSON.stringify({readOnly:true,topRightNavigation:true,sharedScrollbars:true,dragAndKeys:true,historyPadding:16,widths:[1440,1024,390,320],errors},null,2));console.log('PASS: administration headings, shared sliders, drag/keys, history padding and home returns; read-only')
}catch(e){await page.screenshot({path:resolve(out,'failure.png')});console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
