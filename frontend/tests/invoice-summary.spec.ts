import {test,expect,type Page} from '@playwright/test'
async function setup(page:Page){
 const state={calls:[] as URL[],fail:false}
 await page.route('**/api/**',route=>{
  const u=new URL(route.request().url()),path=u.pathname;if(!path.startsWith('/api/'))return route.continue()
  if(path==='/api/auth/me')return route.fulfill({json:{username:'viewer',roles:['ROLE_USER']}})
  if(path.startsWith('/api/notifications'))return route.fulfill({json:{rows:[],unreadCount:0,readCount:0}})
  if(path==='/api/business-exports'){
   state.calls.push(u);if(state.fail)return route.fulfill({status:500,json:{error:'検索できませんでした'}})
   const filtered=!!u.searchParams.get('model'),empty=u.searchParams.get('contract')==='NONE',invoice=u.searchParams.get('type')==='invoice',summaries=empty||!invoice?[]:filtered?[{contractNo:'SCN027',currencyCode:'JPY',amount:'3820000',rowCount:1,missingAmountCount:0}]:[{contractNo:'SCN027',currencyCode:'JPY',amount:'26270000',rowCount:4,missingAmountCount:0},{contractNo:'PRECISE',currencyCode:'USD',amount:'9007199254740993.1234567890123456790',rowCount:2,missingAmountCount:1},{contractNo:'PRECISE',currencyCode:'JPY',amount:'10.25',rowCount:1,missingAmountCount:0},{contractNo:'UNKNOWN',currencyCode:null,amount:'12.5',rowCount:1,missingAmountCount:0},{contractNo:'MISSING',currencyCode:'JPY',amount:null,rowCount:2,missingAmountCount:2}]
   return route.fulfill({json:{rows:empty?[]:[{kind:invoice?'invoice-source':'source',record_id:1,contract_no:'SCN027',equipment_name:'Machine',model_no:'PSG',manufacturer:'Maker',line_amount:'3820000',currency_code:'JPY',contract_total:'999999999'}],total:empty?0:filtered?1:41,summaries}})
  }
  return route.fulfill({json:{rows:[],total:0}})
 });return state
}

test('Invoice shows original contract totals alongside exact filtered per-contract/currency summaries',async({page})=>{
 await setup(page);await page.goto('/exports?type=invoice');const summary=page.getByRole('region',{name:'検索結果の金額合計',exact:true});await expect(summary).toBeVisible();await expect(page.locator('.invoice-results').getByRole('columnheader',{name:'契約総額',exact:true})).toHaveCount(1);await expect(page.locator('.invoice-results .el-table__body-wrapper')).toContainText('999,999,999');await expect(summary.locator('.invoice-summary-item').filter({hasText:'SCN027'})).toContainText('26,270,000円');await expect(summary).toContainText('9,007,199,254,740,993.1234567890123456790');await expect(summary).toContainText('入力済み分 ／ 金額未入力 1 件');await expect(summary.locator('.invoice-summary-item').filter({hasText:'MISSING'})).toContainText('—');await expect(summary).toContainText('通貨未設定');await expect(summary.locator('.invoice-summary-item').filter({hasText:'PRECISE'})).toHaveCount(2)
 await page.locator('.el-pager').getByText('2',{exact:true}).click();await expect(summary.locator('.invoice-summary-item').filter({hasText:'SCN027'})).toContainText('26,270,000円')
 const bounds=await page.evaluate(()=>({table:document.querySelector('.invoice-results')!.getBoundingClientRect().bottom,pagination:document.querySelector('.result-footer')!.getBoundingClientRect(),summary:document.querySelector('.invoice-result-summary')!.getBoundingClientRect().top}));expect(bounds.pagination.top).toBeGreaterThanOrEqual(bounds.table);expect(bounds.pagination.bottom).toBeLessThanOrEqual(bounds.summary)
 for(const width of [1920,1024,390,320]){await page.setViewportSize({width,height:1000});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
})

test('combined search updates the subtotal, drafts do not, clear restores and empty/failure hides stale totals',async({page})=>{
 const state=await setup(page);await page.goto('/exports?type=invoice');const summary=page.getByRole('region',{name:'検索結果の金額合計',exact:true});await expect(summary).toContainText('26,270,000');await page.getByLabel('契約番号',{exact:true}).fill('SCN027');await page.getByLabel('型番',{exact:true}).fill('PSG');await page.getByLabel('メーカー',{exact:true}).fill('Maker');await expect(summary).toContainText('26,270,000');await page.getByRole('button',{name:'検索',exact:true}).click();await expect(summary).toContainText('3,820,000');expect(state.calls.at(-1)?.searchParams.get('contract')).toBe('SCN027');expect(state.calls.at(-1)?.searchParams.get('model')).toBe('PSG');expect(state.calls.at(-1)?.searchParams.get('manufacturer')).toBe('Maker')
 await page.getByRole('button',{name:'クリア',exact:true}).click();await expect(summary).toContainText('26,270,000');await page.getByLabel('契約番号',{exact:true}).fill('NONE');await page.getByRole('button',{name:'検索',exact:true}).click();await expect(summary).toHaveCount(0);await page.getByRole('button',{name:'クリア',exact:true}).click();await expect(summary).toBeVisible();state.fail=true;await page.getByRole('button',{name:'検索',exact:true}).click();await expect(summary).toHaveCount(0);await expect(page.locator('.el-alert')).toContainText('検索できませんでした')
})

test('Packing does not show Invoice totals after switching tabs',async({page})=>{
 await setup(page);await page.goto('/exports?type=invoice');await expect(page.getByRole('region',{name:'検索結果の金額合計',exact:true})).toBeVisible();await page.getByRole('tab',{name:'パッキングリスト',exact:true}).click();await expect(page.getByRole('region',{name:'検索結果の金額合計',exact:true})).toHaveCount(0)
})
