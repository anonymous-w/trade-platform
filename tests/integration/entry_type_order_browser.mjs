import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-entry-type-order.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const [path,selector,labels] of [['/import','.import-type-switch',['インボイス集計','パッキングリスト集計','5年間監視データ']],['/registration','.registration-type-switch',['インボイス','パッキングリスト','5年間監視']]]){
 await page.goto(base+path);const group=page.locator(selector);await expect(group.locator('.el-radio-button')).toHaveText(labels);await expect(group.getByRole('radio',{name:labels[0],exact:true})).toBeChecked();
 for(const [kind,label] of [['packing',labels[1]],['monitor',labels[2]],['invoice',labels[0]]]){await group.locator('.el-radio-button').filter({hasText:label}).click();await expect(group.getByRole('radio',{name:label,exact:true})).toBeChecked();await expect(page).toHaveURL(new RegExp('type='+kind+'$'));await page.reload();await expect(page.locator(selector).getByRole('radio',{name:label,exact:true})).toBeChecked()}
 for(const width of [1440,390,320]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);if(width!==320)await page.screenshot({path:resolve(out,`public-${path.slice(1)}-${width}.png`)})}
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,'public-verification.json'),JSON.stringify({readOnly:true,invoiceFirstAndDefault:true,explicitTypesAndReload:true,responsive:true,errors},null,2));console.log('PASS: import and registration Invoice first/default; explicit types, reload and narrow layouts; no data writes')
}catch(e){await page.screenshot({path:resolve(out,'failure.png')});console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
