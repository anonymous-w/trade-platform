// Read-only acceptance check. No uploads, record creation or business updates.
const {createRequire}=require('node:module');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const {chromium,expect}=createRequire(path.join(root,'frontend/package.json'))('@playwright/test');
const env=Object.fromEntries(fs.readFileSync(path.join(root,'.env.lab'),'utf8').trim().split(/\r?\n/).filter(line=>/^[A-Z_]+=/.test(line)).map(line=>{const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1)];}));
const base='https://graduates-sara-integral-expo.trycloudflare.com';
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(base+'/login');
    await page.getByLabel('ユーザーID',{exact:true}).fill(env.ADMIN_USER);
    await page.getByLabel('パスワード',{exact:true}).fill(env.ADMIN_PASSWORD);
    await page.getByRole('button',{name:'ログイン',exact:true}).click();
    await expect(page).toHaveURL(base+'/home');
    await expect(page.locator('.business-card h2')).toHaveText(['輸出管理一覧','データ取込み','データ登録','5年間監視記載']);
    for(const [title,target] of [['輸出管理一覧','exports'],['データ取込み','import'],['データ登録','registration'],['5年間監視記載','monitor']]){
      await page.locator('.business-card').filter({has:page.getByRole('heading',{name:title,exact:true})}).click();
      await expect(page).toHaveURL(base+'/'+target);
      await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
      await page.getByRole('navigation',{name:'現在の位置'}).getByText('ホーム',{exact:true}).click();
      await expect(page).toHaveURL(base+'/home');
    }
    for(const [name,url] of [['packing','/api/business-exports?type=packing&size=1'],['invoice','/api/business-exports?type=invoice&size=1'],['monitoring','/api/deadlines?size=1']]){
      const response=await page.request.get(base+url);expect(response.status()).toBe(200);
      const body=await response.json();console.log(`Acceptance ${name}: HTTP 200, ${body.total} real records`);
    }
    await page.getByRole('button',{name:'ログアウト',exact:true}).click();
    await expect(page).toHaveURL(base+'/login');
    expect((await page.request.get(base+'/api/auth/me')).status()).toBe(401);
    expect(errors).toEqual([]);
    console.log('PASS: original public URL, real login -> business menu, four entries, real queries, breadcrumbs and logout; no business writes or runtime errors');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
