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
    } else if (path === '/api/workspaces/workspace-1/members') {
      response.body = { members: [{ id: 'user-1', displayName: 'Alex', email: 'alex@example.com', role: 'owner' }] };
    } else if (path === '/api/workspaces/workspace-1/projects') {
      response.body = { projects: [{ ...projectFixture(), isLegacyDefault: true }] };
    } else if (path === '/api/workspaces/workspace-1/projects/project-1') {
      response.body = { project: projectFixture() };
    } else if (path === '/api/sync') {
      response.body = {
        rev: 1,
        tasks: [taskFixture],
        subtasks: [],
        workstreams: ['Operations'],
        owners: ['Alex'],
        assignees: [],
      };
    } else if (path === `/api/tasks/${taskFixture.id}/comments`) {
      response.body = { comments: [] };
    } else if (path === `/api/tasks/${taskFixture.id}/history`) {
      response.body = { history: [] };
    } else if (path === `/api/tasks/${taskFixture.id}/relations`) {
      response.body = { relations: [], candidates: [] };
    } else if (path === `/api/tasks/${taskFixture.id}/subtasks`) {
      response.body = { subtasks: [] };
    } else if (path === '/api/tasks/activity') {
      response.body = { activity: [] };
    } else if (path === `/api/tasks/${taskFixture.id}/watch`) {
      response.body = { watching: Boolean(route.request().postDataJSON()?.watching) };
    } else if (path === `/api/tasks/${taskFixture.id}/labels`) {
      response.body = { ok: true };
    }

    await route.fulfill({
      status: response.status,
      contentType: 'application/json',
      body: JSON.stringify(response.body),
    });
  });
}

function projectFixture() {
  return {
    id: 'project-1',
    workspaceId: 'workspace-1',
    name: 'Operations',
    key: 'OPS',
    colour: '#86BC25',
    description: 'Operations planning',
    leadId: 'user-1',
    archivedAt: null,
    statuses: [
      { id: 'status-todo', name: 'To do', category: 'todo', colour: '#64748B', position: 0 },
      { id: 'status-active', name: 'In progress', category: 'active', colour: '#3B82F6', position: 1 },
      { id: 'status-done', name: 'Done', category: 'done', colour: '#22C55E', position: 2 },
    ],
    labels: [],
    nextTaskNumber: 1,
  };
}

async function mockProjectApi(page, {
  role = 'owner',
  projects = [],
  projectListStatus = 200,
  listDelay = 0,
} = {}) {
  let project = projects[0] ? structuredClone(projects[0]) : null;
  const projectList = projects.map((item) => structuredClone(item));
  const tasks = [];
  const members = [{ id: 'user-1', displayName: 'Alex', email: 'alex@example.com', role }];
  const workspace = { id: 'workspace-1', name: 'Operations workspace', timezone: 'Africa/Lagos', role };

  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const requestPath = url.pathname;
    const method = route.request().method();
    const send = async (status, body) => route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });

    if (requestPath === '/api/auth/status') return send(200, { setupRequired: false });
    if (requestPath === '/api/auth/me') {
      return send(200, { user: { id: 'user-1', email: 'alex@example.com', displayName: 'Alex' } });
    }
    if (requestPath === '/api/workspaces') return send(200, { workspaces: [workspace] });
    if (requestPath === '/api/workspaces/workspace-1/members') return send(200, { members });
    if (requestPath === '/api/workspaces/workspace-1/projects' && method === 'GET') {
      if (listDelay) await new Promise((resolve) => setTimeout(resolve, listDelay));
      if (projectListStatus !== 200) return send(projectListStatus, { error: 'You do not have permission to view these projects.' });
      return send(200, { projects: projectList });
    }
    if (requestPath === '/api/workspaces/workspace-1/projects' && method === 'POST') {
      if (!['member', 'admin', 'owner'].includes(role)) {
        return send(403, { error: 'You do not have permission to do that.' });
      }
      const input = route.request().postDataJSON();
      project = {
        ...projectFixture(),
        ...input,
        id: 'project-1',
        statuses: projectFixture().statuses,
        labels: [],
      };
      projectList.push(project);
      return send(201, { project });
    }

    const projectRoot = '/api/workspaces/workspace-1/projects/project-1';
    if (requestPath === projectRoot && method === 'GET') return send(200, { project });
    if (requestPath === `${projectRoot}/archive` && method === 'POST') {
      project.archivedAt = new Date().toISOString();
      const summary = projectList.find((item) => item.id === project.id);
      if (summary) summary.archivedAt = project.archivedAt;
      return send(200, { archivedAt: project.archivedAt });
    }
    if (requestPath === `${projectRoot}/restore` && method === 'POST') {
      project.archivedAt = null;
      const summary = projectList.find((item) => item.id === project.id);
      if (summary) summary.archivedAt = null;
      return send(200, { ok: true });
    }
    if (requestPath === projectRoot && method === 'DELETE') {
      if (route.request().postDataJSON().name !== project.name) return send(400, { error: 'Type the exact project name to delete it.' });
      const index = projectList.findIndex((item) => item.id === project.id);
      if (index >= 0) projectList.splice(index, 1);
      project = null;
      tasks.length = 0;
      return send(200, { ok: true });
    }
    if (requestPath === `${projectRoot}/tasks` && method === 'GET') return send(200, { tasks });
    if (requestPath === `${projectRoot}/tasks` && method === 'POST') {
      const input = route.request().postDataJSON();
      const created = {
        id: `task-${tasks.length + 1}`,
        number: `OPS-${tasks.length + 1}`,
        title: input.data.title,
        statusId: input.statusId,
        status: 'todo',
        statusName: project.statuses.find((item) => item.id === input.statusId)?.name,
        labels: project.labels.filter((item) => input.labelIds.includes(item.id)),
      };
      tasks.push(created);
      return send(201, { id: created.id, task: created, number: created.number, rev: tasks.length });
    }
    if (/^\/api\/tasks\/[^/]+\/relations$/.test(requestPath) && method === 'GET') {
      return send(200, { relations: [], candidates: [] });
    }
    if (/^\/api\/tasks\/[^/]+\/subtasks$/.test(requestPath) && method === 'GET') {
      return send(200, { subtasks: [] });
    }
    if (requestPath === `${projectRoot}/statuses` && method === 'POST') {
      const input = route.request().postDataJSON();
      const status = { ...input, id: `status-${project.statuses.length}`, position: project.statuses.length };
      project.statuses.push(status);
      return send(201, { status });
    }
    if (requestPath === `${projectRoot}/labels` && method === 'POST') {
      const label = { ...route.request().postDataJSON(), id: `label-${project.labels.length + 1}` };
      project.labels.push(label);
      return send(201, { label });
    }

    return send(200, {});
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
    await expectNoLegacyBranding(page);
    await expectNoSeriousAxeViolations(page);
  });

  test(`sign-in screen has no serious ${theme}-theme accessibility violations`, async ({ page }) => {
    await setTheme(page, theme);
    await mockApi(page, { signedIn: false });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expectNoLegacyBranding(page);
    await expectNoSeriousAxeViolations(page);
  });

  test(`auth service failures are retryable in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    let statusCalls = 0;
    let failStatus = true;
    await page.route('**/api/auth/status', async (route) => {
      statusCalls += 1;
      const setupRequired = !failStatus;
      await route.fulfill({
        status: failStatus ? 503 : 200,
        contentType: 'application/json',
        body: JSON.stringify(setupRequired ? { setupRequired } : { error: 'Authentication is not ready.' }),
      });
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Could not connect' })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Authentication is not ready.');
    await expectNoSeriousAxeViolations(page);
    failStatus = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
    expect(statusCalls).toBeGreaterThan(1);
  });

  test(`tracker screens have no serious ${theme}-theme accessibility violations`, async ({ page }) => {
    await setTheme(page, theme);
    await mockApi(page);
    await page.goto('/');
    await expect(page.getByText('Review close-out checklist')).toBeVisible();
    await expectNoLegacyBranding(page);
    await expectNoSeriousAxeViolations(page);

    await page.getByText('Review close-out checklist').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoLegacyBranding(page);
    await expectNoSeriousAxeViolations(page);
    await page.keyboard.press('Escape');

    await page.getByRole('tab', { name: 'Board' }).click();
    await expect(page.getByText('Review close-out checklist')).toBeVisible();
    await expectNoLegacyBranding(page);
    await expectNoSeriousAxeViolations(page);

    await page.getByRole('button', { name: '1 overdue tasks' }).click();
    await expect(page.getByRole('region', { name: 'Overdue notifications' })).toBeVisible();
    await expectNoLegacyBranding(page);
    await expectNoSeriousAxeViolations(page);
    await page.getByRole('button', { name: 'Close notifications' }).click();

    await page.getByRole('button', { name: 'Manage lists' }).click();
    await expect(page.getByRole('heading', { name: 'Manage workstreams and team owners' })).toBeVisible();
    await expectNoLegacyBranding(page);
    await expectNoSeriousAxeViolations(page);
  });

  test(`project workspace has no serious ${theme}-theme accessibility violations`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.getByRole('button', { name: /OPS Operations/ })).toBeVisible();
    await expectNoLegacyBranding(page);
    await expectNoSeriousAxeViolations(page);
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    await expect(page.getByRole('heading', { name: 'Operations' })).toBeVisible();
    await expectNoLegacyBranding(page);
    await expectNoSeriousAxeViolations(page);
  });
}

test('authenticated task deletion sends JSON and removes the task from the tracker', async ({ page }) => {
  let tasks = [structuredClone(taskFixture)];
  let deleteContentType;
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const requestPath = new URL(request.url()).pathname;
    let response = { status: 200, body: {} };

    if (requestPath === '/api/auth/status') {
      response.body = { setupRequired: false };
    } else if (requestPath === '/api/auth/me') {
      response.body = { user: { id: 'user-1', email: 'alex@example.com', displayName: 'Alex' } };
    } else if (requestPath === '/api/workspaces') {
      response.body = { workspaces: [{ id: 'workspace-1', name: 'Close-out', timezone: 'Africa/Lagos', role: 'owner' }] };
    } else if (requestPath === '/api/workspaces/workspace-1/members') {
      response.body = { members: [{ id: 'user-1', displayName: 'Alex', email: 'alex@example.com', role: 'owner' }] };
    } else if (requestPath === '/api/workspaces/workspace-1/projects') {
      response.body = { projects: [{ ...projectFixture(), isLegacyDefault: true }] };
    } else if (requestPath === '/api/workspaces/workspace-1/projects/project-1') {
      response.body = { project: projectFixture() };
    } else if (requestPath === '/api/sync') {
      response.body = {
        rev: tasks.length ? 1 : 2,
        tasks,
        subtasks: [],
        workstreams: ['Operations'],
        owners: ['Alex'],
        assignees: [],
      };
    } else if (requestPath === `/api/tasks/${taskFixture.id}/comments`) {
      response.body = { comments: [] };
    } else if (requestPath === `/api/tasks/${taskFixture.id}/history`) {
      response.body = { history: [] };
    } else if (requestPath === `/api/tasks/${taskFixture.id}/relations`) {
      response.body = { relations: [], candidates: [] };
    } else if (requestPath === `/api/tasks/${taskFixture.id}/subtasks`) {
      response.body = { subtasks: [] };
    } else if (requestPath === `/api/tasks/${taskFixture.id}` && request.method() === 'DELETE') {
      deleteContentType = request.headers()['content-type'];
      tasks = [];
      response.body = { ok: true, existed: true, rev: 2 };
    }

    await route.fulfill({
      status: response.status,
      contentType: 'application/json',
      body: JSON.stringify(response.body),
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Show all dates' }).click();
  await page.getByText('Review close-out checklist').click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(page.getByText('Review close-out checklist')).toHaveCount(0);
  expect(deleteContentType).toMatch(/^application\/json(?:;|$)/i);
});

test('removing a team owner sends JSON and updates the settings list', async ({ page }) => {
  let owners = ['Paul'];
  let deleteContentType;
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const requestPath = new URL(request.url()).pathname;
    let response = { status: 200, body: {} };

    if (requestPath === '/api/auth/status') {
      response.body = { setupRequired: false };
    } else if (requestPath === '/api/auth/me') {
      response.body = { user: { id: 'user-1', email: 'alex@example.com', displayName: 'Alex' } };
    } else if (requestPath === '/api/workspaces') {
      response.body = { workspaces: [{ id: 'workspace-1', name: 'Close-out', timezone: 'Africa/Lagos', role: 'owner' }] };
    } else if (requestPath === '/api/sync') {
      response.body = {
        rev: owners.length ? 1 : 2,
        tasks: [],
        subtasks: [],
        workstreams: [],
        owners,
        assignees: [],
      };
    } else if (requestPath === '/api/options/owners/Paul' && request.method() === 'DELETE') {
      deleteContentType = request.headers()['content-type'];
      owners = [];
      response.body = { ok: true, rev: 2 };
    }

    await route.fulfill({
      status: response.status,
      contentType: 'application/json',
      body: JSON.stringify(response.body),
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Manage lists' }).click();
  await page.getByRole('button', { name: 'Remove Paul' }).click();

  await expect(page.getByText('No team owners added yet.')).toBeVisible();
  expect(deleteContentType).toMatch(/^application\/json(?:;|$)/i);
});

test('project owners can create a project, manage statuses and labels, and add numbered tasks', async ({ page }) => {
  await mockProjectApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible();
  await expectNoLegacyBranding(page);
  await page.getByRole('button', { name: 'New project' }).click();
  await expectNoLegacyBranding(page);
  await page.getByLabel('Project name').fill('Operations');
  await page.getByLabel('Project key').fill('OPS');
  await page.getByLabel('Description').fill('Operations planning');
  await page.getByRole('button', { name: 'Create project', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Operations' })).toBeVisible();
  await expectNoLegacyBranding(page);

  await page.getByLabel('New status').fill('Review');
  await page.getByRole('button', { name: 'Add status' }).click();
  await expect(page.getByLabel('Name for Review')).toHaveValue('Review');

  await page.getByRole('textbox', { name: 'New label', exact: true }).fill('Urgent');
  await page.getByRole('button', { name: 'Add label' }).click();
  await expect(page.getByLabel('Name for label Urgent')).toHaveValue('Urgent');

  await page.getByLabel('Task title').fill('Prepare release');
  await page.getByLabel('Urgent', { exact: true }).check();
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByRole('cell', { name: 'OPS-1' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Prepare release' })).toBeVisible();
  await page.getByRole('button', { name: 'Relations and subtasks' }).click();
  await expect(page.getByText('No subtasks yet.')).toBeVisible();
  await expect(page.getByText('No relations yet.')).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await expectNoLegacyBranding(page);
});

test('project list displays loading and permission-denied states', async ({ page }) => {
  await mockProjectApi(page, { role: 'viewer', listDelay: 500, projectListStatus: 403 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Projects' }).click();
  await expect(page.getByText('Loading projects…')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Project access unavailable' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('permission');
  await expectNoLegacyBranding(page);
  await expect(page.getByRole('button', { name: 'New project' })).toHaveCount(0);
});

test('project list displays a retryable error instead of an empty state on server failure', async ({ page }) => {
  await mockProjectApi(page, { projectListStatus: 500 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { name: 'Projects could not be loaded' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expectNoLegacyBranding(page);
});

test('project UI makes archived projects read-only and requires the exact name to delete', async ({ page }) => {
  await mockProjectApi(page, { projects: [projectFixture()] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: /OPS Operations/ }).click();
  await expect(page.getByRole('heading', { name: 'Operations' })).toBeVisible();
  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('Archived project — all project content is read-only.')).toBeVisible();
  await expectNoLegacyBranding(page);
  await expect(page.getByRole('button', { name: 'Add task' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add label' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Restore project' }).click();
  await expect(page.getByRole('button', { name: 'Archive' })).toBeVisible();

  await page.getByRole('button', { name: 'Delete project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Operations?' });
  await dialog.getByLabel('Project name').fill('Wrong name');
  await expect(dialog.getByRole('button', { name: 'Delete project' })).toBeDisabled();
  await dialog.getByLabel('Project name').fill('Operations');
  await dialog.getByRole('button', { name: 'Delete project' }).click();
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible();
  await expectNoLegacyBranding(page);
});
