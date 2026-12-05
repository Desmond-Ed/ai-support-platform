import { expect, test } from '@playwright/test';
import { BACKEND_URL, SEEDED_USERS } from './support/config';
import { apiLogin } from './support/api';
import {
  expectSignedOut,
  login,
  loginSeeded,
  logout,
  reloadWithSession,
} from './support/fixtures';

test.describe('Authentication', () => {
  test('customer login reaches the customer dashboard and chat', async ({ page }) => {
    await loginSeeded(page, 'CUSTOMER');
    await expect(page.getByText('Create a support ticket')).toBeVisible();
    await expect(page.getByText('Your tickets')).toBeVisible();
    await expect(page.getByTestId('customer-chat')).toBeVisible();
  });

  test('agent login reaches the assigned queue and analytics', async ({ page }) => {
    await loginSeeded(page, 'AGENT');
    await expect(page.getByText('Assigned ticket queue', { exact: true })).toBeVisible();
    await expect(page.getByText('Ticket analytics', { exact: true })).toBeVisible();
  });

  test('admin login reaches the operations dashboard', async ({ page }) => {
    await loginSeeded(page, 'ADMIN');
    await expect(page.getByText('Assigned ticket queue', { exact: true })).toBeVisible();
    await expect(page.getByText('Ticket analytics', { exact: true })).toBeVisible();
  });

  test('login fails with an incorrect password', async ({ page }) => {
    await page.goto('/');
    const loginResponse = page.waitForResponse((response) =>
      response.url().endsWith('/api/auth/login'),
    );
    await page.getByLabel('Email').fill(SEEDED_USERS.CUSTOMER.email);
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    expect((await loginResponse).status()).toBe(401);
    await expect(page.getByText('Invalid email or password')).toBeVisible();
    await expectSignedOut(page);
  });

  test('login fails for an unregistered email', async ({ page }) => {
    await page.goto('/');
    const loginResponse = page.waitForResponse((response) =>
      response.url().endsWith('/api/auth/login'),
    );
    await page.getByLabel('Email').fill(`missing-${Date.now()}@example.com`);
    await page.getByLabel('Password').fill(SEEDED_USERS.CUSTOMER.password);
    await page.getByRole('button', { name: 'Sign in' }).click();

    expect((await loginResponse).status()).toBe(401);
    await expect(page.getByText('Invalid email or password')).toBeVisible();
  });

  test('a confirmed customer session survives a page reload without browser storage', async ({ page }) => {
    await loginSeeded(page, 'CUSTOMER');

    const refreshResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/auth/refresh') && response.request().method() === 'POST',
    );
    const meResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/users/me') && response.request().method() === 'GET',
    );

    await reloadWithSession(page, 'CUSTOMER');

    expect((await refreshResponse).status()).toBe(200);
    expect((await meResponse).status()).toBe(200);

    const browserStorage = await page.evaluate(() => ({
      localKeys: Object.keys(localStorage),
      sessionKeys: Object.keys(sessionStorage),
    }));
    expect(browserStorage).toEqual({ localKeys: [], sessionKeys: [] });
    await expect(page.getByText('Create a support ticket')).toBeVisible();
    await expect(page.getByTestId('customer-chat')).toBeVisible();
  });

  test('sign out calls the logout API and clears the cookie-backed session', async ({ page }) => {
    await loginSeeded(page, 'CUSTOMER');
    await logout(page);
    await expect(page.getByText('Sign in to load live operations data')).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('app-shell')).toHaveAttribute('data-session-ready', 'true');
    await expectSignedOut(page);
  });

  test('login form stays disabled until initial session restore completes (F-13)', async ({ page }) => {
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });

    await page.route('**/api/auth/refresh', async (route) => {
      await refreshGate;
      await route.continue();
    });

    await page.goto('/');
    await expect(page.getByTestId('app-shell')).toHaveAttribute('data-session-ready', 'false');
    await expect(page.getByLabel('Email')).toBeDisabled();
    await expect(page.getByLabel('Password')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Checking session...' })).toBeDisabled();

    releaseRefresh();
    await expect(page.getByTestId('app-shell')).toHaveAttribute('data-session-ready', 'true');
    await expect(page.getByLabel('Email')).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  test('401 on an authenticated API call triggers single-flight refresh and retries once, or signs out when refresh fails (F-05)', async ({
    page,
  }) => {
    await loginSeeded(page, 'CUSTOMER');

    // Simulate an expired access token on the next PATCH /api/notifications/read-all
    let interceptedOnce = false;
    await page.route('**/api/notifications/read-all', async (route) => {
      if (!interceptedOnce) {
        interceptedOnce = true;
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ error: { message: 'Token expired' } }),
        });
        return;
      }
      await route.continue();
    });

    const refreshResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/auth/refresh') && response.request().method() === 'POST',
    );
    const retryResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/notifications/read-all') && response.status() === 200,
    );

    await page.getByRole('button', { name: 'Mark all read' }).click();
    expect((await refreshResponse).status()).toBe(200);
    expect((await retryResponse).status()).toBe(200);
    await expect(page.getByTestId('app-shell')).toHaveAttribute('data-authenticated', 'true');

    // Now force both the API call and refresh to return 401 -> user should be signed out
    await page.unroute('**/api/notifications/read-all');
    await page.route('**/api/notifications/read-all', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Token expired' } }),
      }),
    );
    await page.route('**/api/auth/refresh', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Refresh expired' } }),
      }),
    );

    await page.getByRole('button', { name: 'Mark all read' }).click();
    await expectSignedOut(page);
  });

  test('server rejects customer access to agent and admin operations', async ({ request }) => {
    const customer = await apiLogin(request, SEEDED_USERS.CUSTOMER);

    const agentQueue = await request.get(`${BACKEND_URL}/api/tickets/agent`, {
      headers: { Authorization: `Bearer ${customer.accessToken}` },
    });
    expect(agentQueue.status()).toBe(403);

    const analytics = await request.get(`${BACKEND_URL}/api/analytics/overview`, {
      headers: { Authorization: `Bearer ${customer.accessToken}` },
    });
    expect(analytics.status()).toBe(403);

    const adminUsers = await request.get(`${BACKEND_URL}/api/admin/users`, {
      headers: { Authorization: `Bearer ${customer.accessToken}` },
    });
    expect(adminUsers.status()).toBe(403);

    const unauthenticated = await request.get(`${BACKEND_URL}/api/users/me`);
    expect(unauthenticated.status()).toBe(401);
  });

  test('server rejects agent access to admin operations', async ({ request }) => {
    const agent = await apiLogin(request, SEEDED_USERS.AGENT);
    const adminUsers = await request.get(`${BACKEND_URL}/api/admin/users`, {
      headers: { Authorization: `Bearer ${agent.accessToken}` },
    });
    expect(adminUsers.status()).toBe(403);

    const analytics = await request.get(`${BACKEND_URL}/api/analytics/overview`, {
      headers: { Authorization: `Bearer ${agent.accessToken}` },
    });
    expect(analytics.status()).toBe(403);

    const agentQueue = await request.get(`${BACKEND_URL}/api/analytics/agent-queue`, {
      headers: { Authorization: `Bearer ${agent.accessToken}` },
    });
    expect(agentQueue.status()).toBe(200);
  });
});
