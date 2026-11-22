import { test, expect, type Page } from '@playwright/test';

// After a deployment the previous build's page files are gone; an open tab must reload the target page
// instead of hanging, but never keep reloading when the files really are unavailable.
async function setup(page: Page) {
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/auth/me')
      return route.fulfill({ json: { username: 'admin', roles: ['ROLE_ADMIN'], permissions: ['DATA_IMPORT'] } });
    if (path.startsWith('/api/notifications'))
      return route.fulfill({ json: { rows: [], unreadCount: 0, readCount: 0, hasMore: false } });
    return route.fulfill({ json: { rows: [], total: 0, overdue: 0, soon: 0 } });
  });
  let documents = 0;
  page.on('request', r => {
    if (r.resourceType() === 'document') documents++;
  });
  return () => documents;
}
const openMonitor = (page: Page) =>
  page
    .getByRole('menuitem', { name: /5年間監視/ })
    .first()
    .click();

test('a missing page file of an earlier build reloads the target page once', async ({ page }) => {
  const documents = await setup(page);
  await page.goto('/home');
  await expect(page.getByRole('menuitem', { name: /5年間監視/ }).first()).toBeVisible();
  // Gone until the page is loaded again (the old build's files; menu hover preloads ask for it too).
  let failed = 0;
  await page.route('**/src/views/MonitorView.vue*', route => {
    if (documents() > 1) return route.continue();
    failed++;
    return route.fulfill({ status: 404, body: '' });
  });
  await openMonitor(page);
  await expect(page).toHaveURL(/\/monitor$/);
  await expect(page.getByRole('button', { name: '検索', exact: true })).toBeVisible();
  expect(failed).toBeGreaterThan(0);
  expect(documents()).toBe(2);
});

test('a page file that stays missing reloads only once', async ({ page }) => {
  const documents = await setup(page);
  await page.goto('/home');
  await expect(page.getByRole('menuitem', { name: /5年間監視/ }).first()).toBeVisible();
  await page.route('**/src/views/MonitorView.vue*', route => route.fulfill({ status: 404, body: '' }));
  await openMonitor(page);
  await page.waitForLoadState('load');
  await page.waitForTimeout(1500);
  expect(documents()).toBe(2);
});
