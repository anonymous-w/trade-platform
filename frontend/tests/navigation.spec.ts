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

for (const mode of ['monitor']) {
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
    // The list shows breadcrumbs too: wait for the detail page itself before going back.
    await expect(page).toHaveURL(/\/monitor\/\d+$/)
    await expect(page.getByRole('heading', {level: 1, name: '監視詳細'})).toBeVisible()
    await crumbs(page).getByText(mode === 'sales' ? '販売管理' : '5年間監視記載', {exact: true}).click()
    await expect(searchPanel(page).getByLabel('契約番号', {exact: true})).toHaveValue('CONTRACT')
    await expect(page.locator('.el-pager .is-active')).toHaveText('2')
    expect(calls(requests, '/deadlines')).toHaveLength(count)
    expect(errors).toEqual([])
  })
}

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
  await page.goto('/monitor')
  const detail = page.getByRole('button', {name: '詳細', exact: true}).nth(5)
  await expect(detail).toBeVisible()
  // Monitor rows are tall: bring the button into view first, then remember the position the user leaves from.
  await detail.scrollIntoViewIfNeeded()
  const top = await page.locator('.content').evaluate(el => el.scrollTop)
  expect(top).toBeGreaterThan(0)
  await detail.click()
  await expect(page).toHaveURL(/\/monitor\/\d+$/)
  await expect(page.getByRole('heading', {level: 1, name: '監視詳細'})).toBeVisible()
  await crumbs(page).getByText('5年間監視記載', {exact: true}).click()
  await expect.poll(() => page.locator('.content').evaluate(el => el.scrollTop)).toBeCloseTo(top, 0)
  expect(errors).toEqual([])
})
