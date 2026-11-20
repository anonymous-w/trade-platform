// Read-only acceptance check using real contracts; no business data is created.
const {createRequire}=require('node:module');
const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const {chromium,expect}=createRequire(path.join(root,'frontend/package.json'))('@playwright/test');
const env=Object.fromEntries(fs.readFileSync(path.join(root,'.env.lab'),'utf8').trim().split(/\r?\n/).filter(l=>/^[A-Z_]+=/.test(l)).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1)];}));
const base='https://graduates-sara-integral-expo.trycloudflare.com';
const folder=path.join(root,'backups/partial-contract-20261111');
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/exports');
    await page.getByLabel('ユーザーID',{exact:true}).fill(env.ADMIN_USER);
    await page.getByLabel('パスワード',{exact:true}).fill(env.ADMIN_PASSWORD);
    await page.getByRole('button',{name:'ログイン',exact:true}).click();
    await expect(page).toHaveURL(base+'/exports');
    const contract=page.getByLabel('契約番号',{exact:true});
    await expect(contract).toHaveAttribute('placeholder','契約番号（部分一致）');
    const filtered=page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/api/business-exports'&&u.searchParams.get('contract')==='SCN02'&&u.searchParams.get('type')==='packing';});
    await contract.fill('SCN02');
    await page.getByRole('button',{name:'検索',exact:true}).click();
    const response=await filtered;expect(response.status()).toBe(200);
    const result=await response.json();expect(result.total).toBeGreaterThan(0);
    await expect(page.locator('.result-count strong')).toHaveText(String(result.total));
    await expect(page.locator('.el-loading-mask:visible')).toHaveCount(0);
    const contracts=new Set();let seen=0;
    for(let index=0;seen<result.total;index++){
      const r=await page.request.get(base+`/api/business-exports?type=packing&contract=SCN02&size=100&page=${index}`);
      expect(r.status()).toBe(200);const data=await r.json();expect(data.rows.length).toBeGreaterThan(0);
      for(const row of data.rows){expect(row.contract_no.toLowerCase()).toContain('scn02');contracts.add(row.contract_no)}
      seen+=data.rows.length;
    }
    expect(seen).toBe(result.total);expect(contracts.size).toBeGreaterThan(1);
    await page.mouse.move(0,0);
    await page.screenshot({path:path.join(folder,'scn02-packing.png')});
    if(result.total>20){
      const next=page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/api/business-exports'&&u.searchParams.get('contract')==='SCN02'&&u.searchParams.get('page')==='1';});
      await page.locator('.el-pagination .el-pager').getByText('2',{exact:true}).click();
      expect((await next).status()).toBe(200);await expect(contract).toHaveValue('SCN02');
    }
    const invoice=page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/api/business-exports'&&u.searchParams.get('contract')==='SCN02'&&u.searchParams.get('type')==='invoice';});
    await page.getByRole('tab',{name:'インボイス',exact:true}).click();
    const invoiceResponse=await invoice;expect(invoiceResponse.status()).toBe(200);
    const invoiceResult=await invoiceResponse.json();
    await expect(contract).toHaveValue('SCN02');
    await expect(page.locator('.result-count strong')).toHaveText(String(invoiceResult.total));
    for(const row of invoiceResult.rows)expect(row.contract_no.toLowerCase()).toContain('scn02');
    await page.getByRole('tab',{name:'パッキングリスト',exact:true}).click();
    await expect(page.locator('.result-count strong')).toHaveText(String(result.total));
    const cleared=page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/api/business-exports'&&!u.searchParams.has('contract')&&u.searchParams.get('type')==='packing';});
    await page.getByRole('button',{name:'クリア',exact:true}).click();
    const all=await (await cleared).json();expect(all.total).toBeGreaterThanOrEqual(result.total);
    await expect(contract).toHaveValue('');
    await page.getByRole('button',{name:'ログアウト',exact:true}).click();
    await expect(page).toHaveURL(base+'/login');
    expect((await page.request.get(base+'/api/auth/me')).status()).toBe(401);
    expect(errors).toEqual([]);
    console.log(`PASS: SCN02 matches ${result.total} real packing rows across ${contracts.size} contracts; partial-match label, pagination, invoice switch, clear and logout; no business writes`);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
