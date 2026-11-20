import {test, expect, type Page} from '@playwright/test'

const runtimeErrors = new WeakMap<Page, string[]>()
test.afterEach(({page}) => expect(runtimeErrors.get(page) ?? []).toEqual([]))

// Mock only the transport: the actual Vue pages, date picker, router and query serialization run in Chromium.
async function setup(page: Page) {
  const requests: URL[] = []
  const errors: string[] = []
  runtimeErrors.set(page, errors)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    requests.push(url)
    if (url.pathname.endsWith('export.csv')) {
      return route.fulfill({contentType: 'text/csv', body: 'record\nexample'})
    }
    const row = {export_id: 7, export_no: 'EXP-7', invoice_no: 'INV-7', equipment: 'Machine', models: 'Model',
      order_id: 8, order_no: 'ORDER-8', permit_id: 9, contract_no: 'CONTRACT-9', product_name: 'Product', model_no: 'Model', person_in_charge: '担当者',
      sourceId: 10, sourceRow: 2, warnings: [], rawCells: {}}
    let body: unknown = route.request().headers()['x-export-values']==='text'?{rows:Array.from({length:41},(_,i)=>({...row,export_id:i+1,order_id:i+1})),total:41}:{rows: [row], total: 41}
    if (url.pathname === '/api/auth/me') body = {username: 'test', roles: ['ROLE_ADMIN']}
    if (url.pathname.startsWith('/api/notifications')) body = {rows: [], unreadCount: 0, hasMore: false}
    if (url.pathname === '/api/exports/7') body = {export: row, invoices: [], items: [], packingHeaders: [], containers: [], documents: []}
    await route.fulfill({json: body})
  })
  return requests
}
const panel = (page: Page) => page.locator('.search-panel')
const field = (page: Page, label: string) => panel(page).locator('.el-form-item').filter({has: page.getByText(label, {exact: true})}).first()
const input = (page: Page, label: string) => field(page, label).locator('input').first()
const last = (requests: URL[], path: string) => requests.filter(url => url.pathname === '/api' + path).at(-1)!
async function submit(page: Page, path: string) {
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api' + path)
  await panel(page).getByRole('button', {name: '検索', exact: true}).click()
  await response
}
async function reset(page: Page, path: string) {
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api' + path)
  await panel(page).getByRole('button', {name: 'リセット'}).click()
  await response
}
async function setDates(page: Page) {
  const range = panel(page).locator('.el-date-editor')
  await range.getByPlaceholder('開始日').fill('2026/01/01')
  await range.getByPlaceholder('終了日').fill('2026/10/20')
  await range.getByPlaceholder('終了日').press('Tab')
  await panel(page).locator('header').click()
  await expect(range.getByPlaceholder('開始日')).toHaveValue('2026/01/01')
}
async function clearDates(page: Page) {
  const range = panel(page).locator('.el-date-editor')
  await range.hover()
  await range.locator('.el-range__close-icon').click()
  await expect(range.getByPlaceholder('開始日')).toHaveValue('')
  await expect(range.getByPlaceholder('終了日')).toHaveValue('')
}
async function assertToggleIsLocal(page: Page, requests: URL[], path: string) {
  const before = requests.filter(url => url.pathname === '/api' + path).length
  await panel(page).getByRole('button', {name: '折りたたむ'}).click()
  await expect(panel(page).getByRole('button', {name: '展開'})).toHaveAttribute('aria-expanded', 'false')
  await page.waitForTimeout(150)
  expect(requests.filter(url => url.pathname === '/api' + path)).toHaveLength(before)
}
async function nextPage(page: Page, path: string) {
  const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api' + path)
  await page.locator('.el-pagination .el-pager').getByText('2', {exact: true}).click()
  await response
}
async function csv(page: Page, requests: URL[], path: string) {
  await page.getByRole('button',{name:'検索結果をすべて選択（41 件）',exact:true}).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', {name: 'CSV出力'}).click()
  await download
  return last(requests, path).searchParams
}

test('export: compact layout, retained hidden values, query/pagination/CSV/reset/detail', async ({page}, info) => {
  const requests = await setup(page)
  await page.goto('/exports/records?view=records')
  await expect(input(page, 'Invoice No.')).toBeVisible()
  await expect(input(page, '取引先')).toBeHidden()
  const collapsed = (await panel(page).boundingBox())!.height
  await page.screenshot({path: info.outputPath('export-collapsed.png')})
  await panel(page).getByRole('button', {name: '展開'}).click()
  const expanded = (await panel(page).boundingBox())!.height
  expect(expanded - collapsed).toBeGreaterThan(50)
  await input(page, 'Invoice No.').fill('INV')
  await input(page, '取引先').fill('Customer')
  await input(page, 'キーワード（輸出No.・Invoice・設備・型番・取引先）').fill('keyword')
  await page.screenshot({path: info.outputPath('export-expanded.png')})
  await assertToggleIsLocal(page, requests, '/exports')
  await expect(panel(page).getByRole('status')).toHaveText('詳細条件 2 件設定中')
  await submit(page, '/exports')
  expect(last(requests, '/exports').searchParams.get('customer')).toBe('Customer')
  await input(page, 'Invoice No.').fill('unsubmitted')
  await nextPage(page, '/exports')
  const params = last(requests, '/exports').searchParams
  expect(params.get('page')).toBe('1')
  expect(params.get('invoiceNo')).toBe('INV')
  const exported = await csv(page, requests, '/exports')
  expect(exported.get('customer')).toBe('Customer')
  expect(exported.get('invoiceNo')).toBe('INV')
  await reset(page, '/exports')
  expect(last(requests, '/exports').searchParams.has('customer')).toBe(false)
  expect(last(requests, '/exports').searchParams.has('keyword')).toBe(false)
  expect(last(requests, '/exports').searchParams.get('page')).toBe('0')
  await expect(panel(page).getByRole('status')).toHaveCount(0)
  await panel(page).getByRole('button', {name: '展開'}).click()
  await expect(input(page, '取引先')).toHaveValue('')
  await page.getByRole('button', {name: '詳細', exact: true}).first().click()
  await expect(page).toHaveURL(/\/exports\/7$/)
})

for (const mode of ['exports', 'sales']) {
  test(`${mode}: date range submits both bounds and clear/reset removes both`, async ({page}) => {
    const requests = await setup(page)
    const path = mode === 'exports' ? '/exports' : '/deadlines'
    await page.goto(mode === 'exports' ? '/exports/records?view=records' : '/' + mode)
    await expect(panel(page)).toBeVisible()
    await setDates(page)
    await submit(page, path)
    expect(last(requests, path).searchParams.get('dateFrom')).toBe('2026-01-01')
    expect(last(requests, path).searchParams.get('dateTo')).toBe('2026-10-20')
    await clearDates(page)
    await submit(page, path)
    expect(last(requests, path).searchParams.has('dateFrom')).toBe(false)
    expect(last(requests, path).searchParams.has('dateTo')).toBe(false)
    await setDates(page)
    await reset(page, path)
    expect(last(requests, path).searchParams.has('dateFrom')).toBe(false)
    await expect(panel(page).getByPlaceholder('終了日')).toHaveValue('')
  })
}

for (const mode of ['sales']) {
  test(`${mode}: independent defaults, supported advanced filters persist through pagination and reset`, async ({page}) => {
    const requests = await setup(page)
    await page.goto('/' + mode)
    await expect(input(page, '契約番号')).toBeVisible()
    await expect(input(page, '輸出許可番号')).toBeHidden()
    await expect(field(page, mode === 'monitor' ? '有効期限' : '経済産業省輸出許可日')).toBeVisible()
    await panel(page).getByRole('button', {name: '展開'}).click()
    await input(page, '輸出許可番号').fill('PERMIT')
    await input(page, mode === 'monitor' ? '商品名' : '担当者').fill('advanced')
    await assertToggleIsLocal(page, requests, '/deadlines')
    await expect(panel(page).getByRole('status')).toHaveText('詳細条件 2 件設定中')
    await submit(page, '/deadlines')
    await nextPage(page, '/deadlines')
    const params = last(requests, '/deadlines').searchParams
    expect(params.get('permit')).toBe('PERMIT')
    expect(params.get(mode === 'monitor' ? 'product' : 'person')).toBe('advanced')
    expect(params.get('dateType')).toBe(mode === 'monitor' ? 'validUntil' : 'permitDate')
    expect(params.get('page')).toBe('1')
    await reset(page, '/deadlines')
    expect(last(requests, '/deadlines').searchParams.has('permit')).toBe(false)
    expect(last(requests, '/deadlines').searchParams.has(mode === 'monitor' ? 'product' : 'person')).toBe(false)
    expect(last(requests, '/deadlines').searchParams.get('page')).toBe('0')
  })
}

test('sales: supported date type remains visible in basic label and resets to default', async ({page}) => {
  const requests = await setup(page)
  await page.goto('/sales')
  await setDates(page)
  await panel(page).getByRole('button', {name: '展開'}).click()
  await field(page, '日付種類').locator('.el-select').click()
  await page.getByRole('option', {name: '貨物B/L日付'}).click()
  await panel(page).getByRole('button', {name: '折りたたむ'}).click()
  await expect(field(page, '貨物B/L日付')).toBeVisible()
  await expect(panel(page).getByRole('status')).toHaveText('詳細条件 1 件設定中')
  await submit(page, '/deadlines')
  expect(last(requests, '/deadlines').searchParams.get('dateType')).toBe('blDate')
  await reset(page, '/deadlines')
  expect(last(requests, '/deadlines').searchParams.get('dateType')).toBe('permitDate')
})

test('packing sources: real source fields, hidden checkbox and port reset', async ({page}) => {
  const requests = await setup(page)
  await page.goto('/containers?view=packing')
  await expect(input(page, '型番')).toBeVisible()
  await expect(panel(page).getByText('Invoice No.', {exact: true})).toHaveCount(0)
  await panel(page).getByRole('button', {name: '展開'}).click()
  await input(page, '出発港').fill('YOKOHAMA')
  await panel(page).getByText('要確認のみ', {exact: true}).click()
  await expect(panel(page).getByRole('checkbox', {name: '要確認のみ'})).toBeChecked()
  await assertToggleIsLocal(page, requests, '/packing-sources')
  await expect(panel(page).getByRole('status')).toHaveText('詳細条件 2 件設定中')
  await submit(page, '/packing-sources')
  expect(last(requests, '/packing-sources').searchParams.get('departurePort')).toBe('YOKOHAMA')
  expect(last(requests, '/packing-sources').searchParams.get('reviewOnly')).toBe('true')
  await reset(page, '/packing-sources')
  expect(last(requests, '/packing-sources').searchParams.has('departurePort')).toBe(false)
  expect(last(requests, '/packing-sources').searchParams.get('reviewOnly')).toBe('false')
})

test('legacy sales: existing q-only API and CSV retain applied search', async ({page}) => {
  const requests = await setup(page)
  await page.goto('/sales')
  await page.getByRole('tab', {name: '既存受注・販売'}).click()
  await input(page, '受注No. / 取引先').fill('ORDER')
  await submit(page, '/sales')
  expect(last(requests, '/sales').searchParams.get('q')).toBe('ORDER')
  expect((await csv(page, requests, '/sales')).get('q')).toBe('ORDER')
  await reset(page, '/sales')
  expect(last(requests, '/sales').searchParams.has('q')).toBe(false)
})

test('mobile: search controls stay inside the viewport', async ({page}) => {
  await setup(page)
  await page.setViewportSize({width: 390, height: 844})
  await page.goto('/exports/records?view=records')
  await expect(input(page, 'Invoice No.')).toBeVisible()
  for (const locator of [panel(page), panel(page).locator('.el-date-editor'), panel(page).locator('.search-actions')]) {
    const bounds = (await locator.boundingBox())!
    expect(bounds.x).toBeGreaterThanOrEqual(0)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390)
  }
})
