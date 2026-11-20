import { test, expect } from '@playwright/test';

// Every page with a way back shows exactly one back button: arrow + label, at the bottom left of the page.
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

test('back buttons look the same and sit at the bottom left on every page', async ({ page }) => {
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
      await expect(page.locator('#page-header-actions .page-back-button'), path).toHaveCount(0);
      await expect(back.locator('svg'), path).toHaveCount(1);
      const bar = back.locator(
        'xpath=ancestor::*[contains(@class,"page-bottom-bar") or contains(@class,"registration-actions") or contains(@class,"manual-registration-actions")][1]'
      );
      await expect(bar, path).toHaveCount(1);
      const button = (await back.boundingBox())!,
        box = (await bar.boundingBox())!,
        title = (await page.locator('.page-heading-row').boundingBox())!;
      // Left end of the bottom bar, and the bar sits below the page content.
      expect(button.x - box.x, path + ' @' + width).toBeLessThan(24);
      expect(box.y, path + ' @' + width).toBeGreaterThan(title.y + title.height);
    }
  }
  expect(errors).toEqual([]);
});
