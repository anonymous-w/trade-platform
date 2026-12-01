import { test, expect, type Page } from '@playwright/test';

// Transport fixtures only.
async function setup(page: Page, extra: (path: string, method: string, body: string) => unknown) {
  const posts: { path: string; body: string }[] = [];
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/**', route => {
    const request = route.request(),
      path = new URL(request.url()).pathname,
      method = request.method();
    // The development server also serves the app's own src/api/*.ts modules.
    if (!path.startsWith('/api/')) return route.continue();
    if (method === 'POST') posts.push({ path, body: request.postData() || '' });
    if (path === '/api/auth/csrf') return route.fulfill({ json: { token: 't' } });
    if (path === '/api/auth/me') return route.fulfill({ json: { username: 'admin', roles: ['ROLE_ADMIN'] } });
    if (path.startsWith('/api/notifications'))
      return route.fulfill({ json: { rows: [], unreadCount: 0, hasMore: false } });
    const answer = extra(path, method, request.postData() || '');
    if (answer !== undefined) return route.fulfill({ json: answer });
    if (path.endsWith('/batches') || path.startsWith('/api/records/')) return route.fulfill({ json: [] });
    return route.fulfill({ json: { rows: [], total: 0 } });
  });
  return { posts, errors };
}

const entry = {
  sourceRow: 5,
  endRow: 7,
  contractNo: 'C-DL',
  productName: 'Grinder',
  modelNo: 'MD',
  exportPermitNo: 'P-NEW',
  years: [],
  warnings: [],
  errors: []
};

test('a deadline row of a saved contract with other permit numbers needs a decision; updating it names the record', async ({
  page
}) => {
  const state = await setup(page, (path, method) => {
    if (path === '/api/imports/deadlines/preview')
      return {
        fileName: 'deadlines.xlsx',
        fileHash: 'h',
        previewToken: 'preview-proof',
        validationToken: 'v',
        alreadyImported: false,
        rowCount: 1,
        recordCount: 1,
        contractCount: 1,
        reviewRows: 0,
        errorCount: 0,
        canImport: true,
        similarCount: 1,
        duplicates: [],
        rows: [
          {
            data: entry,
            existingId: null,
            version: 0,
            invalid: false,
            conflict: false,
            status: 'SIMILAR',
            action: null,
            similar: [
              {
                permitId: 41,
                version: 3,
                contractNo: 'C-DL',
                productName: 'Grinder',
                modelNo: 'MD',
                exportPermitNo: 'P-OLD',
                servicePermitNo: null,
                edited: true,
                manual: false
              }
            ]
          }
        ]
      };
    if (path === '/api/imports/deadlines' && method === 'POST')
      return { importId: 9, added: 0, updated: 1, skipped: 0, failed: 0, duplicate: false };
    return undefined;
  });
  await page.goto('/import?type=monitor');
  await page.getByLabel('期限管理表Excel', { exact: true }).setInputFiles({
    name: 'deadlines.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('fixture')
  });
  await page.getByRole('button', { name: 'プレビュー', exact: true }).click();
  await expect(
    page.locator('.el-alert').filter({ hasText: '同じ契約番号（表記の違いを含む）の既存記録があり' })
  ).toBeVisible();
  await expect(page.getByText('管理番号 41：Grinder MD（P-OLD）・画面で修正あり')).toBeVisible();
  await page.locator('.review-actions .el-checkbox').click();
  const save = page.getByRole('button', { name: '確認して保存', exact: true });
  await expect(save).toBeDisabled();
  await expect(page.locator('.undecided')).toContainText('未選択の行が 1 件');

  await page.locator('.el-select').filter({ hasText: '選択してください' }).click();
  await page.getByRole('option', { name: '管理番号 41 を更新' }).click();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.locator('.el-alert').filter({ hasText: '取込み結果' })).toContainText('更新 1');
  const sent = state.posts.find(p => p.path === '/api/imports/deadlines');
  expect(sent?.body).toContain('{"5":"UPDATE:41"}');
  expect(state.errors).toEqual([]);
});

test('an administrator cancels a packing import from the history after confirming', async ({ page }) => {
  let cancelled = false;
  const state = await setup(page, (path, method) => {
    if (path === '/api/imports/packing/batches')
      return [
        {
          batch_id: 8,
          file_name: 'wrong.xlsx',
          row_count: 2718,
          contract_count: 151,
          cancelled_at: cancelled ? '2026-11-30T10:00:00Z' : null
        }
      ];
    if (path === '/api/imports/packing/batches/8/cancel' && method === 'POST') {
      cancelled = true;
      return { batchId: 8, deletedRows: 2718, restoredRows: 0 };
    }
    return undefined;
  });
  await page.goto('/import?type=packing');
  const cancel = page.getByRole('button', { name: 'この取込みを取り消す' });
  await cancel.click();
  const dialog = page.getByRole('dialog', { name: '取込みの取消' });
  await expect(dialog).toContainText('明細 2718 行を削除');
  await dialog.getByRole('button', { name: '取り消す' }).click();
  await expect(page.locator('.el-message').filter({ hasText: '取込みを取り消しました（削除 2718 行）' })).toBeVisible();
  await expect(cancel).toBeHidden();
  const sent = state.posts.find(p => p.path === '/api/imports/packing/batches/8/cancel');
  expect(sent?.body).toContain('"confirmation":"取消"');
  expect(state.errors).toEqual([]);
});

test('a saved deadline record changed in Excel lists the changes, is updated by default and can be skipped in bulk', async ({
  page
}) => {
  const row = (n: number, status: string, changes: unknown[]) => ({
    data: { ...entry, sourceRow: n, endRow: n + 2 },
    existingId: 40 + n,
    version: 2,
    invalid: false,
    conflict: false,
    status,
    action: status === 'CHANGED' ? 'UPDATE' : 'SKIP',
    similar: [],
    existingDeleted: false,
    existingManual: false,
    changes
  });
  const state = await setup(page, (path, method) => {
    if (path === '/api/imports/deadlines/preview')
      return {
        fileName: 'deadlines.xlsx',
        fileHash: 'h',
        previewToken: 'preview-proof',
        validationToken: 'v',
        alreadyImported: true,
        rowCount: 3,
        recordCount: 3,
        contractCount: 1,
        reviewRows: 0,
        errorCount: 0,
        canImport: true,
        similarCount: 0,
        changedCount: 1,
        duplicates: [],
        rows: [
          row(5, 'CHANGED', [{ field: '1年目 完了日', before: '', after: '2026-11-02' }]),
          row(8, 'EXISTING', []),
          { ...row(11, 'EXISTING', []), existingDeleted: true }
        ]
      };
    if (path === '/api/imports/deadlines' && method === 'POST')
      return { importId: 9, added: 0, updated: 0, skipped: 3, failed: 0, duplicate: false };
    return undefined;
  });
  await page.goto('/import?type=monitor');
  await page.getByLabel('期限管理表Excel', { exact: true }).setInputFiles({
    name: 'deadlines.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('fixture')
  });
  await page.getByRole('button', { name: 'プレビュー', exact: true }).click();
  await expect(page.locator('.el-alert').filter({ hasText: '内容が変わっています' })).toContainText('1 件');
  await expect(page.getByText('1年目 完了日：（空欄） → 2026-11-02')).toBeVisible();
  await expect(page.getByText('登録済み（管理番号 48）・変更なし')).toBeVisible();
  await expect(page.getByText('削除済みの記録（管理番号 51）')).toBeVisible();

  await page.getByRole('button', { name: '変更ありを全てスキップ' }).click();
  await page.locator('.review-actions .el-checkbox').click();
  await page.getByRole('button', { name: '確認して保存', exact: true }).click();
  const sent = state.posts.find(p => p.path === '/api/imports/deadlines');
  expect(sent?.body).toContain('{"5":"SKIP","8":"SKIP","11":"SKIP"}');
  expect(state.errors).toEqual([]);
});

test('a future completion date in the monitoring list is not shown as done', async ({ page }) => {
  const state = await setup(page, path => {
    if (path === '/api/deadlines')
      return {
        rows: [
          {
            permit_id: 9,
            contract_no: 'C-FUT',
            product_name: 'Machine',
            deadline_status: 'OVERDUE',
            years_json: '[{"year":1,"due":"2025-01-31","completed":"2099-01-01"}]'
          }
        ],
        total: 1,
        today: '2026-11-30'
      };
    return undefined;
  });
  await page.goto('/monitor');
  await expect(page.getByText('完了 2099-01-01（未来の日付・未完了）').first()).toBeVisible();
  expect(state.errors).toEqual([]);
});

test('a saved row flagged for review is marked as checked from the import history', async ({ page }) => {
  let marked = '';
  const state = await setup(page, (path, method, body) => {
    if (path === '/api/imports/invoices/batches')
      return [{ batch_id: 3, file_name: 'inv.xlsx', row_count: 1, contract_count: 1 }];
    if (path === '/api/imports/invoices/batches/3/rows')
      return {
        rows: [
          {
            sourceRow: 4,
            sourceId: 77,
            contractNo: 'C-RV',
            goods: 'Lathe',
            warnings: ['Excel 4行：明細金額 999 が 数量×単価（100）と一致しません'],
            rawCells: {}
          }
        ],
        total: 1
      };
    if (path === '/api/business-records/invoice-source/77/review' && method === 'POST') {
      marked = body;
      return { confirmed: true, reviewConfirmedAt: '2026-12-01T01:00:00Z', reviewConfirmedBy: 'admin' };
    }
    return undefined;
  });
  await page.goto('/import?type=invoice');
  await page.getByRole('button', { name: '要確認', exact: true }).click();
  await expect(page.getByText('未確認', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '確認済みにする', exact: true }).click();
  await expect.poll(() => marked).toContain('"confirmed":true');
  await expect(page.getByText('確認済み（admin・2026/12/01 10:00）')).toBeVisible();
  expect(state.errors).toEqual([]);
});
