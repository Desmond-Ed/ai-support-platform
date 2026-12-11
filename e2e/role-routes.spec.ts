import { expect, test } from '@playwright/test';
import { loginSeeded } from './support/fixtures';

test.describe('Role-based routes and responsive surfaces', () => {
  test('redirects CUSTOMER away from /admin/analytics and /inbox back to /chat', async ({ page }) => {
    await loginSeeded(page, 'CUSTOMER');

    await page.goto('/admin/analytics');
    await expect(page).toHaveURL(/\/chat/);

    await page.goto('/inbox');
    await expect(page).toHaveURL(/\/chat/);
  });

  test('redirects AGENT away from /admin/analytics and /chat back to /inbox', async ({ page }) => {
    await loginSeeded(page, 'AGENT');

    await page.goto('/admin/analytics');
    await expect(page).toHaveURL(/\/inbox/);

    await page.goto('/chat');
    await expect(page).toHaveURL(/\/inbox/);
  });

  test('renders Customer Chat cleanly at 390px mobile viewport without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginSeeded(page, 'CUSTOMER');
    await expect(page.getByTestId('customer-chat')).toBeVisible();
    await expect(page.getByTestId('chat-handoff')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });

  test('renders Admin Console routes (/admin/analytics, /admin/knowledge, /admin/audit, /admin/users)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginSeeded(page, 'ADMIN');

    await expect(page.getByTestId('analytics-panel')).toBeVisible();

    await page.getByRole('link', { name: 'Knowledge' }).click();
    await expect(page).toHaveURL(/\/admin\/knowledge/);
    await expect(page.getByTestId('knowledge-add-toggle')).toBeVisible();

    await page.getByRole('link', { name: 'Audit log' }).click();
    await expect(page).toHaveURL(/\/admin\/audit/);

    await page.getByRole('link', { name: 'Users' }).click();
    await expect(page).toHaveURL(/\/admin\/users/);
    await expect(page.getByRole('heading', { name: 'Users' })).toBeVisible();
  });
});
