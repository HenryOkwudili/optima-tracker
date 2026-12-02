'use strict';
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const taskFixture = {
  id: 'task-1',
  data: {
    title: 'Review task fields',
    ws: 'Operations',
    owner: 'Alex',
    watcher: '',
    priority: 'urgent',
    status: 'todo',
    startDate: '2026-11-01',
    day: '2026-11-05',
    due: '15:30',
    note: '# Task details\n\n- [ ] Verify checklist\n\n`inline code`\n\n> A quoted note\n\n[Unsafe](javascript:alert(1))\n\n[Safe](https://example.com)\n\n[Email](mailto:qa@example.com)\n\n<script>window.xssRan = true</script>',
    assigneeId: 'user-2',
    reporterId: 'user-1',
    reporterName: 'Alex',
    estimateMinutes: 90,
    storyPoints: 3.5,
    labelIds: ['label-1'],
    createdAt: 1,
  },
};

async function mockTaskApi(page, { role = 'owner', commentsError = false } = {}) {
  const task = structuredClone(taskFixture);
  const tasks = [task];
  const comments = [];
  const history = [{
    id: 'history-0',
    actor_name: 'Alex',
    action: 'updated',
    field: 'assigneeId',
    before_value: null,
    after_value: 'user-2',
    created_at: new Date().toISOString(),
  }];
  let watching = false;
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const send = (status, body) => route.fulfill({
      status,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });

    if (path === '/api/auth/status') return send(200, { setupRequired: false });
    if (path === '/api/auth/me') return send(200, { user: { id: 'user-1', email: 'alex@example.com', displayName: 'Alex' } });
    if (path === '/api/workspaces') return send(200, { workspaces: [{ id: 'workspace-1', name: 'Operations', role, timezone: 'Africa/Lagos' }] });
    if (path === '/api/workspaces/workspace-1/members') {
      return send(200, { members: [
        { id: 'user-1', displayName: 'Alex', email: 'alex@example.com', role },
        { id: 'user-2', displayName: 'Jordan', email: 'jordan@example.com', role: 'member' },
      ] });
    }
    if (path === '/api/workspaces/workspace-1/projects') {
      return send(200, { projects: [{ id: 'project-1', name: 'Operations', key: 'OPS', isLegacyDefault: true }] });
    }
    if (path === '/api/workspaces/workspace-1/projects/project-1') {
      return send(200, { project: { labels: [{ id: 'label-1', name: 'Review', colour: '#86BC25' }] } });
    }
    if (path === '/api/sync') {
      return send(200, {
        rev: 1,
        tasks,
        subtasks: [],
        workstreams: ['Operations'],
        owners: ['Alex'],
        assignees: [{ taskId: task.id, userId: 'user-2', displayName: 'Jordan' }],
      });
    }
    if (path === `/api/tasks/${task.id}/comments` && method === 'GET') {
      if (commentsError) return send(500, { error: 'Could not load task comments.' });
      return send(200, { comments });
    }
    if (path === `/api/tasks/${task.id}/comments` && method === 'POST') {
      const input = request.postDataJSON();
      const comment = { id: `comment-${comments.length + 1}`, body: input.body, author_name: 'Alex' };
      comments.push(comment);
      history.push({ id: `history-${history.length + 1}`, actor_name: 'Alex', action: 'commented', field: 'comment', before_value: null, after_value: input.body, created_at: new Date().toISOString() });
      return send(201, { comment });
    }
    if (path === `/api/tasks/${task.id}/history`) return send(200, { history });
    if (path === '/api/tasks/activity') {
      return send(200, { activity: [{
        id: 'history-feed-1',
        task_id: task.id,
        task_title: task.data.title,
        project_number: 1,
        actor_name: 'Alex',
        action: 'updated',
        field: 'assigneeId',
        before_value: null,
        after_value: 'user-2',
        created_at: new Date().toISOString(),
      }] });
    }
    if (path === `/api/tasks/${task.id}/watch` && method === 'PUT') {
      watching = request.postDataJSON().watching;
      return send(200, { watching });
    }
    if (/^\/api\/tasks\/[^/]+\/labels$/.test(path) && method === 'PUT') return send(200, { ok: true });
    if (path === '/api/tasks' && method === 'POST') {
      const created = { id: `task-${tasks.length + 1}`, data: request.postDataJSON().data };
      tasks.push(created);
      return send(201, { id: created.id });
    }
    if (/^\/api\/tasks\/[^/]+$/.test(path) && method === 'PATCH') {
      Object.assign(task.data, request.postDataJSON().data);
      return send(200, { ok: true });
    }
    return send(404, { error: 'Not found.' });
  });
}

async function axeCheck(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = violations.filter((item) => ['serious', 'critical'].includes(item.impact));
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

for (const theme of ['light', 'dark']) {
  test(`task panel markdown, comments, and controls work without serious axe findings in ${theme} theme`, async ({ page }) => {
    await page.addInitScript((initialTheme) => localStorage.setItem('cortex-theme', initialTheme), theme);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await mockTaskApi(page);
    await page.goto('/?task=task-1');

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Priority')).toHaveValue('urgent');
    await expect(dialog.getByLabel('Assignee')).toHaveValue('user-2');
    await expect(dialog.getByLabel('Estimate (minutes)')).toHaveValue('90');
    await expect(dialog.getByLabel('Story points')).toHaveValue('3.5');
    await expect(dialog.getByLabel('Reporter')).toHaveValue('Alex');
    await expect(dialog.locator('ol')).toContainText('Assignee');
    await expect(dialog.locator('ol')).toContainText('Jordan');
    await expect(dialog.locator('ol')).not.toContainText('user-2');
    await expect(dialog.getByText('Unsafe', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Unsafe' })).toHaveCount(0);
    await expect(dialog.getByRole('link', { name: 'Safe' })).toHaveAttribute('href', 'https://example.com');
    await expect(dialog.getByRole('link', { name: 'Email' })).toHaveAttribute('href', 'mailto:qa@example.com');
    await expect(dialog.getByText('inline code', { exact: true })).toBeVisible();
    await expect(dialog.getByText('A quoted note', { exact: true })).toBeVisible();
    await expect(dialog.getByText('<script>window.xssRan = true</script>', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.xssRan)).toBeUndefined();
    const checklist = dialog.getByRole('checkbox', { name: 'Toggle checklist item' });
    await expect(checklist).not.toBeChecked();
    await checklist.check();
    await expect(checklist).toBeChecked();

    await dialog.getByRole('button', { name: 'Watch task' }).click();
    await expect(dialog.getByRole('button', { name: 'Stop watching task' })).toHaveAttribute('aria-pressed', 'true');
    await dialog.getByRole('button', { name: 'Copy task link' }).click();
    await expect(dialog.getByRole('button', { name: 'Task link copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('?task=task-1');

    await dialog.locator('#task-comment').fill('## Added comment\n\n- [x] Acknowledged');
    await dialog.getByRole('button', { name: 'Post comment' }).click();
    await expect(dialog.getByRole('heading', { name: 'Added comment' })).toBeVisible();
    await expect(dialog.getByText('commented', { exact: false })).toBeVisible();
    await axeCheck(page);
    await dialog.getByLabel('Task name').fill('Updated task details');
    await dialog.getByLabel('Priority').selectOption('none');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).not.toHaveURL(/(?:\?|&)task=/);
    await page.getByRole('button', { name: 'All days' }).click();
    await expect(page.getByText('Updated task details')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}

test('viewer can read a task but sees disabled editing and comment permission controls', async ({ page }) => {
  await mockTaskApi(page, { role: 'viewer' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Show all dates' }).click();
  await page.getByText('Review task fields').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Task name')).toBeDisabled();
  await expect(dialog.getByLabel('Assignee')).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  await expect(dialog.getByLabel('Add a comment')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Watch task' })).toBeEnabled();
  await axeCheck(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('task panel exposes API errors rather than presenting empty comments as success', async ({ page }) => {
  await mockTaskApi(page, { commentsError: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'Show all dates' }).click();
  await page.getByText('Review task fields').click();
  await expect(page.getByRole('alert')).toContainText('Could not load task comments.');
});

test('recent activity feed displays task field history using member names', async ({ page }) => {
  await mockTaskApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: '1 overdue tasks' }).click();
  const feed = page.getByRole('region', { name: 'Overdue notifications' });
  await expect(feed.getByRole('heading', { name: 'Recent task activity' })).toBeVisible();
  const activity = feed.locator('article').filter({ hasText: 'Review task fields' });
  await expect(activity).toContainText('Jordan');
  await expect(activity).not.toContainText('user-2');
  await axeCheck(page);
});

test('list quick-add persists the current task date and N and board buttons select their status', async ({ page }) => {
  await mockTaskApi(page);
  await page.goto('/');
  await page.getByLabel('Quick add a task').fill('Created from quick add');
  await page.getByLabel('Quick add a task').press('Enter');
  await expect(page.getByText('Created from quick add')).toBeVisible();

  await page.getByRole('button', { name: 'Today' }).click();
  await page.keyboard.press('n');
  let dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Create task' })).toBeVisible();
  await expect(dialog.getByLabel('Status')).toHaveValue('todo');
  await page.keyboard.press('Escape');

  await page.getByRole('tab', { name: 'Board' }).click();
  await page.getByRole('region', { name: 'In progress tasks' }).getByRole('button', { name: '+ Add Task' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Status')).toHaveValue('doing');
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette).toBeVisible();
  await palette.getByRole('button', { name: 'Create a new task' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Create task' })).toBeVisible();
  await expect(dialog.getByLabel('Status')).toHaveValue('todo');
  await axeCheck(page);
});
