import { test, expect, type Page } from '@playwright/test';

// Users change their own password; a password set by an administrator must be changed first.
async function setup(page: Page, mustChange: boolean) {
  const state = { mustChange, bodies: [] as unknown[], wrongCurrent: false };
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/**', route => {
    const req = route.request(),
      path = new URL(req.url()).pathname;
    if (!path.startsWith('/api/')) return route.continue();
    if (path === '/api/auth/csrf') return route.fulfill({ json: { token: 't' } });
    if (path === '/api/auth/me')
      return route.fulfill({
        json: { username: 'yamada', roles: ['ROLE_USER'], permissions: [], mustChangePassword: state.mustChange }
      });
    if (path === '/api/auth/password') {
      state.bodies.push(req.postDataJSON());
      if (state.wrongCurrent)
        return route.fulfill({ status: 400, json: { error: '現在のパスワードが正しくありません' } });
      state.mustChange = false;
      return route.fulfill({ json: { ok: true } });
    }
    if (path.startsWith('/api/notifications'))
      return route.fulfill({ json: { rows: [], unreadCount: 0, readCount: 0, hasMore: false } });
    if (state.mustChange)
      return route.fulfill({
        status: 403,
        json: { error: 'パスワードを変更してください', code: 'PASSWORD_CHANGE_REQUIRED' }
      });
    return route.fulfill({ json: { rows: [], total: 0, overdue: 0, soon: 0 } });
  });
  return { state, errors };
}
async function fill(page: Page, current: string, next: string, confirm = next) {
  await page.getByLabel('現在のパスワード', { exact: true }).fill(current);
  await page.getByLabel('新しいパスワード', { exact: true }).fill(next);
  await page.getByLabel('新しいパスワード（確認）', { exact: true }).fill(confirm);
  await page.getByRole('button', { name: '変更する', exact: true }).click();
}

test('a password set by an administrator must be changed before anything else', async ({ page }) => {
  const { state, errors } = await setup(page, true);
  await page.goto('/exports?type=invoice');
  await expect(page).toHaveURL(/\/password$/);
  await expect(page.locator('.password-change')).toContainText('管理者が設定したパスワードです');
  await expect(page.getByRole('navigation', { name: '現在の位置' })).toHaveText(/^ホーム\s*\/\s*パスワード変更\s*\/?$/);
  // No way around it: other screens lead back here.
  await page
    .getByRole('menuitem', { name: /5年間監視記載/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/password$/);
  await expect(page.getByRole('button', { name: 'ホームに戻る', exact: true })).toHaveCount(0);
  await fill(page, 'Initial-pass-1', 'Chosen-pass-2');
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.locator('.el-message')).toContainText('パスワードを変更しました');
  expect(state.bodies).toEqual([{ currentPassword: 'Initial-pass-1', newPassword: 'Chosen-pass-2' }]);
  expect(errors).toEqual([]);
});

test('the change is checked before sending and server refusals are shown', async ({ page }) => {
  const { state, errors } = await setup(page, false);
  await page.goto('/home');
  await page.getByRole('link', { name: 'パスワード変更', exact: true }).click();
  await expect(page).toHaveURL(/\/password$/);
  await expect(page.getByRole('button', { name: 'ホームに戻る', exact: true })).toBeVisible();
  await fill(page, 'Current-pass-1', 'short');
  await expect(page.locator('.password-change')).toContainText('英字・数字・記号を含む8文字以上');
  await fill(page, 'Current-pass-1', 'Chosen-pass-2', 'Chosen-pass-3');
  await expect(page.locator('.password-change')).toContainText('新しいパスワードが一致しません');
  expect(state.bodies).toHaveLength(0);
  state.wrongCurrent = true;
  await fill(page, 'Wrong-pass-1', 'Chosen-pass-2');
  await expect(page.locator('.password-change .el-alert')).toContainText('現在のパスワードが正しくありません');
  await expect(page).toHaveURL(/\/password$/);
  expect(errors).toEqual([]);
});
