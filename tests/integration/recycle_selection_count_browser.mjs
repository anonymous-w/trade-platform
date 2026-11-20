import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-recycle-selection-count.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 await page.goto(base+'/admin/deleted');const input=page.getByLabel('削除済みデータの検索',{exact:true}),summary=page.locator('.deleted-summary'),purge=page.getByRole('button',{name:'選択したデータを完全削除',exact:true});await expect(summary).toContainText('検索結果');const reports=[]
 for(const keyword of ['q','__no_matching_count_check__','']){
  await input.fill(keyword);const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/business-records/deleted'&&(new URL(r.url()).searchParams.get('keyword')||'')===keyword);await page.getByRole('button',{name:'検索',exact:true}).click();const data=await (await response).json();await expect(summary).toHaveText('検索結果 '+data.total+' 件');await expect(purge).toBeDisabled();await expect(page.locator('.deleted-footer .el-pagination__total')).toContainText(String(data.total));await expect(page.getByRole('button',{name:/検索結果をすべて選択|選択解除/})).toHaveCount(0)
  if(data.rows.length){await page.locator('.deleted-records thead .el-checkbox').click();await expect(summary).toHaveText('検索結果 '+data.total+' 件 · 選択中 '+data.rows.length+' 件');await expect(purge).toBeEnabled();if(keyword==='q')for(const width of [1440,390]){await page.setViewportSize({width,height:1000});await page.locator('.page-heading-row').evaluate(el=>el.scrollIntoView({block:'center'}));await page.screenshot({path:resolve(out,`${publicMode?'public':'qa'}-selected-${width}.png`)})}await page.locator('.deleted-records thead .el-checkbox').click();await expect(summary).toHaveText('検索結果 '+data.total+' 件')}
  reports.push({keyword,total:data.total,pageRows:data.rows.length})
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,(publicMode?'public':'qa')+'-verification.json'),JSON.stringify({readOnly:true,queries:reports,oneSelectionSource:true,currentPageOnly:true,noRedundantButtons:true,errors},null,2));console.log('PASS: API total, page footer and actual checked row counts agree; only table checkboxes select current page; read-only')
}catch(e){console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
