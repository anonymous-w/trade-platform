// Read-only UI measurement on the public acceptance service.
const {createRequire}=require('node:module');
const fs=require('node:fs');const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const {chromium,expect}=createRequire(path.join(root,'frontend/package.json'))('@playwright/test');
const env=Object.fromEntries(fs.readFileSync(path.join(root,'.env.lab'),'utf8').trim().split(/\r?\n/).filter(l=>/^[A-Z_]+=/.test(l)).map(l=>{const i=l.indexOf('=');return [l.slice(0,i),l.slice(i+1)];}));
const base='https://graduates-sara-integral-expo.trycloudflare.com';
const baseline=process.argv.includes('--baseline');
const folder=path.join(root,'backups/packing-layout-20261111');fs.mkdirSync(folder,{recursive:true});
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
    await expect(page.locator('.packing-results .el-table__body-wrapper tbody tr').first()).toBeVisible();
    await expect(page.locator('.el-loading-mask:visible')).toHaveCount(0);
    const measurements=[];
    for(const width of [1440,1920,390,320]){
      await page.setViewportSize({width,height:1000});
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      // Wait for Element Plus' resize observer to lay out its columns.
      await expect.poll(()=>page.locator('.packing-results .el-table__body').evaluate(el=>el.getBoundingClientRect().width)).toBeGreaterThan(1000);
      const metrics=await page.evaluate(()=>{
        const table=document.querySelector('.packing-results');const rect=table.getBoundingClientRect();
        const body=table.querySelector('.el-table__body');
        const row=table.querySelector('.el-table__body-wrapper tbody tr');
        const right=table.querySelector('.el-table-fixed-column--right')?.getBoundingClientRect().left||rect.right;
        const cells=[...row.querySelectorAll('td')];
        const visible=cells.filter(cell=>{const r=cell.getBoundingClientRect();return !cell.classList.contains('el-table-fixed-column--right')&&r.left>=rect.left-1&&r.right<=right+1;});
        return {viewport:innerWidth,tableWidth:rect.width,allColumnsWidth:body.getBoundingClientRect().width,visibleDataColumns:visible.length,rowHeight:row.getBoundingClientRect().height,searchHeight:document.querySelector('.export-search').getBoundingClientRect().height,fontSize:getComputedStyle(body).fontSize};
      });
      measurements.push(metrics);
      await page.locator('.content').evaluate(el=>{el.scrollTop=0});
      await page.screenshot({path:path.join(folder,`${baseline?'before':'after'}-${width}.png`)});
      expect(await page.locator('.content').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
      if(!baseline){
        expect(metrics.allColumnsWidth).toBeLessThan(1900);
        if(width>=1440)expect(metrics.searchHeight).toBeLessThan(270);
      }
    }
    fs.writeFileSync(path.join(folder,baseline?'metrics-before.json':'metrics-after.json'),JSON.stringify(measurements,null,2));
    if(!baseline){
      const before=JSON.parse(fs.readFileSync(path.join(folder,'metrics-before.json'),'utf8'));
      expect(measurements[0].allColumnsWidth).toBeLessThan(before[0].allColumnsWidth*.75);
      expect(measurements[0].visibleDataColumns).toBeGreaterThan(before[0].visibleDataColumns);
      await page.setViewportSize({width:1440,height:1000});
      const wrap=page.locator('.packing-results .el-table__body-wrapper .el-scrollbar__wrap');
      await wrap.evaluate(el=>{el.scrollLeft=el.scrollWidth});
      await expect(page.locator('.packing-results').getByRole('columnheader',{name:'目的港',exact:true})).toBeVisible();
      await page.getByRole('button',{name:'詳細',exact:true}).first().click();
      await expect(page.getByRole('heading',{name:'輸出データ詳細',exact:true})).toBeVisible();
      await page.getByRole('button',{name:'一覧に戻る',exact:true}).click();
      await expect(page.getByRole('tab',{name:'パッキングリスト',exact:true})).toHaveAttribute('aria-selected','true');
    }
    await page.getByRole('button',{name:'ログアウト',exact:true}).click();
    await expect(page).toHaveURL(base+'/login');
    expect(errors).toEqual([]);
    console.log(JSON.stringify(measurements));
    console.log(`PASS: ${baseline?'baseline measured':'compact packing table, more visible columns, responsive layout, horizontal scroll and details'}; no business writes`);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
