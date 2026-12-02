'use strict';
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const fs = require('node:fs');
const path = require('node:path');

const repositoryRoot = path.resolve(__dirname, '../..');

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
    localStorage.setItem('cortex-theme', initialTheme);
    localStorage.setItem('cortex-day', day);
  }, { initialTheme: theme, day: fixtureDay });
}

function emailTemplateFiles(directory, relativeDirectory = '') {
  const excluded = new Set(['.git', 'node_modules', 'dist', 'test-results', 'playwright-report']);
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && excluded.has(entry.name)) continue;
    const absolute = path.join(directory, entry.name);
    const relative = path.join(relativeDirectory, entry.name);
    if (entry.isDirectory()) {
      files.push(...emailTemplateFiles(absolute, relative));
    } else if (
      /(?:email|mail|template)/i.test(relative) &&
      /\.(?:html?|txt|ejs|mjml|njk|md|[cm]?js|jsx|ts|tsx)$/i.test(entry.name)
    ) {
      files.push(absolute);
    }
  }
  return files;
}

async function expectNoLegacyBranding(page) {
  const visibleText = await page.locator('body').innerText();
  expect(`${await page.title()}\n${visibleText}`).not.toMatch(/\b(?:optima|zenith)\b/i);
}

async function expectNoSeriousAxeViolations(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = violations.filter((violation) => ['serious', 'critical'].includes(violation.impact));
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

for (const theme of ['light', 'dark']) {
  test(`legacy branding is absent from page titles and visible text in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    const html = fs.readFileSync(path.join(repositoryRoot, 'index.html'), 'utf8');
    expect(html).not.toMatch(/\b(?:optima|zenith)\b/i);
    for (const file of emailTemplateFiles(repositoryRoot)) {
      expect(fs.readFileSync(file, 'utf8'), path.relative(repositoryRoot, file)).not.toMatch(/\b(?:optima|zenith)\b/i);
    }

    await mockApi(page);
    await page.goto('/');
    await expect(page.getByText('Review close-out checklist')).toBeVisible();
    await expectNoLegacyBranding(page);

    await page.getByText('Review close-out checklist').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoLegacyBranding(page);
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Manage lists' }).click();
    await expect(page.getByRole('heading', { name: 'Manage workstreams and team owners' })).toBeVisible();
    await expectNoLegacyBranding(page);
  });

  test(`legacy browser preferences migrate to Cortex keys in ${theme} theme`, async ({ page }) => {
    await page.addInitScript(({ day, initialTheme }) => {
      localStorage.setItem('optima-theme', initialTheme);
      localStorage.setItem('optima-day', day);
      localStorage.setItem('optima-view', 'board');
      localStorage.setItem('optima-sidebar', 'collapsed');
    }, { day: fixtureDay, initialTheme: theme });
    await mockApi(page);
    await page.goto('/');
    await expect(page.getByRole('tab', { name: 'Board' })).toHaveAttribute('aria-selected', 'true');
    const preferences = await page.evaluate(() => ({
      theme: localStorage.getItem('cortex-theme'),
      day: localStorage.getItem('cortex-day'),
      view: localStorage.getItem('cortex-view'),
      sidebar: localStorage.getItem('cortex-sidebar'),
      oldKeys: ['optima-theme', 'optima-day', 'optima-view', 'optima-sidebar']
        .map((key) => localStorage.getItem(key)),
      dark: document.documentElement.classList.contains('dark'),
    }));
    expect(preferences).toEqual({
      theme,
      day: fixtureDay,
      view: 'board',
      sidebar: 'collapsed',
      oldKeys: [null, null, null, null],
      dark: theme === 'dark',
    });
  });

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
