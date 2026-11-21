import { test, expect, type Page } from '@playwright/test';

// User decisions 2026-11-21: secondary detail sections start collapsed, source notices say only what is missing
// (no "Excel n行" / cell positions), contract numbers in the amount summary copy on click, and the monitor
// print puts 条件内容 below the table instead of in a column.
async function setup(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/auth/me')
      return route.fulfill({ json: { username: 'admin', roles: ['ROLE_ADMIN'], permissions: ['DATA_IMPORT'] } });
    if (path.startsWith('/api/notifications'))
      return route.fulfill({ json: { rows: [], unreadCount: 0, readCount: 0, hasMore: false } });
    if (path === '/api/business-exports/details/source/23')
      return route.fulfill({
        json: {
          kind: 'source',
          view: 'packing',
          record: { record_id: 23, record_version: 1, contract_no: 'SDK117', equipment_name: 'Machine' },
          sections: [
            {
              key: 'source',
              title: '原資料',
              rows: [
                {
                  batch_id: '8',
                  source_row: '2192',
                  data: JSON.stringify({
                    warnings: [
                      'Excel 2192行：分解部名称が未記入です',
                      'Excel 2192行：H2192 数量が未記入です',
                      'Excel 2192行：I2192 幅（mm）が未記入です',
                      'Excel 2192行：コンテナは原文保存です。箱型・数量・航空便等を確認してください'
                    ],
                    rawCells: {}
                  })
                }
              ]
            },
            {
              key: 'batch',
              title: '取込み情報',
              rows: [{ batch_id: '8', file_name: 'source.xlsx', sheet_name: '元データ' }]
            }
          ]
        }
      });
    if (path === '/api/deadlines/11')
      return route.fulfill({
        json: {
          record: {
            permit_id: 11,
            version: 1,
            contract_no: 'SDK117',
            conditions_text: '条件',
            source_data: {
              sourceRow: 8,
              endRow: 11,
              warnings: [
                'Excel 9行・1年目：補足行に日付・記載あり。計画／完了とは判定していません',
                'Excel 9行：許可欄の補足行あり（相談番号等）。新しい許可として自動登録しません'
              ]
            }
          },
          years: [{ year_no: 1, source_due_date: '2025-12-31', source_text: 'Excel 8行：２０２５年１２月末日' }],
          attachments: [{ import_id: 3, file_name: 'monitor.xlsx', created_at: '2026-11-16T07:35:18Z' }],
          canEdit: true,
          today: '2026-11-21'
        }
      });
    if (path === '/api/related-records')
      return route.fulfill({
        json: {
          shown: 5,
          groups: [
            {
              key: 'invoice',
              label: 'インボイス',
              total: 1,
              rows: [{ kind: 'invoice-source', id: 2, title: 'Lathe' }]
            },
            { key: 'packing', label: 'パッキングリスト', total: 0, rows: [] },
            { key: 'monitor', label: '5年間監視', total: 0, rows: [] }
          ]
        }
      });
    if (path === '/api/business-exports')
      return route.fulfill({
        json: {
          rows: [
            {
              kind: 'invoice-source',
              record_id: 1,
              contract_no: 'SDK804',
              line_amount: '9500000',
              currency_code: 'JPY'
            }
          ],
          total: 1,
          summaries: [
            { contractNo: 'SDK804', currencyCode: 'JPY', amount: '9500000', rowCount: 1, missingAmountCount: 0 },
            { contractNo: null, currencyCode: 'JPY', amount: '100', rowCount: 1, missingAmountCount: 0 }
          ]
        }
      });
    if (path === '/api/deadlines')
      return route.fulfill({
        json: {
          rows: [
            {
              permit_id: 11,
              contract_no: 'SDK117',
              product_name: 'Lathe',
              conditions_text: '本輸出許可証により輸出された貨物については、設置完了後に報告すること。'
            },
            { permit_id: 12, contract_no: 'SDK118', product_name: 'Mill', conditions_text: '' }
          ],
          total: 2
        }
      });
    return route.fulfill({ json: { rows: [], total: 0 } });
  });
  return errors;
}

test('source notices are collapsed and only say what is missing', async ({ page }) => {
  const errors = await setup(page);
  await page.goto('/exports/results/source/23');
  const notices = page.locator('.detail-notices');
  const toggle = notices.getByRole('button', { name: '原資料の確認事項', exact: true });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(notices.locator('li').first()).toBeHidden();
  await expect(notices).toContainText('4 件');
  await toggle.click();
  await expect(notices.locator('li')).toHaveText([
    '分解部名称が未記入です',
    '数量が未記入です',
    '幅（mm）が未記入です',
    'コンテナは原文保存です。箱型・数量・航空便等を確認してください'
  ]);
  await expect(notices).not.toContainText('Excel');
  // Provenance (which keeps the Excel file, sheet and row) is collapsed too.
  const provenance = page.locator('.detail-provenance');
  const open = provenance.getByRole('button', { name: '資料・登録情報', exact: true });
  await expect(open).toHaveAttribute('aria-expanded', 'false');
  await open.click();
  await expect(provenance).toContainText('source.xlsx');
  // Related records: only types that have records.
  const related = page.locator('.related-records');
  await expect(related).toContainText('インボイス 1');
  await related.getByRole('button', { name: '同じ契約番号の資料', exact: true }).click();
  await expect(related.locator('.related-group')).toHaveCount(1);
  await expect(related).not.toContainText('該当なし');
  expect(errors).toEqual([]);
});

test('monitor detail provenance is collapsed and shows no spreadsheet rows', async ({ page }) => {
  const errors = await setup(page);
  await page.goto('/monitor/11');
  await expect(page.locator('.el-table').first()).toContainText('２０２５年１２月末日');
  await expect(page.locator('.el-table').first()).not.toContainText('Excel');
  const toggle = page.getByRole('button', { name: '資料・登録情報', exact: true });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  const panel = page.locator('.collapsible-panel').filter({ has: toggle });
  await expect(panel.locator('.el-alert')).toHaveText([
    '1年目：補足行に日付・記載あり。計画／完了とは判定していません',
    '許可欄の補足行あり（相談番号等）。新しい許可として自動登録しません'
  ]);
  await expect(panel).not.toContainText('Excel');
  await expect(panel.getByRole('button', { name: 'monitor.xlsx をダウンロード' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('clicking a contract number in the amount summary copies it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = await setup(page);
  await page.goto('/exports?type=invoice');
  const summary = page.getByRole('region', { name: '検索結果の金額合計', exact: true });
  await summary.getByRole('button', { name: '契約番号 SDK804 をコピー' }).click();
  await expect(page.locator('.el-message')).toContainText('SDK804 をコピーしました');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('SDK804');
  await expect(summary.getByRole('button')).toHaveCount(1);
  await expect(summary).toContainText('契約番号未設定');
  expect(errors).toEqual([]);
});

test('monitor print lists 条件内容 below the table instead of as a column', async ({ page }) => {
  const errors = await setup(page);
  await page.addInitScript(() => {
    window.open = () => {
      const iframe = document.createElement('iframe');
      iframe.style.display = 'none';
      document.body.append(iframe);
      const target = iframe.contentWindow!;
      (window as any).outputWindow = target;
      target.print = () => {
        (window as any).printed = true;
      };
      target.focus = () => {};
      return target;
    };
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/monitor');
  await page.getByText('検索結果をすべて選択').click();
  await page.getByRole('button', { name: '一覧印刷', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).printed)).toBe(true);
  const printed = await page.evaluate(() => {
    const doc = (window as any).outputWindow.document as Document;
    return {
      headers: [...doc.querySelectorAll('th')].map(th => th.textContent),
      rows: doc.querySelectorAll('tbody tr').length,
      noteTitle: doc.querySelector('.print-notes h2')?.textContent,
      cellSize: getComputedStyle(doc.querySelector('td')!).fontSize,
      noteSize: getComputedStyle(doc.querySelector('.print-note div')!).fontSize,
      notes: [...doc.querySelectorAll('.print-note')].map(n => [
        n.querySelector('b')?.textContent,
        n.querySelector('div')?.textContent
      ])
    };
  });
  expect(printed.headers).not.toContain('条件内容');
  expect(printed.headers).toContain('責任者');
  expect(printed.rows).toBe(2);
  expect(printed.noteTitle).toBe('条件内容');
  expect(printed.noteSize).toBe(printed.cellSize);
  expect(printed.notes).toEqual([
    ['No.1　SDK117', '本輸出許可証により輸出された貨物については、設置完了後に報告すること。']
  ]);
  expect(errors).toEqual([]);
});
