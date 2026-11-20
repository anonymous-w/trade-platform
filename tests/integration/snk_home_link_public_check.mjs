import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(resolve(root,'frontend/package.json')),{chromium,expect}=require('@playwright/test')
const base='https://graduates-sara-integral-expo.trycloudflare.com',env=Object.fromEntries(readFileSync(resolve(root,'.env.lab'),'utf8').trim().split(/\r?\n/).filter(s=>s&&!s.startsWith('#')).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1)]})),out=readFileSync(resolve(root,'backups/current-snk-home-link.txt'),'utf8').replace(/^\uFEFF/,'').trim()
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],writes=[]
page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.startsWith('/api/')&&!p.startsWith('/api/auth/')&&!['GET','HEAD'].includes(r.method()))writes.push(p)})
try{
 await page.goto(base+'/login');await page.getByLabel('ユーザーID',{exact:true}).fill(env.ADMIN_USER);await page.getByLabel('パスワード',{exact:true}).fill(env.ADMIN_PASSWORD);await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 for(const width of [1920,1440,768]){
  await page.setViewportSize({width,height:1000});await page.goto(base+'/exports');await page.getByRole('img',{name:'SNK',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 }
 await page.setViewportSize({width:1440,height:1000});await page.goto(base+'/monitor');await page.getByRole('link',{name:'SNK ホーム',exact:true}).click({position:{x:2,y:2}});await expect(page).toHaveURL(/\/home$/)
 await page.goto(base+'/import');await page.getByRole('link',{name:'輸出管理システム ホーム',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 await page.goto(base+'/exports');await page.getByRole('link',{name:'SNK ホーム',exact:true}).focus();await page.keyboard.press('Enter');await expect(page).toHaveURL(/\/home$/)
 await page.goto(base+'/registration');await page.getByLabel('契約番号',{exact:true}).fill('UNSAVED-SNK');await page.getByRole('img',{name:'SNK',exact:true}).click();let dialog=page.getByRole('dialog',{name:'未保存の変更'});await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'入力を続ける',exact:true}).click();await expect(page).toHaveURL(/\/registration$/);await expect(page.getByLabel('契約番号',{exact:true})).toHaveValue('UNSAVED-SNK');await page.getByRole('img',{name:'SNK',exact:true}).click();await page.getByRole('dialog',{name:'未保存の変更'}).getByRole('button',{name:'移動する',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 await page.screenshot({path:resolve(out,'public-snk-home.png')});expect(errors).toEqual([]);expect(writes).toEqual([]);writeFileSync(resolve(out,'public-verification.json'),JSON.stringify({imageLink:true,backgroundLink:true,captionLink:true,keyboard:true,viewports:[1920,1440,768],unsavedProtection:true,errors,writes},null,2));console.log('PASS: public SNK image/background, caption, keyboard, responsive widths and unsaved form protection; no business writes')
}catch(e){await page.screenshot({path:resolve(out,'public-failure.png')});console.error(e.message.replaceAll(env.ADMIN_PASSWORD,'[redacted]'));process.exitCode=1}finally{await browser.close()}
