'use strict';
const { test, expect } = require('@playwright/test');

async function openSignedOutApp(page) {
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/auth/status') {
      await route.fulfill({ json: { setupRequired: false } });
    } else if (path === '/api/auth/me') {
      await route.fulfill({ status: 401, json: { error: 'Sign in to continue.' } });
    } else if (path === '/api/auth/password-reset/request') {
      await route.fulfill({
        json: { ok: true, message: 'If an account exists, reset instructions have been sent.' },
      });
    } else if (path === '/api/auth/password-reset/submit') {
      await route.fulfill({ json: { ok: true } });
    } else {
      await route.fulfill({ json: {} });
    }
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
}

test('password reset request gives a generic confirmation and reset link returns to sign in', async ({ page }) => {
  await openSignedOutApp(page);
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByLabel('Email').fill('alex@example.com');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toHaveText('If an account exists, reset instructions have been sent.');

  await page.goto('/?reset=browser-test-token');
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await page.getByRole('textbox', { name: 'New password' }).fill('Violet!Harbor-8302');
  await page.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Your password has been reset. Sign in with your new password.');
});
