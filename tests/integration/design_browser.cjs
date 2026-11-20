// Read-only visual/accessibility checks against the disposable QA stack.
const {createRequire}=require('node:module');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const {chromium,expect}=createRequire(path.join(root,'frontend/package.json'))('@playwright/test');
const env=Object.fromEntries(fs.readFileSync(path.join(root,'tests/integration/.env.qa'),'utf8').trim().split(/\r?\n/).map(line=>{const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1)]}));
const folder=path.join(root,'backups/design-refresh-20261112/visuals');fs.mkdirSync(folder,{recursive:true});
const base='http://127.0.0.1:8100';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  const errors=[],warnings=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(/Failed to resolve|injection .* not found|Unhandled error/.test(m.text()))warnings.push(m.text())});
  await page.goto(base+'/login');
  await page.screenshot({path:path.join(folder,'login-desktop.png')});
  await page.getByLabel('ユーザーID',{exact:true}).fill('qa_admin');await page.getByLabel('パスワード',{exact:true}).fill(env.QA_ADMIN_PASSWORD);
  await page.getByRole('button',{name:'ログイン',exact:true}).click();await expect(page).toHaveURL(base+'/home');
  const measurements=[];
  const routes=[['home','/home'],['packing','/exports'],['invoice','/exports?type=invoice'],['import','/import'],['monitor-import','/import?type=monitor'],['monitor','/monitor'],['registration','/registration']];
  const widths=process.env.DESIGN_WIDTHS?process.env.DESIGN_WIDTHS.split(',').map(Number):[1440,1920,768,390,320];
  for(const width of widths){
   await page.setViewportSize({width,height:width<=390?844:1000});
   for(const [name,url] of routes){
    await page.goto(base+url);await page.waitForLoadState('networkidle');
    await expect(page.locator('.el-loading-mask:visible')).toHaveCount(0);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    expect(await page.locator('.content').evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
    const font=await page.locator('.content').evaluate(e=>({size:getComputedStyle(e).fontSize,family:getComputedStyle(e).fontFamily}));
    measurements.push({page:name,width,...font});
    await page.screenshot({path:path.join(folder,`${name}-${width}.png`)});
    if(name==='registration'&&width<=390){
     await page.getByLabel('設備名称',{exact:true}).fill('未保存の入力');
     const actions=page.locator('.registration-actions'),bar=await actions.boundingBox(),nav=await page.locator('.sidebar').boundingBox();
     expect(bar.y+bar.height).toBeLessThanOrEqual(nav.y);
     expect(nav.y-bar.y-bar.height).toBeLessThan(36);
     await expect(actions.getByRole('button',{name:'登録',exact:true})).toBeVisible();
     await page.screenshot({path:path.join(folder,`registration-actions-${width}.png`)});
     const destination=page.getByLabel('目的港',{exact:true});await destination.focus();
     await expect.poll(async()=>{const input=await destination.boundingBox(),buttons=await actions.boundingBox();return input.y+input.height<=buttons.y}).toBe(true);
     await actions.getByRole('button',{name:'クリア',exact:true}).click();
    }
   }
  }
  await page.setViewportSize({width:1440,height:1000});
  for(const route of ['/home','/exports','/registration']){
   await page.goto(base+route);await page.evaluate(()=>document.documentElement.style.fontSize='125%');
   await expect.poll(()=>page.locator('.content').evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
   await page.screenshot({path:path.join(folder,`text-125-${route.slice(1)}.png`)});
   await page.evaluate(()=>document.documentElement.style.fontSize='');
  }
  fs.writeFileSync(path.join(folder,'measurements.json'),JSON.stringify(measurements,null,2));
  await page.getByRole('button',{name:'ログアウト',exact:true}).click();await expect(page).toHaveURL(/\/login$/);
  expect(errors).toEqual([]);expect(warnings).toEqual([]);
  console.log(`PASS: 7 real pages at ${widths.join('/')}px, 125% text, sticky form actions above mobile navigation, no page overflow or unresolved UI components; no business writes`);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
