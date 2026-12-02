'use strict';
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const overdueDate = new Date();
overdueDate.setDate(overdueDate.getDate() - 1);
const fixtureDay = [
  overdueDate.getFullYear(),
  String(overdueDate.getMonth() + 1).padStart(2, '0'),
  String(overdueDate.getDate()).padStart(2, '0'),
].join('-');

const taskFixture = {
  id: 'browser-task-1',
  data: {
    title: 'Review close-out checklist',
    ws: 'Operations',
    owner: 'Alex',
    watcher: '',
    priority: 'high',
    status: 'todo',
    day: fixtureDay,
    due: '00:01',
    note: 'Browser test fixture',
    createdAt: 1,
  },
};

async function mockApi(page, { setupRequired = false, signedIn = true } = {}) {
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let response = { status: 200, body: {} };

    if (path === '/api/auth/status') {
      response.body = { setupRequired };
    } else if (path === '/api/auth/me') {
      response = signedIn
        ? { status: 200, body: { user: { id: 'user-1', email: 'alex@example.com', displayName: 'Alex' } } }
        : { status: 401, body: { error: 'Sign in to continue.' } };
    } else if (path === '/api/workspaces') {
      response.body = {
        workspaces: [{ id: 'workspace-1', name: 'Close-out', timezone: 'Africa/Lagos', role: 'owner' }],
      };
    } else if (path === '/api/sync') {
      response.body = {
        rev: 1,
        tasks: [taskFixture],
        subtasks: [],
        workstreams: ['Operations'],
        owners: ['Alex'],
        assignees: [],
      };
    }

    await route.fulfill({
      status: response.status,
      contentType: 'application/json',
      body: JSON.stringify(response.body),
    });
  });
}

async function setTheme(page, theme) {
  await page.addInitScript(({ initialTheme, day }) => {
    localStorage.setItem('optima-theme', initialTheme);
    localStorage.setItem('optima-day', day);
  }, { initialTheme: theme, day: fixtureDay });
}

async function expectNoSeriousAxeViolations(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = violations.filter((violation) => ['serious', 'critical'].includes(violation.impact));
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

for (const theme of ['light', 'dark']) {
  test(`first-run setup screen has no serious ${theme}-theme accessibility violations`, async ({ page }) => {
    await setTheme(page, theme);
    await mockApi(page, { setupRequired: true });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });

  test(`sign-in screen has no serious ${theme}-theme accessibility violations`, async ({ page }) => {
    await setTheme(page, theme);
    await mockApi(page, { signedIn: false });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });

  test(`tracker screens have no serious ${theme}-theme accessibility violations`, async ({ page }) => {
    await setTheme(page, theme);
    await mockApi(page);
    await page.goto('/');
    await expect(page.getByText('Review close-out checklist')).toBeVisible();
    await expectNoSeriousAxeViolations(page);

    await page.getByText('Review close-out checklist').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await page.keyboard.press('Escape');

    await page.getByRole('tab', { name: 'Board' }).click();
    await expect(page.getByText('Review close-out checklist')).toBeVisible();
    await expectNoSeriousAxeViolations(page);

    await page.getByRole('button', { name: '1 overdue tasks' }).click();
    await expect(page.getByRole('region', { name: 'Overdue notifications' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await page.getByRole('button', { name: 'Close notifications' }).click();

    await page.getByRole('button', { name: 'Manage lists' }).click();
    await expect(page.getByRole('heading', { name: 'Manage workstreams and team owners' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });
}
