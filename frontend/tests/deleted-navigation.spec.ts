import {test,expect,type Page} from '@playwright/test'
async function setup(page:Page,admin=true){
 const requests:URL[]=[]
 await page.route('**/api/**',route=>{
  const url=new URL(route.request().url());if(!url.pathname.startsWith('/api/'))return route.continue()
  if(url.pathname==='/api/auth/csrf')return route.fulfill({json:{token:'fixture'}})
  if(url.pathname==='/api/auth/me')return route.fulfill({json:{username:'fixture',roles:[admin?'ROLE_ADMIN':'ROLE_USER']}})
  if(url.pathname==='/api/business-records/deleted'){requests.push(url);return route.fulfill({json:{rows:[{kind:url.searchParams.get('type')==='deadline'?'deadline':'source',id:1,contract_no:'C-001',equipment_name:'Machine',deleted_at:'2026-11-16T01:02:00Z',deleted_by:'admin',version:2}],total:45}})}
  if(url.pathname.startsWith('/api/notifications'))return route.fulfill({json:{unreadCount:0,rows:[]}})
  return route.fulfill({json:{rows:[],total:0}})
 });return requests
}
test('both lists expose the same upper-right management entry and preserve module context',async({page})=>{
 const requests=await setup(page)
 for(const item of [{path:'/exports?type=invoice',scope:'exports',type:'exports',label:'輸出管理一覧'},{path:'/monitor',scope:'monitor',type:'deadline',label:'5年間監視記載'}]){
  await page.goto(item.path);const button=page.getByRole('button',{name:'削除済みデータ',exact:true});await expect(button).toBeVisible()
  const box=await button.boundingBox();expect(box!.x).toBeGreaterThan(800)
  await button.click();await expect(page).toHaveURL(new RegExp('/exports/deleted\\?scope='+item.scope+'$'))
  await expect.poll(()=>requests.at(-1)?.searchParams.get('type')).toBe(item.type)
  await expect(page.locator('.el-breadcrumb')).toContainText(item.label)
  await page.reload();await expect(page.locator('.el-breadcrumb')).toContainText(item.label)
  await expect(page.getByRole('button',{name:'CSV出力',exact:true})).toHaveCount(0)
  await expect(page.getByRole('button',{name:'一覧印刷',exact:true})).toHaveCount(0)
  await page.getByRole('button',{name:'一覧に戻る',exact:true}).click();await expect(page).toHaveURL(new RegExp(item.path.split('?')[0]+'(?:\\?|$)'))
 }
})
test('server-side type/search filters reset pagination and survive reload; drafts do not alter page queries',async({page})=>{
 const requests=await setup(page);await page.goto('/exports/deleted?scope=monitor')
 await expect(page.locator('.deleted-search .el-select')).toContainText('5年間監視データ')
 await page.getByLabel('削除済みデータの検索',{exact:true}).fill('C-00');await page.getByRole('button',{name:'検索',exact:true}).click()
 await expect.poll(()=>requests.at(-1)?.searchParams.get('keyword')).toBe('C-00')
 await page.getByLabel('削除済みデータの検索',{exact:true}).fill('UNSUBMITTED')
 await page.locator('.el-pager').getByText('2',{exact:true}).click();await expect.poll(()=>requests.at(-1)?.searchParams.get('page')).toBe('1');expect(requests.at(-1)?.searchParams.get('keyword')).toBe('C-00')
 await page.locator('.deleted-search .el-select').click();await page.getByRole('option',{name:'インボイス',exact:true}).click()
 await expect.poll(()=>requests.at(-1)?.searchParams.get('type')).toBe('invoice-source');expect(requests.at(-1)?.searchParams.get('page')).toBe('0')
 await page.reload();await expect(page.locator('.deleted-search .el-select')).toContainText('インボイス');await expect(page.getByLabel('削除済みデータの検索',{exact:true})).toHaveValue('C-00')
 await expect(page.locator('.el-table')).toContainText('2026/11/16 10:02')
})
test('restoring the last row on the final page moves to the last available page',async({page})=>{
 await setup(page);let restored=false
 await page.route('**/api/business-records/deleted?**',route=>route.fulfill({json:{rows:restored?[]:[{kind:'source',id:1,contract_no:'C-LAST',equipment_name:'Machine',version:2}],total:restored?20:21}}))
 await page.route('**/api/business-records/source/1',route=>route.fulfill({json:{version:2,fields:{contractNo:'C-LAST'}}}))
 await page.route('**/api/business-records/source/1/restore',route=>{restored=true;return route.fulfill({json:{deleted:false}})})
 await page.goto('/exports/deleted?scope=exports&type=source&page=2');await page.getByRole('button',{name:'復元',exact:true}).click();await page.getByRole('dialog',{name:'復元の確認'}).getByRole('button',{name:'復元',exact:true}).click()
 await expect.poll(()=>new URL(page.url()).searchParams.get('page')).toBe('1');await expect(page.locator('.deleted-summary')).toContainText('20 件');expect(restored).toBe(true)
})
test('empty results distinguish an empty category from an unmatched submitted search',async({page})=>{
 await setup(page);await page.route('**/api/business-records/deleted?**',route=>route.fulfill({json:{rows:[],total:0}}))
 await page.goto('/exports/deleted?scope=monitor');await expect(page.locator('.el-table__empty-text')).toContainText('この区分の削除済みデータはありません')
 await page.getByLabel('削除済みデータの検索',{exact:true}).fill('MISSING');await page.getByRole('button',{name:'検索',exact:true}).click();await expect(page.locator('.el-table__empty-text')).toContainText('検索条件に一致する削除済みデータはありません')
 await page.getByLabel('削除済みデータの検索',{exact:true}).fill('');await page.getByRole('button',{name:'検索',exact:true}).click();await expect(page.locator('.el-table__empty-text')).toContainText('この区分の削除済みデータはありません')
})
test('management stays usable on small screens and is hidden from ordinary users',async({page})=>{
 await setup(page)
 for(const path of ['/exports','/monitor','/exports/deleted?scope=monitor']){
  await page.goto(path)
  for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:950});await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)}
 }
 await setup(page,false)
 await page.goto('/exports');await expect(page.getByRole('button',{name:'削除済みデータ',exact:true})).toHaveCount(0)
 await page.goto('/monitor');await expect(page.getByRole('button',{name:'削除済みデータ',exact:true})).toHaveCount(0)
 await page.goto('/exports/deleted?scope=monitor');await expect(page.locator('.el-alert')).toContainText('管理者権限');await expect(page.getByRole('button',{name:'復元',exact:true})).toHaveCount(0)
})


for(const entry of ['/admin/deleted','/exports/deleted?scope=exports','/exports/deleted?scope=monitor']){
 for(const kind of ['registration','source','invoice-source','deadline']){
  test(`recycle detail returns to ${entry} with ${kind} filters/page after refresh or breadcrumb`,async({page})=>{
   await setup(page)
   await page.route('**/api/business-records/deleted?**',route=>route.fulfill({json:{rows:[{kind,id:11,version:2,contract_no:'C-RETURN',equipment_name:'Machine',deleted_at:'2026-11-16T01:02:00Z'}],total:45}}))
   await page.route('**/api/business-exports/details/**',route=>route.fulfill({json:{kind,view:kind==='invoice-source'?'invoice':'packing',record:{record_id:11,record_version:2,contract_no:'C-RETURN',equipment_name:'Machine',deleted_at:'2026-11-16T01:02:00Z'},sections:[]}}))
   await page.route('**/api/deadlines/11',route=>route.fulfill({json:{record:{permit_id:11,version:2,contract_no:'C-RETURN',deleted_at:'2026-11-16T01:02:00Z',source_data:{}},years:[],attachments:[]}}))
   const origin=entry+(entry.includes('?')?'&':'?')+'type='+kind+'&keyword=C-RETURN&page=2'
   await page.goto(origin);await page.getByRole('button',{name:'詳細',exact:true}).click();await expect.poll(()=>new URL(page.url()).searchParams.get('returnTo')).toBe(origin)
   await page.reload();await expect(page.locator('.el-breadcrumb')).toContainText('削除済みデータ');await page.getByRole('button',{name:'削除済みデータに戻る',exact:true}).click();await expect(page).toHaveURL(origin);await expect(page.getByLabel('削除済みデータの検索',{exact:true})).toHaveValue('C-RETURN');await expect(page.locator('.deleted-footer .el-pager .is-active')).toHaveText('2')
   await page.getByRole('button',{name:'詳細',exact:true}).click();await expect(page.getByRole('button',{name:'削除済みデータに戻る',exact:true})).toBeVisible();await page.locator('.el-breadcrumb').getByText('削除済みデータ',{exact:true}).click();await expect(page).toHaveURL(origin)
   await page.getByRole('button',{name:'詳細',exact:true}).click();await expect(page.getByRole('button',{name:'削除済みデータに戻る',exact:true})).toBeVisible();await page.goBack();await expect(page).toHaveURL(origin)
  })
 }
}

test('detail ignores external and unrelated return destinations',async({page})=>{
 await setup(page)
 await page.route('**/api/business-exports/details/**',route=>route.fulfill({json:{kind:'source',view:'packing',record:{record_id:11},sections:[]}}))
 for(const invalid of ['https://example.com','//example.com','/admin/users','/exports/deleted/other','/admin/deleted#fragment']){
  await page.goto('/exports/results/source/11?returnTo='+encodeURIComponent(invalid));await expect(page.getByRole('button',{name:'削除済みデータに戻る',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'一覧に戻る',exact:true})).toBeVisible()
 }
})


test('clear resets recycle filters, URL, page and selection using the real query path',async({page})=>{
 const calls=await setup(page);await page.goto('/admin/deleted?type=deadline&keyword=Machine&page=2');await page.locator('.el-table__body-wrapper .el-checkbox').first().click();await expect(page.getByRole('button',{name:'選択解除',exact:true})).toBeVisible();await page.locator('.management-search').getByRole('button',{name:'クリア',exact:true}).click();await expect.poll(()=>calls.at(-1)?.searchParams.get('type')).toBe('all');expect(calls.at(-1)?.searchParams.get('keyword')||'').toBe('');expect(calls.at(-1)?.searchParams.get('page')).toBe('0');await expect(page.getByRole('button',{name:'選択解除',exact:true})).toHaveCount(0);await expect(page.getByLabel('削除済みデータの検索',{exact:true})).toHaveValue('');await page.reload();await expect(page.locator('.deleted-search .el-select')).toContainText('すべてのデータ')
})
test('a record entered by hand that an import replaced is marked and restored only with a warning',async({page})=>{
 await setup(page);let body=''
 await page.route('**/api/business-records/deleted?**',route=>route.fulfill({json:{rows:[{kind:'invoice-source',id:5,contract_no:'C-HAND',equipment_name:'Lathe',deleted_at:'2026-11-16T01:02:00Z',deleted_by:'admin',version:2,replaced_by_import:7}],total:1}}))
 await page.route('**/api/business-records/invoice-source/5',route=>route.fulfill({json:{version:2,deleted:true,replacedByImport:7,fields:{contractNo:'C-HAND',goods:'Lathe'}}}))
 await page.route('**/api/business-records/invoice-source/5/restore',route=>{body=route.request().postData()||'';return route.fulfill({json:{deleted:false}})})
 await page.goto('/exports/deleted?scope=exports');await expect(page.locator('.el-table')).toContainText('取込み No.7 で置換')
 await page.getByRole('button',{name:'復元',exact:true}).click();const dialog=page.getByRole('dialog',{name:'復元の確認'})
 await expect(dialog).toContainText('取込管理番号 7');await expect(dialog).toContainText('重複して数量・金額が計上されます')
 await dialog.getByRole('button',{name:'復元',exact:true}).click();await expect.poll(()=>body).toContain('"restoreReplaced":true')
})
