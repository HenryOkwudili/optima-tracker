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

async function mockTaskApi(page, {
  role = 'owner',
  commentsError = false,
  attachmentsErrorOnce = false,
  subtasksErrorOnce = false,
  customFields = [],
  customFieldsErrorOnce = false,
  customFieldDelayMs = 0,
  taskCount = 1,
  initialAttachments = [],
} = {}) {
  const task = structuredClone(taskFixture);
  const tasks = [
    task,
    ...Array.from({ length: taskCount - 1 }, (_, index) => ({
      id: `task-${index + 2}`,
      data: { ...structuredClone(taskFixture.data), title: `Review task fields ${index + 2}`, n: index + 2 },
    })),
  ];
  const taskCustomFields = structuredClone(customFields);
  const comments = [];
  const subtasks = [];
  const relations = [];
  const attachments = structuredClone(initialAttachments);
  let attachmentRequests = 0;
  const positionRequests = [];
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
  let subtaskRequests = 0;
  let customFieldRequests = 0;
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
    if (path === '/api/me/notifications') return send(200, { notifications: [], unreadCount: 0 });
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
      const comment = {
        id: `comment-${comments.length + 1}`,
        body: input.body,
        author_id: 'user-1',
        author_name: 'Alex',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      comments.push(comment);
      history.push({ id: `history-${history.length + 1}`, actor_name: 'Alex', action: 'commented', field: 'comment', before_value: null, after_value: input.body, created_at: new Date().toISOString() });
      return send(201, { comment });
    }
    if (/^\/api\/comments\/[^/]+$/.test(path) && method === 'PATCH') {
      const comment = comments.find((item) => item.id === path.split('/').at(-1));
      const before = comment.body;
      comment.body = request.postDataJSON().body;
      comment.updated_at = new Date(Date.now() + 10).toISOString();
      history.push({ id: `history-${history.length + 1}`, actor_name: 'Alex', action: 'comment_updated', field: 'comment', before_value: before, after_value: comment.body, created_at: new Date().toISOString() });
      return send(200, { comment });
    }
    if (/^\/api\/comments\/[^/]+$/.test(path) && method === 'DELETE') {
      const index = comments.findIndex((item) => item.id === path.split('/').at(-1));
      comments.splice(index, 1);
      history.push({ id: `history-${history.length + 1}`, actor_name: 'Alex', action: 'comment_deleted', field: 'comment', before_value: null, after_value: null, created_at: new Date().toISOString() });
      return send(200, { ok: true });
    }
    if (path === `/api/tasks/${task.id}/history`) return send(200, { history });
    if (path === `/api/tasks/${task.id}/attachments` && method === 'GET') {
      attachmentRequests += 1;
      if (attachmentsErrorOnce && attachmentRequests === 1) return send(500, { error: 'Could not load attachments.' });
      return send(200, { attachments });
    }
    if (path === `/api/tasks/${task.id}/attachments` && method === 'POST') {
      const filename = request.postData()?.match(/filename="([^"]+)"/)?.[1] || `attachment-${attachments.length + 1}.txt`;
      const attachment = {
        id: `attachment-${attachments.length + 1}`,
        filename,
        content_type: 'text/plain',
        size_bytes: 12,
        uploaded_by_name: 'Alex',
        created_at: new Date().toISOString(),
      };
      attachments.push(attachment);
      return send(201, { attachment });
    }
    if (path === `/api/tasks/${task.id}/custom-fields` && method === 'GET') {
      customFieldRequests += 1;
      if (customFieldDelayMs) await new Promise((resolve) => setTimeout(resolve, customFieldDelayMs));
      if (customFieldsErrorOnce && customFieldRequests <= 2) return send(500, { error: 'Could not load custom fields.' });
      return send(200, { fields: taskCustomFields });
    }
    if (path === `/api/tasks/${task.id}/custom-fields/field-1` && method === 'PUT') {
      taskCustomFields[0].value = request.postDataJSON().value;
      return send(200, { field: taskCustomFields[0] });
    }
    if (path === '/api/tasks/activity') {
      return send(200, { activity: [{
        id: 'history-feed-1',
        task_id: task.id,
        project_id: 'project-1',
        project_key: 'OPS',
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
    if (path === `/api/tasks/${task.id}/subtasks` && method === 'GET') {
      subtaskRequests += 1;
      if (subtasksErrorOnce && subtaskRequests <= 2) return send(500, { error: 'Could not load task subtasks.' });
      return send(200, { subtasks });
    }
    if (path === `/api/tasks/${task.id}/subtasks` && method === 'POST') {
      const input = request.postDataJSON();
      const subtask = { id: `subtask-${subtasks.length + 1}`, parent: task.id, done: false, ...input };
      subtasks.push(subtask);
      return send(201, { subtask });
    }
    if (/^\/api\/tasks\/[^/]+\/subtasks\/[^/]+$/.test(path) && method === 'PATCH') {
      const subtask = subtasks.find((item) => item.id === path.split('/').at(-1));
      const changes = request.postDataJSON().data;
      Object.assign(subtask, changes);
      if (changes.status) subtask.done = changes.status === 'done';
      return send(200, { subtask });
    }
    if (/^\/api\/tasks\/[^/]+\/subtasks\/[^/]+$/.test(path) && method === 'DELETE') {
      const index = subtasks.findIndex((item) => item.id === path.split('/').at(-1));
      subtasks.splice(index, 1);
      return send(200, { ok: true });
    }
    if (path === `/api/tasks/${task.id}/relations` && method === 'GET') {
      const search = new URL(request.url()).searchParams.get('q');
      const candidates = search ? [{
        id: 'other-task',
        title: 'Other project task',
        number: 'OPS-2',
        projectKey: 'OPS',
        projectName: 'Another project',
      }] : [];
      return send(200, { relations, candidates });
    }
    if (path === `/api/tasks/${task.id}/relations` && method === 'POST') {
      const input = request.postDataJSON();
      relations.push({ id: 'relation-1', type: input.type, otherTaskId: input.relatedTaskId, otherTitle: 'Other project task', otherNumber: 'OPS-2', otherProjectKey: 'OPS' });
      return send(201, { relationId: 'relation-1' });
    }
    if (path === '/api/relations/relation-1' && method === 'DELETE') {
      relations.splice(0, relations.length);
      return send(200, { ok: true });
    }
    if (path === `/api/tasks/${task.id}/watch` && method === 'PUT') {
      watching = request.postDataJSON().watching;
      return send(200, { watching });
    }
    if (/^\/api\/tasks\/[^/]+\/position$/.test(path) && method === 'PUT') {
      const taskId = path.split('/').at(-2);
      const movingTask = tasks.find((item) => item.id === taskId);
      const input = request.postDataJSON();
      positionRequests.push({ taskId, ...input });
      if (movingTask) {
        movingTask.data.status = input.status;
        movingTask.data.boardOrder = input.beforeTaskId ? 0 : 1;
      }
      return send(200, { ok: true, status: input.status, boardOrder: movingTask?.data.boardOrder });
    }
    if (/^\/api\/tasks\/[^/]+\/labels$/.test(path) && method === 'PUT') return send(200, { ok: true });
    if (path === '/api/tasks' && method === 'POST') {
      const created = { id: `task-${tasks.length + 1}`, data: request.postDataJSON().data };
      tasks.push(created);
      return send(201, { id: created.id });
    }
    if (/^\/api\/tasks\/[^/]+$/.test(path) && method === 'PATCH') {
      const taskId = path.split('/').at(-1);
      const updatedTask = tasks.find((item) => item.id === taskId);
      if (updatedTask) Object.assign(updatedTask.data, request.postDataJSON().data);
      return send(200, { ok: true });
    }
    return send(404, { error: 'Not found.' });
  });
  return { positionRequests, tasks };
}

async function axeCheck(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = violations.filter((item) => ['serious', 'critical'].includes(item.impact));
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

for (const theme of ['light', 'dark']) {
  test(`task attachments support picker and drop upload with read-only viewer state in ${theme} theme`, async ({ page }) => {
    await page.addInitScript((initialTheme) => localStorage.setItem('cortex-theme', initialTheme), theme);
    await mockTaskApi(page, { attachmentsErrorOnce: true });
    await page.goto('/?task=task-1');

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Attachments' })).toBeVisible();
    await expect(dialog.getByRole('alert')).toContainText('Could not load attachments.');
    await dialog.getByRole('button', { name: 'Retry' }).click();
    await expect(dialog.getByText('No files attached.')).toBeVisible();
    await dialog.locator('#attachment-picker-task-1').setInputFiles({
      name: 'picker.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('picker file'),
    });
    await expect(dialog.getByRole('link', { name: 'picker.txt' })).toBeVisible();

    await dialog.getByText('Drop files here or choose files. Maximum 10 MB each.').evaluate((element) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['drop file'], 'dropped.txt', { type: 'text/plain' }));
      element.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    });
    await expect(dialog.getByRole('link', { name: 'dropped.txt' })).toBeVisible();
    await axeCheck(page);

    const viewerPage = await page.context().newPage();
    await mockTaskApi(viewerPage, {
      role: 'viewer',
      initialAttachments: [{
        id: 'viewer-attachment',
        filename: 'shared.png',
        content_type: 'image/png',
        size_bytes: 4096,
        uploaded_by_name: 'Alex',
        created_at: new Date().toISOString(),
      }],
    });
    await viewerPage.goto('/?task=task-1');
    const viewerDialog = viewerPage.getByRole('dialog');
    await expect(viewerDialog.getByRole('heading', { name: 'Attachments' })).toBeVisible();
    await expect(viewerDialog.locator('input[type="file"]')).toHaveCount(0);
    await expect(viewerDialog.getByRole('link', { name: 'shared.png' })).toHaveAttribute('href', '/api/attachments/viewer-attachment?workspaceId=workspace-1');
    await expect(viewerDialog.getByRole('link', { name: 'Preview' })).toHaveAttribute('target', '_blank');
    await axeCheck(viewerPage);
  });

  test(`task panel markdown, comments, and controls work without serious axe findings in ${theme} theme`, async ({ page }) => {
    await page.addInitScript((initialTheme) => localStorage.setItem('cortex-theme', initialTheme), theme);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await mockTaskApi(page);
    await page.goto('/?task=task-1');

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Priority')).toHaveValue('urgent');
    await expect(dialog.getByRole('combobox', { name: 'Assignee', exact: true })).toHaveValue('user-2');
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

  test(`comment mentions autocomplete and authors can edit or delete comments in ${theme} theme`, async ({ page }) => {
    await page.addInitScript((initialTheme) => localStorage.setItem('cortex-theme', initialTheme), theme);
    await mockTaskApi(page);
    await page.goto('/?task=task-1');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('No comments yet.')).toBeVisible();

    await dialog.locator('#task-comment').fill('Please review @Jo');
    await dialog.getByRole('listbox', { name: 'Mention suggestions' }).getByRole('option', { name: 'Jordan' }).click();
    await expect(dialog.locator('#task-comment')).toHaveValue('Please review @Jordan ');
    await dialog.getByRole('button', { name: 'Post comment' }).click();
    const comment = dialog.getByTestId('task-comment-comment-1');
    await expect(comment).toBeVisible();
    await comment.getByRole('button', { name: 'Edit comment' }).click();
    await dialog.getByRole('textbox', { name: 'Edit comment' }).fill('Edited mention: @Jordan.');
    await dialog.getByRole('button', { name: 'Save comment' }).click();
    await expect(comment).toContainText('(Edited)');
    await expect(comment.getByText('Edited mention: @Jordan.', { exact: true })).toBeVisible();
    await axeCheck(page);

    page.once('dialog', (confirmation) => confirmation.accept());
    await comment.getByRole('button', { name: 'Delete comment' }).click();
    await expect(dialog.getByText('No comments yet.')).toBeVisible();
    await axeCheck(page);
  });

  test(`custom task fields can be saved without serious axe findings in ${theme} theme`, async ({ page }) => {
    await page.addInitScript((initialTheme) => localStorage.setItem('cortex-theme', initialTheme), theme);
    await mockTaskApi(page, {
      customFields: [{
        id: 'field-1',
        name: 'Release stage',
        type: 'choice',
        choices: ['Open', 'Closed'],
        value: 'Open',
      }],
    });
    await page.goto('/?task=task-1');
    const dialog = page.getByRole('dialog');
    const fieldPanel = dialog.locator('section[aria-labelledby^="custom-fields-title"]');
    await expect(fieldPanel.getByLabel('Release stage')).toHaveValue('Open');
    await fieldPanel.getByLabel('Release stage').selectOption('Closed');
    await fieldPanel.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(fieldPanel.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await axeCheck(page);
  });
}

test('viewer can read a task but sees disabled editing and comment permission controls', async ({ page }) => {
  await mockTaskApi(page, { role: 'viewer' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Show all dates' }).click();
  await page.getByText('Review task fields').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Task name')).toBeDisabled();
  await expect(dialog.getByRole('combobox', { name: 'Assignee', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
  await expect(dialog.getByLabel('Add a comment')).toHaveCount(0);
  await expect(dialog.getByText('Your workspace role allows read-only task access.', { exact: true }).first()).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Add relation' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Watch task' })).toBeEnabled();
  await axeCheck(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('viewer custom task fields are read-only and loading errors can be retried', async ({ page }) => {
  await mockTaskApi(page, {
    role: 'viewer',
    customFields: [{
      id: 'field-1',
      name: 'Release stage',
      type: 'choice',
      choices: ['Open', 'Closed'],
      value: 'Open',
    }],
    customFieldsErrorOnce: true,
  });
  await page.goto('/?task=task-1');
  const dialog = page.getByRole('dialog');
  const fieldPanel = dialog.locator('section[aria-labelledby^="custom-fields-title"]');
  await expect(fieldPanel.getByRole('alert')).toContainText('Could not load custom fields.');
  await fieldPanel.getByRole('button', { name: 'Retry' }).click();
  await expect(fieldPanel.getByLabel('Release stage')).toBeDisabled();
  await expect(fieldPanel.getByText('Your workspace role allows read-only task access.')).toBeVisible();
  await expect(fieldPanel.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await axeCheck(page);
});

test('task custom fields show loading and empty states', async ({ page }) => {
  await mockTaskApi(page, { customFieldDelayMs: 300 });
  await page.goto('/?task=task-1');
  const fieldPanel = page.getByRole('dialog').locator('section[aria-labelledby^="custom-fields-title"]');
  await expect(fieldPanel.getByText('Loading custom fields…')).toBeVisible();
  await expect(fieldPanel.getByText('No custom fields defined for this project.')).toBeVisible();
});

test('task panel exposes API errors rather than presenting empty comments as success', async ({ page }) => {
  await mockTaskApi(page, { commentsError: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'Show all dates' }).click();
  await page.getByText('Review task fields').click();
  await expect(page.getByRole('alert')).toContainText('Could not load task comments.');
});

test('task subtasks have status, assignee, rollup progress, and workspace relations', async ({ page }) => {
  await mockTaskApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Show all dates' }).click();
  await page.getByText('Review task fields').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');

  await dialog.getByLabel('New subtask').fill('Prepare review');
  await dialog.getByLabel('Subtask assignee').selectOption('user-2');
  await dialog.getByRole('button', { name: 'Add subtask' }).click();
  await expect(dialog.getByLabel('Status for Prepare review')).toHaveValue('todo');
  await expect(dialog.getByLabel('Assignee for Prepare review')).toHaveValue('user-2');
  await dialog.getByLabel('Status for Prepare review').selectOption('done');
  await expect(dialog.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');

  await dialog.getByLabel('Relation type').selectOption('blocks');
  await dialog.getByLabel('Find a task in this workspace').fill('Other');
  const candidate = dialog.getByRole('option', { name: /Other project task/ });
  await expect(candidate).toBeVisible();
  await candidate.click();
  await dialog.getByRole('button', { name: 'Add relation' }).click();
  await expect(dialog.getByText('Other project task')).toBeVisible();
  await expect(dialog.locator('li').getByText('Blocks', { exact: true })).toBeVisible();
  await axeCheck(page);
});

test('task relationship load errors are visible and retryable', async ({ page }) => {
  await mockTaskApi(page, { subtasksErrorOnce: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'Show all dates' }).click();
  await page.getByText('Review task fields').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('Could not load task subtasks.');
  await axeCheck(page);
  await dialog.getByRole('button', { name: 'Retry' }).click();
  await expect(dialog.getByText('No subtasks yet.')).toBeVisible();
  await expect(dialog.getByText('No relations yet.')).toBeVisible();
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

test('list groups, selects, edits assignees, and renders tasks in 100-row windows', async ({ page }) => {
  const { tasks } = await mockTaskApi(page, { taskCount: 101 });
  await page.goto('/');
  await page.getByRole('button', { name: 'All days' }).click();

  for (const [group, label] of [
    ['assignee', 'Assignee: Alex (101)'],
    ['priority', 'Priority: Urgent (101)'],
    ['label', 'Label: Review (101)'],
  ]) {
    await page.getByLabel('Group tasks by').selectOption(group);
    await expect(page.getByRole('button', { name: label })).toBeVisible();
  }
  await page.getByLabel('Group tasks by').selectOption('');
  await page.getByLabel('Group tasks by').selectOption('status');
  await expect(page.getByRole('button', { name: /Status:.*101/ })).toBeVisible();
  await page.getByLabel('Select all visible tasks').check();
  await expect(page.getByRole('status').filter({ hasText: '100 selected' })).toBeVisible();
  await expect(page.locator('tbody tr').filter({ has: page.locator('input[type="checkbox"]') })).toHaveCount(100);

  await page.getByLabel('Assignee for Review task fields', { exact: true }).selectOption('user-1');
  await expect.poll(() => tasks[0].data.assigneeId).toBe('user-1');
  await expect.poll(() => tasks[0].data.owner).toBe('Alex');

  await page.getByRole('button', { name: 'Load 100 more tasks' }).click();
  await expect(page.locator('tbody tr').filter({ has: page.locator('input[type="checkbox"]') })).toHaveCount(101);
  await page.getByRole('button', { name: /Status:.*101/ }).click();
  await expect(page.locator('tbody tr').filter({ has: page.locator('input[type="checkbox"]') })).toHaveCount(0);
  await page.getByLabel('Group tasks by').selectOption('');
  await page.getByLabel('Status for Review task fields', { exact: true }).selectOption('doing');
  await expect.poll(() => tasks[0].data.status).toBe('doing');
  await axeCheck(page);
});

test('a 10,000-task tracker renders its first 100 rows in under one second', async ({ page }) => {
  await mockTaskApi(page, { taskCount: 10000 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: /All workstreams 10000/ })).toBeVisible();
  const started = await page.evaluate(() => performance.now());
  await page.getByRole('button', { name: 'All days' }).click();
  await expect(page.getByText('10000 of 10000 shown')).toBeVisible();
  await expect(page.locator('tbody tr').filter({ has: page.locator('input[type="checkbox"]') })).toHaveCount(100);
  const elapsed = await page.evaluate((start) => performance.now() - start, started);
  expect(elapsed).toBeLessThan(1000);
});

test('board keyboard moves persist status and announce the change', async ({ page }) => {
  const { positionRequests, tasks } = await mockTaskApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'All days' }).click();
  await page.getByRole('tab', { name: 'Board' }).click();
  const card = page.locator('article').filter({ hasText: 'Review task fields' });
  await card.focus();
  await page.keyboard.press('Shift+ArrowRight');

  await expect(page.locator('[aria-live="polite"]')).toContainText('moved to In progress');
  await expect.poll(() => tasks[0].data.status).toBe('doing');
  expect(positionRequests).toEqual([{ taskId: 'task-1', status: 'doing', beforeTaskId: null }]);
  await axeCheck(page);
});

test('board cards can be dragged to an exact position within their status column', async ({ page }) => {
  const { positionRequests } = await mockTaskApi(page, { taskCount: 2 });
  await page.goto('/');
  await page.getByRole('button', { name: 'All days' }).click();
  await page.getByRole('tab', { name: 'Board' }).click();
  const cards = page.locator('article');
  await expect(cards).toHaveCount(2);
  await cards.nth(1).dragTo(cards.nth(0));
  await expect.poll(() => positionRequests.length).toBe(1);
  expect(positionRequests[0]).toEqual({
    taskId: 'task-2',
    status: 'todo',
    beforeTaskId: 'task-1',
  });
  await axeCheck(page);
});

test('board cards can be dragged between status columns', async ({ page }) => {
  const { positionRequests, tasks } = await mockTaskApi(page, { taskCount: 2 });
  tasks[1].data.status = 'doing';
  await page.goto('/');
  await page.getByRole('button', { name: 'All days' }).click();
  await page.getByRole('tab', { name: 'Board' }).click();
  const sourceCard = page.locator('article').filter({ hasText: 'Review task fields' }).first();
  const destinationColumn = page.getByRole('region', { name: 'In progress tasks' });
  await sourceCard.dragTo(destinationColumn);
  await expect.poll(() => positionRequests.length).toBe(1);
  expect(positionRequests[0]).toEqual({
    taskId: 'task-1',
    status: 'doing',
    beforeTaskId: 'task-2',
  });
  await axeCheck(page);
});
