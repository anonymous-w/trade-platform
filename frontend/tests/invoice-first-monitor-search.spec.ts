import {test,expect,type Page} from '@playwright/test'
async function setup(page:Page){
 const calls:{url:URL;output:boolean}[]=[]
 await page.route('**/api/**',r=>{
  const url=new URL(r.request().url()),p=url.pathname;if(!p.startsWith('/api/'))return r.continue()
  if(p==='/api/auth/me')return r.fulfill({json:{username:'admin',roles:['ROLE_ADMIN']}})
  if(p.startsWith('/api/notifications'))return r.fulfill({json:{rows:[],unreadCount:0}})
  if(p==='/api/business-exports'||p==='/api/deadlines'){
   calls.push({url,output:r.request().headers()['x-export-values']==='text'})
   const invoice=url.searchParams.get('type')==='invoice'
   return r.fulfill({json:{rows:[{kind:invoice?'invoice-source':'source',record_id:1,permit_id:1,contract_no:'SCN023',equipment_name:'Machine',product_name:'Machine',model_no:'AP3L',manufacturer:'Maker',years_json:'[]'}],total:1,summaries:[]}})
  }
  return r.fulfill({json:{token:'fixture',rows:[],total:0}})
 });return calls
}
test('Invoice is first and default; Packing disables and omits maker, including CSV',async({page})=>{
 const calls=await setup(page);await page.goto('/exports')
 await expect(page.locator('.result-view-tabs .el-tabs__item')).toHaveText(['インボイス','パッキングリスト']);await expect(page.locator('.invoice-results')).toBeVisible()
 const maker=page.getByLabel('メーカー',{exact:true});await expect(maker).toBeEnabled();await maker.fill('SNK');await page.getByLabel('契約番号',{exact:true}).fill('SCN02');await page.getByRole('button',{name:'検索',exact:true}).click();await expect.poll(()=>calls.at(-1)?.url.searchParams.get('manufacturer')).toBe('SNK')
 await page.getByRole('tab',{name:'パッキングリスト',exact:true}).click();await expect(maker).toBeDisabled();await expect(page.locator('.packing-results')).toBeVisible();await expect.poll(()=>calls.at(-1)?.url.searchParams.get('type')).toBe('packing');expect(calls.at(-1)!.url.searchParams.has('manufacturer')).toBe(false);expect(calls.at(-1)!.url.searchParams.get('contract')).toBe('SCN02')
 await expect.poll(()=>page.locator('#export-manufacturer').evaluate(el=>getComputedStyle(el.closest('.el-input__wrapper')!).backgroundColor)).toBe('rgb(237, 240, 244)')
 await page.locator('.packing-results tbody .el-checkbox').first().click();const download=page.waitForEvent('download');await page.getByRole('button',{name:'CSV出力',exact:true}).click();await download;expect(calls.filter(c=>c.output).at(-1)!.url.searchParams.has('manufacturer')).toBe(false)
 await page.getByRole('tab',{name:'インボイス',exact:true}).click();await expect(maker).toBeEnabled();await expect(maker).toHaveValue('SNK');await expect.poll(()=>calls.at(-1)?.url.searchParams.get('manufacturer')).toBe('SNK')
 await page.reload();await expect(page.locator('.invoice-results')).toBeVisible();await page.goto('/exports?type=packing');await expect(maker).toBeDisabled();await expect(page.locator('.packing-results')).toBeVisible()
})
test('monitor exposes exactly four conditions without folding; clear and exports use only them',async({page})=>{
 const calls=await setup(page);await page.goto('/monitor');const panel=page.locator('.monitor-search')
 await expect(panel.locator('.el-form-item__label')).toHaveText(['契約番号','輸出許可番号','商品名','型番']);await expect(panel.getByRole('button')).toHaveText(['クリア','検索']);await expect(panel.getByRole('button',{name:/展開|折りたたむ|リセット/})).toHaveCount(0)
 for(const [label,value] of [['契約番号','SDK'],['輸出許可番号','G-N'],['商品名','Machine'],['型番','AP3L']])await panel.getByLabel(label,{exact:true}).fill(value)
 await panel.getByRole('button',{name:'検索',exact:true}).click();await expect.poll(()=>calls.at(-1)?.url.searchParams.get('contract')).toBe('SDK');let params=calls.at(-1)!.url.searchParams;expect(params.get('permit')).toBe('G-N');expect(params.get('product')).toBe('Machine');expect(params.get('model')).toBe('AP3L');expect([...params.keys()].sort()).toEqual(['contract','model','page','permit','product'])
 await page.locator('.search-output tbody .el-checkbox').first().click();const download=page.waitForEvent('download');await page.getByRole('button',{name:'CSV出力',exact:true}).click();await download;params=calls.filter(c=>c.output).at(-1)!.url.searchParams;for(const key of ['person','dateType','dateFrom','dateTo'])expect(params.has(key)).toBe(false)
 await panel.getByRole('button',{name:'クリア',exact:true}).click();for(const label of ['契約番号','輸出許可番号','商品名','型番'])await expect(panel.getByLabel(label,{exact:true})).toHaveValue('');await expect.poll(()=>calls.at(-1)?.url.searchParams.has('contract')).toBe(false)
 for(const width of [1920,1440,1024,768,390,320]){await page.setViewportSize({width,height:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);if(width<=640){const toggle=panel.locator('.search-card-toggle');await expect(toggle).toBeVisible();if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click()}await expect(panel.getByLabel('型番',{exact:true})).toBeVisible()}
})
