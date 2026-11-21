import { test, expect, type Page } from '@playwright/test';

// Transport fixtures only: the production UI always reads the real API.
async function setup(page: Page) {
  const requests: URL[] = [];
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
    requests.push(url);
    const path = url.pathname;
    if (path === '/api/auth/me')
      return route.fulfill({ json: { username: 'tester', roles: ['ROLE_ADMIN'], permissions: ['DATA_IMPORT'] } });
    if (path === '/api/auth/csrf') return route.fulfill({ json: { token: 'test-token' } });
    if (path.startsWith('/api/notifications'))
      return route.fulfill({ json: { rows: [], unreadCount: 0, readCount: 0, hasMore: false } });
    if (path === '/api/business-exports') {
      const page = Number(url.searchParams.get('page') || 0);
      return route.fulfill({
        json: {
          rows: Array.from({ length: 20 }, (_, i) => ({
            kind: 'invoice-source',
            record_id: page * 20 + i + 1,
            contract_no: 'SCN0' + i,
            equipment_name: 'Machine ' + i,
            quantity: String(i),
            line_amount: String(i * 10)
          })),
          total: 45,
          summaries: []
        }
      });
    }
    if (path === '/api/deadlines/upcoming')
      return route.fulfill({
        json: {
          today: '2026-11-20',
          windowDays: 30,
          overdue: 1,
          soon: 1,
          rows: [
            {
              permit_id: 4,
              contract_no: 'SDK117',
              product_name: 'Lathe',
              export_permit_no: 'P-4',
              year_no: 1,
              due_date: '2025-12-31',
              days_left: -324,
              deadline_status: 'OVERDUE'
            },
            {
              permit_id: 3,
              contract_no: 'SDK112',
              product_name: 'Mill',
              export_permit_no: 'P-3',
              year_no: 2,
              due_date: '2026-12-10',
              days_left: 20,
              deadline_status: 'SOON'
            }
          ]
        }
      });
    if (path === '/api/deadlines')
      return route.fulfill({
        json: {
          today: '2026-11-20',
          total: 2,
          rows: [
            {
              permit_id: 4,
              contract_no: 'SDK117',
              product_name: 'Lathe',
              model_no: 'L-1',
              deadline_status: 'OVERDUE',
              next_due_date: '2025-12-31',
              next_due_year: 1,
              days_left: -324,
              years_json: '[]'
            },
            {
              permit_id: 3,
              contract_no: 'SDK112',
              product_name: 'Mill',
              model_no: 'M-1',
              deadline_status: 'SOON',
              next_due_date: '2026-12-10',
              next_due_year: 2,
              days_left: 20,
              years_json: '[]'
            }
          ]
        }
      });
    if (/^\/api\/deadlines\/\d+$/.test(path))
      return route.fulfill({
        json: {
          today: '2026-11-20',
          soonDays: 30,
          canEdit: true,
          record: { permit_id: 4, version: 1, contract_no: 'SDK117', product_name: 'Lathe', source_data: {} },
          attachments: [],
          years: [
            { year_no: 1, source_due_date: '2025-12-31', source_completed_date: null },
            { year_no: 2, source_due_date: '2026-12-10', source_completed_date: null },
            { year_no: 3, source_due_date: '2027-12-31', source_completed_date: null },
            { year_no: 4, source_due_date: '2028-12-31', manual_completed_date: '2026-01-05' }
          ]
        }
      });
    if (path.startsWith('/api/business-exports/details/'))
      return route.fulfill({
        json: {
          kind: 'invoice-source',
          view: 'invoice',
          canEdit: false,
          sections: [],
          record: { record_id: 1, record_version: 1, contract_no: 'SCN00', equipment_name: 'Machine 0' }
        }
      });
    if (path === '/api/related-records')
      return route.fulfill({
        json: {
          contractNo: url.searchParams.get('contract'),
          shown: 5,
          groups: [
            {
              key: 'invoice',
              label: 'インボイス',
              total: 7,
              rows: [{ kind: 'invoice-source', id: 21, title: 'Lathe', model: 'L-1', detail: 'Maker' }]
            },
            {
              key: 'packing',
              label: 'パッキングリスト',
              total: 1,
              rows: [{ kind: 'registration', id: 5, title: 'Lathe body', model: 'L-1', detail: 'Body' }]
            },
            { key: 'monitor', label: '5年間監視', total: 0, rows: [] }
          ]
        }
      });
    return route.fulfill({ json: { rows: [], total: 0 } });
  });
  return { requests, errors };
}
const calls = (requests: URL[], path: string) => requests.filter(u => u.pathname === '/api' + path);

test('export list conditions, page and sort live in the URL and survive reload and back navigation', async ({
  page
}) => {
  const { requests, errors } = await setup(page);
  await page.goto('/exports');
  await page.getByLabel('契約番号', { exact: true }).fill('SCN0');
  await page.getByRole('button', { name: '検索', exact: true }).click();
  await expect(page).toHaveURL(/\/exports\?type=invoice&contract=SCN0$/);
  await page.locator('.el-pager li').filter({ hasText: '2' }).click();
  await expect(page).toHaveURL(/contract=SCN0&page=2$/);
  await page
    .getByRole('columnheader', { name: /^明細金額/ })
    .locator('.cell')
    .click({ position: { x: 8, y: 8 } });
  await expect(page).toHaveURL(/contract=SCN0&sort=amount&order=asc$/);
  expect(calls(requests, '/business-exports').at(-1)!.searchParams.get('sort')).toBe('amount');
  expect(calls(requests, '/business-exports').at(-1)!.searchParams.get('page')).toBe('0');
  await page.reload();
  await expect(page.getByLabel('契約番号', { exact: true })).toHaveValue('SCN0');
  expect(calls(requests, '/business-exports').at(-1)!.searchParams.get('contract')).toBe('SCN0');
  expect(calls(requests, '/business-exports').at(-1)!.searchParams.get('order')).toBe('asc');
  // Search, paging and sorting replace the history entry; leaving for a detail and going back restores the list.
  await page.getByRole('button', { name: '詳細', exact: true }).first().click();
  await expect(page).toHaveURL(/\/exports\/results\/invoice-source\/\d+$/);
  await page.goBack();
  await expect(page).toHaveURL(/contract=SCN0&sort=amount&order=asc$/);
  await expect(page.getByLabel('契約番号', { exact: true })).toHaveValue('SCN0');
  // A shared link opens exactly that list.
  await page.goto('/exports?type=packing&model=M-9');
  await expect(page.getByLabel('型番', { exact: true })).toHaveValue('M-9');
  expect(calls(requests, '/business-exports').at(-1)!.searchParams.get('type')).toBe('packing');
  expect(errors).toEqual([]);
});

test('query-only changes on the same list do not re-check the session', async ({ page }) => {
  const { requests, errors } = await setup(page);
  await page.goto('/exports');
  await expect(page.locator('.invoice-results')).toContainText('Machine 0');
  const before = calls(requests, '/auth/me').length;
  await page.getByLabel('契約番号', { exact: true }).fill('SCN');
  await page.getByRole('button', { name: '検索', exact: true }).click();
  await page.getByRole('tab', { name: 'パッキングリスト', exact: true }).click();
  await expect(page).toHaveURL(/type=packing/);
  expect(calls(requests, '/auth/me')).toHaveLength(before);
  await page.getByRole('menuitem', { name: 'データ取込み', exact: true }).click();
  await expect.poll(() => calls(requests, '/auth/me').length).toBe(before + 1);
  expect(errors).toEqual([]);
});

test('monitor list shows recorded-deadline status, filters by it and keeps the filter in the URL', async ({ page }) => {
  const { requests, errors } = await setup(page);
  await page.goto('/monitor');
  const table = page.locator('.el-table').first();
  await expect(table.getByRole('row').nth(1)).toContainText('期限超過');
  await expect(table.getByRole('row').nth(1)).toContainText('2025-12-31（1年目）');
  await expect(table.getByRole('row').nth(1)).toContainText('324日超過');
  await expect(table.getByRole('row').nth(2)).toContainText('30日以内');
  await expect(table.getByRole('row').nth(2)).toContainText('あと20日');
  // Explanations live in the user guide, not on the screen.
  await expect(page.getByText('監視義務の判定ではありません', { exact: false })).toHaveCount(0);
  // The four search conditions agreed on 2026-11-19 are unchanged; the status filter belongs to the results.
  await expect(page.locator('.monitor-search .el-form-item__label')).toHaveText([
    '契約番号',
    '輸出許可番号',
    '商品名',
    '型番'
  ]);
  await page.getByRole('radio', { name: '期限超過', exact: true }).click({ force: true });
  await expect(page).toHaveURL(/\/monitor\?status=OVERDUE$/);
  expect(calls(requests, '/deadlines').at(-1)!.searchParams.get('status')).toBe('OVERDUE');
  await page.reload();
  await expect(page.getByRole('radio', { name: '期限超過', exact: true })).toBeChecked();
  expect(calls(requests, '/deadlines').at(-1)!.searchParams.get('status')).toBe('OVERDUE');
  await page
    .getByRole('columnheader', { name: /^有効期限/ })
    .locator('.cell')
    .click({ position: { x: 8, y: 8 } });
  await expect(page).toHaveURL(/status=OVERDUE&sort=validUntil&order=asc$/);
  expect(errors).toEqual([]);
});

test('home shows overdue and due-soon records with links into the monitor list', async ({ page }) => {
  const { errors } = await setup(page);
  await page.goto('/home');
  const block = page.locator('.upcoming-deadlines');
  await expect(block.getByRole('heading', { name: /近日期限/ })).toBeVisible();
  await expect(block.getByRole('link', { name: /期限超過 1 件/ })).toHaveAttribute('href', '/monitor?status=OVERDUE');
  await expect(block.getByRole('link', { name: /30日以内 1 件/ })).toHaveAttribute('href', '/monitor?status=SOON');
  await expect(block.locator('.upcoming-item').first()).toContainText('SDK117');
  await expect(block.locator('.upcoming-item').first()).toContainText('324日超過');
  await block.locator('.upcoming-item').first().click();
  await expect(page).toHaveURL(/\/monitor\/4$/);
  for (const width of [390, 320]) {
    await page.goto('/home');
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.upcoming-deadlines')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('monitor detail shows each year status and records with the same contract number', async ({ page }) => {
  const { requests, errors } = await setup(page);
  await page.goto('/monitor/4');
  const years = page.locator('.el-table').filter({ hasText: '年目' }).first();
  await expect(years.getByRole('row').nth(1)).toContainText('期限超過');
  await expect(years.getByRole('row').nth(2)).toContainText('30日以内');
  await expect(years.getByRole('row').nth(3)).toContainText('予定あり');
  await expect(years.getByRole('row').nth(4)).toContainText('完了');
  const related = page.locator('.related-records');
  await expect(related.getByRole('heading', { name: '同じ契約番号の資料' })).toBeVisible();
  // Collapsed until its title is clicked; types without records are left out.
  const toggle = related.getByRole('button', { name: '同じ契約番号の資料', exact: true });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(related.getByRole('link', { name: /Lathe body/ })).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(related).not.toContainText('関連付けは確認していません');
  const lookup = calls(requests, '/related-records').at(-1)!;
  expect([lookup.searchParams.get('contract'), lookup.searchParams.get('kind'), lookup.searchParams.get('id')]).toEqual(
    ['SDK117', 'deadline', '4']
  );
  await expect(related.getByRole('link', { name: '一覧で見る（7 件）' })).toHaveAttribute(
    'href',
    '/exports?type=invoice&contract=SDK117'
  );
  await expect(related.getByRole('link', { name: /Lathe body/ })).toHaveAttribute(
    'href',
    '/exports/results/registration/5'
  );
  await expect(related.getByText('該当なし')).toHaveCount(0);
  await expect(related.locator('.related-group')).toHaveCount(2);
  await expect(related.locator('.related-group').getByRole('heading', { name: '5年間監視' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('phones show cards by default; selection, detail and the remembered table switch work', async ({ page }) => {
  const { errors } = await setup(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/exports');
  const cards = page.locator('.export-cards .record-card');
  await expect(cards).toHaveCount(20);
  await expect(page.locator('.invoice-results')).toHaveCount(0);
  await expect(cards.first()).toContainText('SCN00');
  await cards.first().locator('.record-card-check').click();
  await expect(page.locator('.output-selection')).toContainText('1 件選択');
  await expect(cards.first()).toHaveClass(/selected/);
  await page.getByRole('radio', { name: '表', exact: true }).click({ force: true });
  await expect(page.locator('.invoice-results')).toBeVisible();
  await expect(page.locator('.output-selection')).toContainText('1 件選択');
  await page.reload();
  await expect(page.locator('.invoice-results')).toBeVisible();
  await page.getByRole('radio', { name: 'カード', exact: true }).click({ force: true });
  await cards.nth(1).locator('.card-title').click();
  await expect(page).toHaveURL(/\/exports\/results\/invoice-source\/2$/);
  await page.goto('/monitor');
  const monitor = page.locator('.monitor-cards .record-card');
  await expect(monitor.first()).toContainText('期限超過');
  await expect(monitor.first()).toContainText('324日超過');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  // Wider screens always use the table and do not offer the switch.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole('radio', { name: 'カード', exact: true })).toHaveCount(0);
  await expect(page.locator('.monitor-cards')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('monitoring edit offers due, planned and completion dates per year and blocks future completion in the picker', async ({
  page
}) => {
  const { requests, errors } = await setup(page);
  const fields: Record<string, string | null> = { contractNo: 'SDK117', productName: 'Lathe' };
  const schema = [
    { key: 'contractNo', label: '契約番号', required: true, maxLength: 200 },
    { key: 'productName', label: '商品名', required: true, maxLength: 4000 }
  ];
  for (let year = 1; year <= 5; year++) {
    schema.push({ key: `year${year}Text`, label: `${year}年目の記録`, required: false, maxLength: 4000 } as any);
    for (const [part, label] of [
      ['Due', '期限日'],
      ['Planned', '予定日'],
      ['Completed', '完了日']
    ])
      schema.push({
        key: `year${year}${part}`,
        label: `${year}年目 ${label}`,
        required: false,
        maxLength: 10,
        date: true
      } as any);
  }
  fields.year1Due = '2025-12-31';
  let saved: any = null;
  await page.route('**/api/business-records/deadline/4', route => {
    if (route.request().method() === 'PUT') {
      saved = route.request().postDataJSON();
      return route.fulfill({
        json: { kind: 'deadline', id: 4, version: 2, fields: { ...fields, ...saved.fields }, schema }
      });
    }
    return route.fulfill({ json: { kind: 'deadline', id: 4, version: 1, deleted: false, fields, schema } });
  });
  await page.goto('/monitor/4/edit');
  await expect(page.getByText('年度別記録', { exact: false }).first()).toBeVisible();
  await expect(page.getByText('完了日を入力すると、その年度の期限通知は止まります', { exact: false })).toHaveCount(0);
  await expect(page.getByLabel('1年目 期限日', { exact: true })).toHaveValue('2025-12-31');
  const completed = page.getByLabel('1年目 完了日', { exact: true });
  expect(await completed.getAttribute('max')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await completed.fill('2026-01-15');
  await page.getByRole('button', { name: '更新', exact: true }).click();
  await expect.poll(() => saved).not.toBeNull();
  expect(saved).toEqual({ version: 1, fields: { year1Completed: '2026-01-15' } });
  // Row layout on wide screens: record, due, planned and completion side by side.
  await page.goto('/monitor/4/edit');
  const boxes = [];
  for (const label of ['1年目の記録', '1年目 期限日', '1年目 予定日', '1年目 完了日'])
    boxes.push(
      await page
        .locator('.el-form-item')
        .filter({ has: page.getByLabel(label, { exact: true }) })
        .boundingBox()
    );
  expect(new Set(boxes.map(b => Math.round(b!.y))).size).toBe(1);
  expect(errors).toEqual([]);
});

test('clicking a notification marks it read and opens its record; notices without a target only mark read', async ({
  page
}) => {
  const { errors } = await setup(page);
  const reads: string[] = [];
  await page.route('**/api/notifications**', route => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === 'POST') {
      reads.push(path);
      return route.fulfill({ json: { ok: true } });
    }
    if (path.endsWith('/unread-count')) return route.fulfill({ json: { unreadCount: 2, readCount: 0 } });
    return route.fulfill({
      json: {
        hasMore: false,
        unreadCount: 2,
        readCount: 0,
        rows: [
          {
            id: 2,
            type: 'DEADLINE',
            message: '【期限超過】契約 SDK117',
            createdAt: '2026-11-20T00:00:00Z',
            readAt: null,
            link: '/monitor/4'
          },
          {
            id: 1,
            type: 'OPERATION_FAILED',
            message: '取込みに失敗しました',
            createdAt: '2026-11-19T00:00:00Z',
            readAt: null,
            link: null
          }
        ]
      }
    });
  });
  await page.goto('/exports');
  await page.getByRole('button', { name: /通知：未読/ }).click();
  const items = page.locator('.notification-item');
  await expect(items.first()).toContainText('開く');
  await expect(items.nth(1)).not.toContainText('開く');
  await items.nth(1).locator('.notification-content').click();
  await expect.poll(() => reads).toContain('/api/notifications/1/read');
  await expect(page).toHaveURL(/\/exports/);
  await items.first().locator('.notification-content').click();
  await expect(page).toHaveURL(/\/monitor\/4$/);
  expect(reads).toContain('/api/notifications/2/read');
  await expect(page.locator('.notification-popover')).toBeHidden();
  expect(errors).toEqual([]);
});

test('heading, select-all and pager counts stay equal when the status filter changes', async ({ page }) => {
  const { errors } = await setup(page);
  await page.route('**/api/deadlines?*', route => {
    const status = new URL(route.request().url()).searchParams.get('status');
    return route.fulfill({
      json: {
        total: status === 'SOON' ? 0 : 2,
        rows:
          status === 'SOON'
            ? []
            : [
                { permit_id: 4, contract_no: 'SDK117', years_json: '[]' },
                { permit_id: 3, contract_no: 'SDK112', years_json: '[]' }
              ]
      }
    });
  });
  await page.goto('/monitor');
  const counts = async () => [
    await page.locator('.monitor-result-heading span').first().innerText(),
    await page.locator('.output-selection button').first().innerText(),
    await page.locator('.el-pagination__total').innerText()
  ];
  await expect.poll(counts).toEqual(['検索結果（2 件）', '検索結果をすべて選択（2 件）', '総計 2 件']);
  for (const [label, n] of [
    ['30日以内', 0],
    ['すべて', 2],
    ['30日以内', 0]
  ] as const) {
    await page.getByRole('radio', { name: label, exact: true }).click({ force: true });
    await expect.poll(counts).toEqual([`検索結果（${n} 件）`, `検索結果をすべて選択（${n} 件）`, `総計 ${n} 件`]);
  }
  expect(errors).toEqual([]);
});
