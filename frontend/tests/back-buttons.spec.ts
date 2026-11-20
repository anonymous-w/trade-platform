import { test, expect } from '@playwright/test';

// The three manual registration screens and the edit screens opened from a detail share one back button:
// same look, bottom left of the action bar. Other screens keep their own back buttons (user decisions 2026-11-21).
const types = ['invoice', 'packing', 'monitor'];

test('registration screens have the same back button at the bottom left', async ({ page }) => {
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
    return route.fulfill({ json: { rows: [], total: 0 } });
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const seen: string[] = [];
    for (const type of types) {
      await page.goto('/registration?type=' + type);
      const back = page.getByRole('button', { name: '戻る', exact: true });
      await expect(back, type).toHaveCount(1);
      await expect(page.locator('#page-header-actions').getByRole('button', { name: /戻る/ }), type).toHaveCount(0);
      const bar = back.locator(
        'xpath=ancestor::*[contains(@class,"registration-actions") or contains(@class,"manual-registration-actions")][1]'
      );
      const button = (await back.boundingBox())!,
        box = (await bar.boundingBox())!;
      expect(button.x - box.x, type + ' @' + width).toBeLessThan(24);
      seen.push(
        [
          Math.round(button.x),
          Math.round(button.y),
          Math.round(button.width),
          Math.round(button.height),
          await back.locator('svg').count(),
          await back.evaluate(el => getComputedStyle(el).borderTopWidth)
        ].join(',')
      );
    }
    expect(new Set(seen).size, 'identical on all three @' + width + ': ' + seen.join(' | ')).toBe(1);
    // Edit screens: same button and the same left edge (their bar sits higher when the form is short).
    const look = seen[0].split(',');
    for (const path of [
      '/exports/results/invoice-source/11/edit',
      '/exports/results/source/11/edit',
      '/monitor/11/edit'
    ]) {
      await page.goto(path);
      const back = page.getByRole('button', { name: '戻る', exact: true });
      await expect(back, path).toHaveCount(1);
      await expect(back.locator('svg'), path).toHaveCount(1);
      const bar = back.locator('xpath=ancestor::*[contains(@class,"source-edit-actions")][1]');
      const button = (await back.boundingBox())!,
        box = (await bar.boundingBox())!;
      expect(button.x - box.x, path).toBeLessThan(24);
      expect(
        [
          Math.round(button.x),
          Math.round(button.width),
          Math.round(button.height),
          await back.evaluate(el => getComputedStyle(el).borderTopWidth)
        ].join(','),
        path + ' @' + width
      ).toBe([look[0], look[2], look[3], look[5]].join(','));
    }
  }
  expect(errors).toEqual([]);
});
