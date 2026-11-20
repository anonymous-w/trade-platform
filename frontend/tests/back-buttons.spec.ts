import { test, expect } from '@playwright/test';

// Every page with a way back shows exactly one back button: arrow + label, at the right end of the title row.
const pages = [
  '/registration?type=invoice',
  '/registration?type=packing',
  '/registration?type=monitor',
  '/import?type=invoice',
  '/import?type=packing',
  '/import?type=monitor',
  '/exports/results/invoice-source/11',
  '/exports/results/invoice-source/11/edit',
  '/monitor/11',
  '/monitor/11/edit',
  '/registrations/11',
  '/admin/deleted',
  '/admin/users'
];

test('back buttons look the same and sit in the same place on every page', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/auth/me')
      return route.fulfill({ json: { username: 'admin', roles: ['ROLE_ADMIN'], permissions: ['DATA_IMPORT'] } });
    if (path === '/api/auth/csrf') return route.fulfill({ json: { token: 't' } });
    if (path.startsWith('/api/notifications'))
      return route.fulfill({ json: { rows: [], unreadCount: 0, readCount: 0, hasMore: false } });
    if (path === '/api/deadlines/11')
      return route.fulfill({
        json: {
          today: '2026-11-20',
          canEdit: true,
          record: { permit_id: 11, version: 1, contract_no: 'T', source_data: {} },
          years: [],
          attachments: []
        }
      });
    if (path.startsWith('/api/business-exports/details/'))
      return route.fulfill({
        json: {
          kind: 'invoice-source',
          view: 'invoice',
          canEdit: true,
          record: { record_id: 11, record_version: 1, contract_no: 'T' },
          sections: []
        }
      });
    if (path.startsWith('/api/business-records/'))
      return route.fulfill({
        json: {
          kind: 'x',
          id: 11,
          version: 1,
          deleted: false,
          fields: { contractNo: 'T' },
          schema: [{ key: 'contractNo', label: '契約番号', required: true, maxLength: 200 }]
        }
      });
    if (path === '/api/export-registrations/11')
      return route.fulfill({ json: { id: 11, version: 1, contractNo: 'T', canEdit: true } });
    if (path === '/api/related-records') return route.fulfill({ json: { groups: [], shown: 5 } });
    if (path.startsWith('/api/admin/users')) return route.fulfill({ json: { rows: [], total: 0 } });
    return route.fulfill({ json: { rows: [], total: 0 } });
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of pages) {
      await page.goto(path);
      const back = page.getByRole('button', { name: /戻る/ });
      await expect(back, path).toHaveCount(1);
      await expect(page.locator('#page-header-actions .page-back-button'), path).toHaveCount(1);
      await expect(back.locator('svg'), path).toHaveCount(1);
      const button = (await back.boundingBox())!,
        row = (await page.locator('.page-heading-row').boundingBox())!;
      expect(Math.abs(button.x + button.width - (row.x + row.width)), path + ' @' + width).toBeLessThan(2);
    }
  }
  expect(errors).toEqual([]);
});
