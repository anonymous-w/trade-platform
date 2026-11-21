import { test, expect } from '@playwright/test';

// A notification can open a record of another module; 一覧に戻る must go to that record's own list.
const cases = [
  { from: '/exports?type=invoice', link: '/monitor/11', list: /\/monitor$/, title: '5年間監視記載' },
  { from: '/monitor', link: '/exports/results/invoice-source/11', list: /\/exports$/, title: '輸出管理一覧' },
  { from: '/import?type=invoice', link: '/monitor/11', list: /\/monitor$/, title: '5年間監視記載' }
];
for (const c of cases)
  test(`notification from ${c.from} to ${c.link} returns to its own list`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (!path.startsWith('/api/')) return route.continue();
      if (path === '/api/auth/me')
        return route.fulfill({ json: { username: 'admin', roles: ['ROLE_ADMIN'], permissions: ['DATA_IMPORT'] } });
      if (path === '/api/auth/csrf') return route.fulfill({ json: { token: 't' } });
      if (path.startsWith('/api/notifications'))
        return route.fulfill({
          json: {
            rows: [
              {
                id: 1,
                type: 'DEADLINE',
                message: '期限通知',
                link: c.link,
                createdAt: '2026-11-21T08:00:00Z',
                readAt: null
              }
            ],
            unreadCount: 1,
            readCount: 0,
            hasMore: false
          }
        });
      if (path === '/api/deadlines/11')
        return route.fulfill({
          json: {
            record: { permit_id: 11, version: 1, contract_no: 'TEST', source_data: {} },
            years: [],
            attachments: [],
            canEdit: true
          }
        });
      if (path.startsWith('/api/business-exports/details/'))
        return route.fulfill({
          json: {
            kind: 'invoice-source',
            view: 'invoice',
            canEdit: true,
            record: { record_id: 11, record_version: 1, contract_no: 'TEST' },
            sections: []
          }
        });
      return route.fulfill({ json: { rows: [], total: 0 } });
    });
    await page.goto(c.from);
    await page.getByRole('button', { name: /^通知：/ }).click();
    await page.getByRole('button', { name: /期限通知/ }).click();
    await expect(page).toHaveURL(new RegExp(c.link + '$'));
    await expect(page.locator('.page-heading-row')).toBeVisible();
    await expect(page.getByRole('navigation', { name: '現在の位置' })).toContainText(c.title);
    await page.getByRole('button', { name: '一覧に戻る', exact: true }).click();
    await expect(page).toHaveURL(c.list);
    expect(errors).toEqual([]);
  });
