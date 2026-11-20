// Read-only check against the actual acceptance service. No business records are written.
const {createRequire}=require('node:module');
const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const {chromium,expect}=createRequire(path.join(root,'frontend/package.json'))('@playwright/test');
const env=Object.fromEntries(fs.readFileSync(path.join(root,'.env.lab'),'utf8').trim().split(/\r?\n/).filter(line=>/^[A-Z_]+=/.test(line)).map(line=>{const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1)];}));
const base='https://graduates-sara-integral-expo.trycloudflare.com';
const folder=path.join(root,'backups/invoice-view-20261111/previews');fs.mkdirSync(folder,{recursive:true});
(async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/exports');
    await expect(page).toHaveURL(/\/login\?redirect=/);
    await page.getByLabel('ユーザーID',{exact:true}).fill(env.ADMIN_USER);
    await page.getByLabel('パスワード',{exact:true}).fill(env.ADMIN_PASSWORD);
    await page.getByRole('button',{name:'ログイン',exact:true}).click();
    await expect(page).toHaveURL(base+'/exports');
    const packing=page.locator('.packing-results');
    await expect(packing.getByRole('columnheader',{name:'明細番号',exact:true})).toBeVisible();
    await expect(packing.getByRole('columnheader',{name:'奥行（D）',exact:true})).toBeVisible();
    await page.getByLabel('契約番号',{exact:true}).fill('SCN023');
    await page.getByLabel('型番',{exact:true}).fill('AP3L');
    const filteredResponse=page.waitForResponse(r=>{const url=new URL(r.url());return url.pathname==='/api/business-exports'&&url.searchParams.get('contract')==='SCN023'&&url.searchParams.get('model')==='AP3L'&&url.searchParams.get('type')==='packing';});
    await page.getByRole('button',{name:'検索',exact:true}).click();
    expect((await filteredResponse).status()).toBe(200);
    await expect(page.getByRole('button',{name:'検索',exact:true})).toBeEnabled();
    await expect(page.locator('.el-loading-mask:visible')).toHaveCount(0);
    await expect(packing.locator('.el-table__body-wrapper')).toContainText('AP3L');
    await page.locator('.content').evaluate(el=>{el.scrollTop=0});
    await page.screenshot({path:path.join(folder,'packing-japanese.png')});
    const detailResponse=page.waitForResponse(r=>/\/api\/business-exports\/details\/source\/\d+$/.test(r.url()));
    await page.getByRole('button',{name:'詳細',exact:true}).first().click();
    const response=await detailResponse;expect(response.status()).toBe(200);
    const detail=await response.json();
    await expect(page.locator('.el-loading-mask:visible')).toHaveCount(0);
    await expect(page.getByRole('heading',{name:'輸出データ詳細',exact:true})).toBeVisible();
    const content=page.locator('.business-detail');
    for(const label of ['設備・包装情報','数量・寸法・重量','輸送情報','資料・登録情報'])await expect(content.getByRole('heading',{name:label,exact:true})).toBeVisible();
    for(const key of ['quantity','width_mm','depth_mm','height_mm','weight_kg','volume_m3','container_text','departure_port','destination_port']){
      if(detail.record[key]!=null&&detail.record[key]!=='')await expect(content).toContainText(String(detail.record[key]));
    }
    for(const technical of ['rawCells','depthMm','source_id','needs_review','file_sha256','parser_version','ROUNDUP','mergedRange'])await expect(content).not.toContainText(technical);
    await expect(content.locator('pre')).toHaveCount(0);
    // The display changes must not remove the underlying workbook evidence.
    const source=detail.sections.find(s=>s.key==='source').rows[0];
    expect(JSON.parse(source.data)).toHaveProperty('rawCells');
    await expect(content.getByRole('heading',{name:'確認事項',exact:true})).toHaveCount(JSON.parse(source.data).warnings.length?1:0);
    await expect(content.locator('.el-tag[title]')).toHaveAttribute('title',/正式な集計対象外/);
    await page.screenshot({path:path.join(folder,'detail-desktop.png')});
    for(const width of [320,390,768,1920]){
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      expect(await page.locator('.content').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    }
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:path.join(folder,'detail-mobile.png')});
    await page.setViewportSize({width:1440,height:1000});
    await page.getByRole('button',{name:'一覧に戻る',exact:true}).click();
    await expect(page.getByLabel('契約番号',{exact:true})).toHaveValue('SCN023');
    await expect(page.getByLabel('型番',{exact:true})).toHaveValue('AP3L');
    await page.getByRole('tab',{name:'インボイス',exact:true}).click();
    const invoice=page.locator('.invoice-results');
    for(const label of ['契約番号','明細番号','商品名','型番','メーカー','製造年月','数量','契約総額','契約先'])await expect(invoice.getByRole('columnheader',{name:label,exact:true})).toBeVisible();
    await expect(invoice.locator('.el-table__body-wrapper')).toContainText('SCN023');
    await expect(invoice.locator('.el-table__body-wrapper')).toContainText('AP3L');
    await expect(invoice.locator('.el-table__body-wrapper')).toContainText('—');
    await expect(page.getByText('登録済み輸出・CSV出力（従来検索）',{exact:true})).toHaveCount(0);
    await expect(page.locator('.el-loading-mask:visible')).toHaveCount(0);
    await expect(page.getByLabel('契約番号',{exact:true})).toHaveValue('SCN023');
    await page.screenshot({path:path.join(folder,'invoice-japanese.png')});
    await page.getByRole('button',{name:'詳細',exact:true}).first().click();
    await expect(page).toHaveURL(/\/exports\/results\/source\/\d+$/);
    await expect(page.locator('.business-detail')).toContainText('AP3L');
    await page.getByRole('button',{name:'一覧に戻る',exact:true}).click();
    await expect(page.getByRole('tab',{name:'インボイス',exact:true})).toHaveAttribute('aria-selected','true');
    await expect(page.getByLabel('契約番号',{exact:true})).toHaveValue('SCN023');
    await page.getByRole('button',{name:'ログアウト',exact:true}).click();
    await expect(page).toHaveURL(base+'/login');
    expect((await page.request.get(base+'/api/auth/me')).status()).toBe(401);
    expect(errors).toEqual([]);
    console.log('PASS: live acceptance Japanese headers, actual SCN023/AP3L details, exact stored values, no technical JSON in UI, original evidence retained, responsive layout, filter return and logout; no business writes');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
