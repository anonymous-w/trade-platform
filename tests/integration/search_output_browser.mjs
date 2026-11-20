// --public performs read-only downloads/printing checks; never invokes business writes.
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),live=process.argv.includes('--public'),base=live?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const out=readFileSync(resolve(root,'backups/current-search-output.txt'),'utf8').replace(/^\uFEFF/,'').trim(),env=Object.fromEntries(readFileSync(resolve(root,live?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]}))
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],writes=[],report=[]
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.startsWith('/api/')&&!p.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.method()))writes.push(p)})
await page.addInitScript(()=>{window.open=()=>{const frame=document.createElement('iframe');frame.style.display='none';document.body.append(frame);const target=frame.contentWindow;window.__outputWindow=target;target.focus=()=>{};target.print=()=>{window.__printReady=true};return target}})
async function get(path){const r=await page.request.get(base+'/api/'+path);expect(r.status()).toBe(200);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(live?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(live?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const item of [{path:'/exports',api:'business-exports?type=packing',type:'packing',selector:'.packing-results'},{path:'/exports?type=invoice',api:'business-exports?type=invoice',type:'invoice',selector:'.invoice-results'},{path:'/monitor',api:'deadlines',type:'monitor',selector:'.business-table-wrap .el-table'}]){
  await page.goto(base+item.path);const data=await get(item.api),table=page.locator(item.selector)
  await expect(table.locator('thead .el-checkbox')).toBeVisible()
  if(data.total){
   await table.locator('tbody .el-checkbox').first().click();await expect(page.locator('.output-selection')).toContainText('1 件選択')
   let pending=page.waitForEvent('download');await page.getByRole('button',{name:'CSV出力',exact:true}).click();await (await pending).saveAs(resolve(out,`${live?'public':'qa'}-${item.type}-selected.csv`))
   await page.getByRole('button',{name:`検索結果をすべて選択（${data.total} 件）`,exact:true}).click();pending=page.waitForEvent('download');await page.getByRole('button',{name:'CSV出力',exact:true}).click();await (await pending).saveAs(resolve(out,`${live?'public':'qa'}-${item.type}-all.csv`))
   const text=readFileSync(resolve(out,`${live?'public':'qa'}-${item.type}-all.csv`),'utf8');expect(text).toContain('No.');expect(text).not.toContain('rawCells')
   if(item.type==='packing'&&data.rows.some(row=>row.volume_m3==='6.2054999999999998'))expect(text).toContain('6.2054999999999998')
   await page.getByRole('button',{name:'選択解除',exact:true}).click();await table.locator('tbody .el-checkbox').first().click();await page.getByRole('button',{name:'一覧印刷',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__printReady)).toBe(true)
   const printed=await page.evaluate(()=>({rows:window.__outputWindow.document.querySelectorAll('tbody tr').length,text:window.__outputWindow.document.body.innerText}));expect(printed.rows).toBe(1);writeFileSync(resolve(out,`${live?'public':'qa'}-${item.type}-print.txt`),printed.text)
  }else await expect(page.getByRole('button',{name:'CSV出力',exact:true})).toBeDisabled()
  await page.screenshot({path:resolve(out,`${live?'public':'qa'}-${item.type}-output.png`),fullPage:true})
  for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:1000});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}await page.setViewportSize({width:1440,height:1000})
  report.push({type:item.type,total:data.total,selectedExport:data.total>0,allResultsExport:data.total>0,printPreview:data.total>0,emptyDisabled:!data.total,responsive:true})
 }
 await page.goto(base+'/exports/deleted?scope=exports');await page.getByRole('button',{name:'ログアウト',exact:true}).click();await expect(page).toHaveURL(/\/login$/);expect(errors).toEqual([]);expect(writes).toEqual([])
 writeFileSync(resolve(out,`${live?'public':'qa'}-browser-verification.json`),JSON.stringify({report,errors,writes,logout:true},null,2));console.log('PASS:',live?'public':'isolated','real selected/all-result CSV, print data and responsive checks; no business writes')
}catch(e){await page.screenshot({path:resolve(out,`${live?'public':'qa'}-failure.png`),fullPage:true});console.error(e.message);process.exitCode=1}finally{await browser.close()}
