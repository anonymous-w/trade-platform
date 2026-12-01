import { test, expect, type Page } from '@playwright/test';

// Transport fixtures only: a workbook preview with one unchanged, one new and one changed contract.
const changedRow = {
  sourceRow: 7,
  contractNo: 'C-CHG',
  equipmentName: 'Machine',
  modelNo: 'NEW-MODEL',
  warnings: [],
  errors: []
};
const preview = {
  fileName: 'v2.xlsx',
  fileHash: 'file-hash',
  validationToken: 'proof',
  stateToken: 'state-proof',
  sheetName: 'Packing Source',
  rowCount: 4,
  contractCount: 3,
  reviewRows: 0,
  errorCount: 0,
  canImport: true,
  duplicates: [],
  rows: [changedRow],
  contracts: [
    {
      contractNo: 'C-SAME',
      status: 'SAME',
      fileRows: 2,
      savedRows: 2,
      savedBatches: [3],
      editedRows: 0,
      deletedRows: 0,
      manualRows: 0,
      unchangedRows: 2,
      addedCount: 0,
      removedCount: 0,
      canReplace: false,
      canAdd: false,
      defaultAction: 'SKIP'
    },
    {
      contractNo: 'C-NEW',
      status: 'NEW',
      fileRows: 1,
      savedRows: 0,
      savedBatches: [],
      editedRows: 0,
      deletedRows: 0,
      manualRows: 0,
      unchangedRows: 0,
      addedCount: 1,
      removedCount: 0,
      canReplace: false,
      canAdd: true,
      defaultAction: 'ADD'
    },
    {
      contractNo: 'C-CHG',
      status: 'CHANGED',
      fileRows: 1,
      savedRows: 1,
      savedBatches: [3],
      editedRows: 0,
      deletedRows: 0,
      manualRows: 0,
      unchangedRows: 0,
      addedCount: 1,
      removedCount: 1,
      canReplace: true,
      canAdd: true,
      defaultAction: null,
      addedRows: [changedRow],
      removedRows: [{ ...changedRow, sourceRow: 9, modelNo: 'OLD-MODEL', sourceId: 41, batchId: 3 }]
    }
  ]
};

async function setup(page: Page, answer: unknown = preview) {
  const saves: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/**', route => {
    const request = route.request(),
      path = new URL(request.url()).pathname;
    // The development server also serves the app's own src/api/*.ts modules.
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/auth/csrf') return route.fulfill({ json: { token: 't' } });
    if (path === '/api/auth/me') return route.fulfill({ json: { username: 'admin', roles: ['ROLE_ADMIN'] } });
    if (path.startsWith('/api/notifications'))
      return route.fulfill({ json: { rows: [], unreadCount: 0, hasMore: false } });
    if (path === '/api/imports/packing/preview') return route.fulfill({ json: answer });
    if (path === '/api/imports/packing' && request.method() === 'POST') {
      saves.push(request.postData() || '');
      return route.fulfill({
        json: { batchId: 5, rowCount: 1, contractCount: 2, reviewRows: 0, added: 1, replaced: 1, skipped: 1 }
      });
    }
    if (path.endsWith('/batches') || path.startsWith('/api/records/')) return route.fulfill({ json: [] });
    return route.fulfill({ json: { rows: [], total: 0 } });
  });
  return { saves, errors };
}

test('a changed contract must be decided before saving; the choices are sent with the preview proof', async ({
  page
}) => {
  const state = await setup(page);
  await page.goto('/import?type=packing');
  await page.getByLabel('パッキングリストExcel', { exact: true }).setInputFiles({
    name: 'v2.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('fixture')
  });
  await page.getByRole('button', { name: 'プレビュー', exact: true }).click();
  const decisions = page.getByRole('region', { name: '契約ごとの取込方法' });
  await expect(decisions).toContainText('新規 1 件');
  await expect(decisions).toContainText('登録済みと同じ 1 件');
  await expect(decisions).toContainText('取込方法が未選択の契約が 1 件あります');

  // What would change is visible before choosing.
  await decisions.locator('.el-table__expand-icon').first().click();
  await expect(decisions).toContainText('NEW-MODEL');
  await expect(decisions).toContainText('OLD-MODEL');

  await page.locator('.review-actions .el-checkbox').click();
  const save = page.getByRole('button', { name: '原資料として保存', exact: true });
  await expect(save).toBeDisabled();

  await decisions.getByRole('button', { name: '置換', exact: true }).click();
  await expect(decisions).toContainText('全ての契約の取込方法が選択されています');
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.locator('.el-alert').filter({ hasText: '取込みが完了しました' })).toContainText(
    '契約の追加 1・置換 1・スキップ 1 件'
  );
  expect(state.saves).toHaveLength(1);
  expect(state.saves[0]).toContain('state-proof');
  expect(state.saves[0]).toContain('{"C-SAME":"SKIP","C-NEW":"ADD","C-CHG":"REPLACE"}');
  expect(state.errors).toEqual([]);
});

// A cumulative workbook that only adds rows to a contract, and a new contract entered by hand before.
const grownRow = {
  sourceRow: 12,
  contractNo: 'C-GROW',
  equipmentName: 'Machine',
  modelNo: 'M',
  partName: 'Extra',
  warnings: [],
  errors: []
};
const later = {
  ...preview,
  rows: [grownRow],
  contracts: [
    {
      contractNo: 'C-GROW',
      status: 'CHANGED',
      fileRows: 3,
      savedRows: 2,
      savedBatches: [3],
      editedRows: 1,
      deletedRows: 0,
      manualRows: 0,
      unchangedRows: 2,
      addedCount: 1,
      removedCount: 0,
      canReplace: true,
      canAdd: true,
      defaultAction: 'ADD',
      addedRows: [grownRow],
      removedRows: [],
      manualRecords: []
    },
    {
      contractNo: 'C-MAN',
      status: 'MANUAL',
      fileRows: 1,
      savedRows: 0,
      savedBatches: [],
      editedRows: 0,
      deletedRows: 0,
      manualRows: 1,
      unchangedRows: 0,
      addedCount: 1,
      removedCount: 0,
      canReplace: true,
      canAdd: true,
      defaultAction: null,
      addedRows: [{ ...grownRow, sourceRow: 13, contractNo: 'C-MAN', partName: 'Body' }],
      removedRows: [],
      manualRecords: [
        {
          manualId: 77,
          contractNo: 'C-MAN',
          equipmentName: 'Machine',
          modelNo: 'M',
          partName: 'Spare part',
          quantity: '1'
        }
      ]
    }
  ]
};

test('rows only added to a contract are preselected; a contract entered by hand shows those records and needs a choice', async ({
  page
}) => {
  const state = await setup(page, later);
  await page.goto('/import?type=packing');
  await page.getByLabel('パッキングリストExcel', { exact: true }).setInputFiles({
    name: 'v3.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('fixture')
  });
  await page.getByRole('button', { name: 'プレビュー', exact: true }).click();
  const decisions = page.getByRole('region', { name: '契約ごとの取込方法' });
  await expect(decisions).toContainText('取込方法が未選択の契約が 1 件あります');
  await expect(decisions).toContainText('追加（新しい行だけ）');
  await expect(decisions).toContainText('新規・手入力の記録あり');
  await expect(decisions).toContainText('手入力 1 件');

  await decisions.locator('.el-table__expand-icon').nth(1).click();
  await expect(decisions).toContainText('Spare part');
  await expect(decisions).toContainText('手入力の記録は削除済みになり');

  await decisions.locator('.el-select').filter({ hasText: '選択してください' }).click();
  await page.getByRole('option', { name: '置換' }).click();
  await page.locator('.review-actions .el-checkbox').click();
  await page.getByRole('button', { name: '原資料として保存', exact: true }).click();
  expect(state.saves[0]).toContain('{"C-GROW":"ADD","C-MAN":"REPLACE"}');
  expect(state.errors).toEqual([]);
});

test('contract numbers written differently from imported rows or within the file are named and need a choice', async ({
  page
}) => {
  const near = {
    ...preview,
    contracts: [
      {
        ...preview.contracts[1],
        contractNo: 'snk-005',
        defaultAction: null,
        nearContracts: [
          { contractNo: 'SNK005', records: 3, kind: 'IMPORTED' },
          { contractNo: 'SNK 005', records: 1, kind: 'FILE' }
        ]
      }
    ]
  };
  const state = await setup(page, near);
  await page.goto('/import?type=packing');
  await page.getByLabel('パッキングリストExcel', { exact: true }).setInputFiles({
    name: 'near.xlsx',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('fixture')
  });
  await page.getByRole('button', { name: 'プレビュー', exact: true }).click();
  const decisions = page.getByRole('region', { name: '契約ごとの取込方法' });
  await expect(decisions).toContainText('新規・表記の近い契約番号あり');
  await decisions.locator('.el-table__expand-icon').first().click();
  await expect(decisions).toContainText('表記が近い取込済みの明細があります：「SNK005」3 行');
  await expect(decisions).toContainText('二重に計上されます');
  await expect(decisions).toContainText('この資料の中に表記の近い契約番号があります：「SNK 005」1 行');
  expect(state.errors).toEqual([]);
});
