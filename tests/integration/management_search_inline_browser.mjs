import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test'),publicMode=process.argv.includes('--public'),base=publicMode?'https://graduates-sara-integral-expo.trycloudflare.com':'http://127.0.0.1:8188'
const env=Object.fromEntries(readFileSync(resolve(root,publicMode?'.env.lab':'tests/integration/.env.workbooks'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-management-search-inline.txt'),'utf8').replace(/^\uFEFF/,'').trim(),secret=publicMode?env.ADMIN_PASSWORD:env.WORKBOOK_ADMIN_PASSWORD
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/api/**',r=>!['GET','HEAD'].includes(r.request().method())&&!new URL(r.request().url()).pathname.startsWith('/api/auth/')?r.abort('blockedbyclient'):r.continue())
async function get(path){const r=await page.request.get(base+'/api'+path);expect(r.ok()).toBe(true);return r.json()}
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(publicMode?env.ADMIN_USER:'qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(secret);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)

 for(const path of ['/admin/users','/admin/deleted']){
 await page.goto(base+path);const card=page.locator('.management-search');await expect(card.locator('.panel-heading')).toHaveText('検索条件');await expect(card.getByRole('button')).toHaveText(['クリア','検索']);
 const input=card.locator('input').first();if(path.endsWith('users'))await page.getByLabel('ユーザーID・氏名・メール',{exact:true}).fill('no-match-layout-check');else await page.getByLabel('削除済みデータの検索',{exact:true}).fill('no-match-layout-check');await card.getByRole('button',{name:'検索',exact:true}).click();await expect(card.getByRole('button',{name:'検索',exact:true})).not.toHaveClass(/is-loading/);await card.getByRole('button',{name:'クリア',exact:true}).click();await expect(card.getByRole('button',{name:'検索',exact:true})).not.toHaveClass(/is-loading/);await expect(page.getByLabel(path.endsWith('users')?'ユーザーID・氏名・メール':'削除済みデータの検索',{exact:true})).toHaveValue('');
 for(const width of [1440,1024,390,320]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);const items=card.locator('.el-form-item'),last=(await items.last().boundingBox()),buttons=(await card.locator('.management-search-actions').boundingBox());if(width>1100){expect(Math.abs(buttons.y+buttons.height-last.y-last.height)).toBeLessThan(2);expect(buttons.x).toBeGreaterThan(last.x+last.width)}else expect(buttons.y).toBeGreaterThanOrEqual(last.y+last.height);if([1440,390].includes(width))await page.screenshot({path:resolve(out,`public-${path.split('/').at(-1)}-${width}.png`)})}
 }
 expect(errors).toEqual([]);writeFileSync(resolve(out,'public-verification.json'),JSON.stringify({readOnly:true,consistentCards:true,searchAndClear:true,responsive:true,errors},null,2));console.log('PASS: consistent management search cards, real search and clear, desktop and narrow layouts; no business writes')
}catch(e){await page.screenshot({path:resolve(out,'failure.png')});console.error(e.message.replaceAll(secret,'[redacted]'));process.exitCode=1}finally{await browser.close()}
