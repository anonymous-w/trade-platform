import {test, expect, type Page} from '@playwright/test'

async function setup(page: Page, loggedIn = true) {
  const requests: URL[] = []
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    requests.push(url)
    const path = url.pathname
    if (path === '/api/auth/me' && !loggedIn) return route.fulfill({status: 401, json: {error: 'login required'}})
    if (path === '/api/auth/login') {loggedIn = true; return route.fulfill({status: 204})}
    if (path === '/api/auth/logout') {loggedIn = false; return route.fulfill({status: 204})}
    const row = {export_id: 7, export_no: 'EXP-7', invoice_no: 'INV-7', equipment: 'Machine', models: 'Model',
      order_id: 8, order_no: 'ORDER-8', permit_id: 9, contract_no: 'CONTRACT-9', product_name: 'Product', model_no: 'Model',
      person_in_charge: '担当者', sourceId: 10, sourceRow: 2, warnings: [], rawCells: {}}
    let body: unknown = {rows: Array.from({length: 20}, (_, index) => ({...row, export_id: 7 + index, permit_id: 9 + index, sourceId: 10 + index})), total: 61}
    if (path === '/api/auth/me') body = {username: 'test', roles: ['ROLE_ADMIN']}
    if (path === '/api/auth/csrf') body = {token: 'test-token'}
    if (path.startsWith('/api/notifications')) body = {rows: [], unreadCount: 0, hasMore: false}
    if (/^\/api\/exports\/\d+$/.test(path)) body = {export: row, invoices: [], items: [], packingHeaders: [], containers: [], documents: []}
    if (/^\/api\/sales\/\d+$/.test(path)) body = {order: row, items: [], documents: []}
    if (/^\/api\/deadlines\/\d+$/.test(path)) body = {record: {...row, source_data: {}}, years: [], attachments: []}
    if (path === '/api/imports/deadlines/history') body = {rows: [], total: 0}
    if (['/api/imports/packing/batches', '/api/records/documents', '/api/records/monitoring'].includes(path)) body = []
    await route.fulfill({json: body})
  })
  return {requests, errors}
}
const searchPanel = (page: Page) => page.locator('.search-panel, .monitor-search')
const crumbs = (page: Page) => page.getByRole('navigation', {name: '現在の位置'})
const calls = (requests: URL[], path: string) => requests.filter(url => url.pathname === '/api' + path)
test('SNK image, logo background and caption each return home with native link and keyboard behavior',async({page})=>{
 const {errors}=await setup(page);await page.goto('/exports');const logo=page.getByRole('link',{name:'SNK ホーム',exact:true});await expect(logo).toHaveAttribute('href','/home');await expect(logo.getByRole('img',{name:'SNK',exact:true})).toHaveAttribute('draggable','false')
 await logo.getByRole('img',{name:'SNK',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 await page.goto('/monitor');await logo.click({position:{x:2,y:2}});await expect(page).toHaveURL(/\/home$/)
 await page.goto('/import?type=packing');await page.getByRole('link',{name:'輸出管理システム ホーム',exact:true}).click();await expect(page).toHaveURL(/\/home$/)
 await page.goto('/exports');await logo.focus();await page.keyboard.press('Enter');await expect(page).toHaveURL(/\/home$/);expect(errors).toEqual([])
})
test('SNK home link retains unsaved registration protection',async({page})=>{
 const {requests,errors}=await setup(page);await page.goto('/registration?type=packing');await page.getByLabel('契約番号',{exact:true}).fill('UNSAVED-SNK')
 await page.getByRole('img',{name:'SNK',exact:true}).click();let dialog=page.getByRole('dialog',{name:'未保存の変更'});await dialog.getByRole('button',{name:'入力を続ける',exact:true}).click();await expect(page).toHaveURL(/\/registration\?type=packing$/);await expect(page.getByLabel('契約番号',{exact:true})).toHaveValue('UNSAVED-SNK')
 await page.getByRole('img',{name:'SNK',exact:true}).click();dialog=page.getByRole('dialog',{name:'未保存の変更'});await dialog.getByRole('button',{name:'移動する',exact:true}).click();await expect(page).toHaveURL(/\/home$/);expect(calls(requests,'/export-registrations')).toHaveLength(0);expect(errors).toEqual([])
})
async function nextPage(page: Page, path: string) {
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api' + path)
  await page.locator('.el-pagination .el-pager').getByText('2', {exact: true}).click()
  await response
}

test('root authenticates first and login opens the business menu', async ({page}) => {
  const {errors} = await setup(page, false)
  await page.goto('/')
  await expect(page).toHaveURL(/\/login\?redirect=/)
  await page.getByLabel('ユーザーID', {exact: true}).fill('test')
  await page.getByLabel('パスワード', {exact: true}).fill('test-password')
  await page.getByRole('button', {name: 'ログイン', exact: true}).click()
  await expect(page).toHaveURL(/\/home$/)
  await expect(page.getByRole('heading', {level: 1, name: '業務メニュー'})).toBeVisible()
  expect(errors).toEqual([])
})

test('detail and preview breadcrumbs restore tab, hidden filter, draft, applied query and page', async ({page}) => {
  const {requests, errors} = await setup(page)
  await page.goto('/exports/records?view=records')
  await searchPanel(page).getByLabel('Invoice No.', {exact: true}).fill('APPLIED')
  await searchPanel(page).getByRole('button', {name: '展開'}).click()
  await searchPanel(page).getByLabel('取引先', {exact: true}).fill('Customer')
  await searchPanel(page).getByRole('button', {name: '折りたたむ'}).click()
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/exports')
  await searchPanel(page).getByRole('button', {name: '検索', exact: true}).click()
  await response
  await nextPage(page, '/exports')
  await searchPanel(page).getByLabel('Invoice No.', {exact: true}).fill('DRAFT')
  const count = calls(requests, '/exports').length
  await page.getByRole('button', {name: '詳細', exact: true}).first().click()
  await expect(crumbs(page)).toHaveText(/登録済み輸出（従来検索）\s*\/\s*輸出詳細/)
  await expect(page.locator('.page-title')).toHaveCount(0)
  await page.getByRole('button', {name: '原票を見る'}).click()
  await expect(crumbs(page)).toHaveText(/登録済み輸出（従来検索）\s*\/\s*輸出詳細\s*\/\s*原票プレビュー/)
  await crumbs(page).getByText('輸出詳細', {exact: true}).click()
  await expect(page).toHaveURL(/\/exports\/7$/)
  await crumbs(page).getByText('登録済み輸出（従来検索）', {exact: true}).click()
  await expect(page).toHaveURL(/\/exports\/records\?view=records$/)
  await expect(searchPanel(page).getByLabel('Invoice No.', {exact: true})).toHaveValue('DRAFT')
  await expect(searchPanel(page).getByRole('status')).toHaveText('詳細条件 1 件設定中')
  await expect(page.locator('.el-pager .is-active')).toHaveText('2')
  expect(calls(requests, '/exports')).toHaveLength(count)
  const paged = page.waitForResponse(r => new URL(r.url()).pathname === '/api/exports')
  await page.locator('.el-pagination .el-pager').getByText('3', {exact: true}).click()
  await paged
  expect(calls(requests, '/exports').at(-1)!.searchParams.get('invoiceNo')).toBe('APPLIED')
  expect(calls(requests, '/exports').at(-1)!.searchParams.get('customer')).toBe('Customer')
  expect(errors).toEqual([])
})

for (const mode of ['sales', 'monitor']) {
  test(`${mode}: detail return preserves deadline filters and page`, async ({page}) => {
    const {requests, errors} = await setup(page)
    await page.goto('/' + mode)
    await searchPanel(page).getByLabel('契約番号', {exact: true}).fill('CONTRACT')
    const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/deadlines')
    await searchPanel(page).getByRole('button', {name: '検索', exact: true}).click()
    await response
    await nextPage(page, '/deadlines')
    const count = calls(requests, '/deadlines').length
    await page.getByRole('button', {name: '詳細', exact: true}).first().click()
    await expect(crumbs(page)).toBeVisible()
    await crumbs(page).getByText(mode === 'sales' ? '販売管理' : '5年間監視記載', {exact: true}).click()
    await expect(searchPanel(page).getByLabel('契約番号', {exact: true})).toHaveValue('CONTRACT')
    await expect(page.locator('.el-pager .is-active')).toHaveText('2')
    expect(calls(requests, '/deadlines')).toHaveLength(count)
    expect(errors).toEqual([])
  })
}

test('container origin remains in breadcrumbs and returns to the filtered container list', async ({page}) => {
  const {requests, errors} = await setup(page)
  await page.goto('/containers?view=records')
  await page.getByLabel('型番', {exact: true}).fill('MODEL')
  await page.getByRole('button', {name: '検索', exact: true}).click()
  await nextPage(page, '/containers')
  const count = calls(requests, '/containers').length
  await page.getByRole('button', {name: '詳細', exact: true}).first().click()
  await expect(crumbs(page)).toHaveText(/コンテナ実績\s*\/\s*輸出詳細/)
  await crumbs(page).getByText('コンテナ実績', {exact: true}).click()
  await expect(page).toHaveURL(/\/containers\?view=records$/)
  await expect(page.getByLabel('型番', {exact: true})).toHaveValue('MODEL')
  await expect(page.locator('.el-pager .is-active')).toHaveText('2')
  expect(calls(requests, '/containers')).toHaveLength(count)
  expect(errors).toEqual([])
})

test('legacy sales tab and search survive preview and browser back navigation', async ({page}) => {
  const {errors} = await setup(page)
  await page.goto('/sales')
  await page.getByRole('tab', {name: '既存受注・販売'}).click()
  await searchPanel(page).getByLabel('受注No. / 取引先', {exact: true}).fill('ORDER')
  await nextPage(page, '/sales')
  await page.getByRole('button', {name: '詳細', exact: true}).first().click()
  await page.getByRole('button', {name: '帳票を見る'}).click()
  await expect(crumbs(page)).toHaveText(/販売管理\s*\/\s*受注詳細\s*\/\s*帳票プレビュー/)
  await page.goBack()
  await crumbs(page).getByText('販売管理', {exact: true}).click()
  await expect(page.getByRole('tab', {name: '既存受注・販売'})).toHaveAttribute('aria-selected', 'true')
  await expect(searchPanel(page).getByLabel('受注No. / 取引先', {exact: true})).toHaveValue('ORDER')
  await expect(page.locator('.el-pager .is-active')).toHaveText('2')
  expect(errors).toEqual([])
})

test('import invalidation refreshes retained queries without resetting their filters', async ({page}) => {
  const {requests, errors} = await setup(page)
  await page.goto('/monitor')
  await searchPanel(page).getByLabel('契約番号', {exact: true}).fill('KEEP')
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/deadlines')
  await searchPanel(page).getByRole('button', {name: '検索', exact: true}).click()
  await response
  await nextPage(page, '/deadlines')
  await page.getByRole('menuitem', {name: 'データ取込み', exact: true}).click()
  await page.locator('.el-radio-button').filter({hasText: '5年間監視データ'}).click()
  await expect(page.getByLabel('期限管理表Excel')).toBeVisible()
  const count = calls(requests, '/deadlines').length
  await page.evaluate(() => window.dispatchEvent(new Event('business-operation-complete')))
  const refreshed = page.waitForResponse(r => new URL(r.url()).pathname === '/api/deadlines')
  await page.getByRole('menuitem', {name: '5年間監視記載', exact: true}).click()
  await refreshed
  await expect(searchPanel(page).getByLabel('契約番号', {exact: true})).toHaveValue('KEEP')
  await expect(page.locator('.el-pager .is-active')).toHaveText('2')
  expect(calls(requests, '/deadlines')).toHaveLength(count + 1)
  expect(calls(requests, '/deadlines').at(-1)!.searchParams.get('contract')).toBe('KEEP')
  expect(calls(requests, '/deadlines').at(-1)!.searchParams.get('page')).toBe('1')
  expect(errors).toEqual([])
})

test('return restores the content scroll position', async ({page}) => {
  const {errors} = await setup(page)
  await page.setViewportSize({width: 1440, height: 600})
  await page.goto('/exports/records?view=records')
  await expect(page.getByRole('button', {name: '詳細', exact: true}).nth(5)).toBeVisible()
  const top = await page.locator('.content').evaluate(el => {el.scrollTop = 220; return el.scrollTop})
  await page.getByRole('button', {name: '詳細', exact: true}).nth(5).click()
  await expect(crumbs(page)).toBeVisible()
  await crumbs(page).getByText('登録済み輸出（従来検索）', {exact: true}).click()
  await expect.poll(() => page.locator('.content').evaluate(el => el.scrollTop)).toBeCloseTo(top, 0)
  expect(errors).toEqual([])
})
