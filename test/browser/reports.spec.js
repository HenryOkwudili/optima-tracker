'use strict';
const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

const configuration = {
  widgets: ['summary', 'status', 'assignee', 'priority', 'time'],
  filters: { status: 'all', priority: 'all', assigneeId: 'all', dueFrom: '', dueTo: '' },
};

const reportData = {
  summary: { myOpen: 2, dueToday: 1, overdue: 1, doneThisWeek: 1, unassignedOpen: 1 },
  projects: [{ id: 'project-1', key: 'OPS', name: 'Operations', total: 4, completed: 1, percent: 25 }],
  workload: [{ userId: 'user-1', displayName: 'Alex', openTasks: 2 }, { userId: 'user-2', displayName: 'Jordan', openTasks: 1 }],
  members: [
    { id: 'user-1', displayName: 'Alex', role: 'owner' },
    { id: 'user-2', displayName: 'Jordan', role: 'member' },
  ],
  taskMetrics: [
    { id: 'task-1', projectId: 'project-1', status: 'todo', priority: 'high', assigneeIds: ['user-1'], day: '2026-12-05', doneAt: null, createdAt: '2026-12-01T10:00:00.000Z' },
    { id: 'task-2', projectId: 'project-1', status: 'doing', priority: 'urgent', assigneeIds: ['user-2'], day: '2026-12-06', doneAt: null, createdAt: '2026-12-02T10:00:00.000Z' },
    { id: 'task-3', projectId: 'project-1', status: 'done', priority: 'urgent', assigneeIds: ['user-1'], day: '2026-12-04', doneAt: 1796200000000, createdAt: '2026-12-03T10:00:00.000Z' },
    { id: 'task-4', projectId: 'project-1', status: 'todo', priority: 'low', assigneeIds: [], day: '', doneAt: null, createdAt: '2026-12-04T10:00:00.000Z' },
  ],
  activity: [{
    id: 'activity-1',
    task_id: 'task-2',
    project_id: 'project-1',
    project_key: 'OPS',
    task_title: 'Prepare weekly report',
    actor_name: 'Jordan',
    action: 'updated',
    field: 'status',
    created_at: '2026-12-02T10:00:00.000Z',
  }],
  today: '2026-12-05',
};

async function mockReportsApi(page, {
  role = 'owner',
  initialDashboards = [],
  reportsStatus = 200,
  reportsErrorOnce = false,
} = {}) {
  let dashboards = structuredClone(initialDashboards);
  let reportsRequests = 0;
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const send = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/api/auth/status') return send(200, { setupRequired: false });
    if (path === '/api/auth/me') return send(200, { user: { id: 'user-1', email: 'alex@example.com', displayName: 'Alex' } });
    if (path === '/api/workspaces') return send(200, { workspaces: [{ id: 'workspace-1', name: 'Operations', role, timezone: 'Africa/Lagos' }] });
    if (path === '/api/workspaces/workspace-1/members') return send(200, { members: reportData.members });
    if (path === '/api/workspaces/workspace-1/projects') {
      return send(200, { projects: [{ id: 'project-1', name: 'Operations', key: 'OPS', isLegacyDefault: true }] });
    }
    if (path === '/api/workspaces/workspace-1/projects/project-1') return send(200, { project: { labels: [] } });
    if (path === '/api/sync') return send(200, { rev: 1, tasks: [], subtasks: [], workstreams: [], owners: [], assignees: [] });
    if (path === '/api/me/notifications') return send(200, { notifications: [], unreadCount: 0 });
    if (path === '/api/workspaces/workspace-1/reports') {
      reportsRequests += 1;
      if (reportsErrorOnce && reportsRequests === 1) return send(500, { error: 'Reports are temporarily unavailable.' });
      if (reportsStatus !== 200) return send(reportsStatus, { error: 'Reports are restricted.' });
      return send(200, reportData);
    }
    if (path === '/api/workspaces/workspace-1/dashboards' && method === 'GET') return send(200, { dashboards });
    if (path === '/api/workspaces/workspace-1/dashboards' && method === 'POST') {
      const input = request.postDataJSON();
      const dashboard = {
        id: `dashboard-${dashboards.length + 1}`,
        name: input.name,
        isShared: input.isShared,
        ownerId: 'user-1',
        ownerName: 'Alex',
        configuration: input.configuration,
        canEdit: role !== 'viewer',
      };
      dashboards.push(dashboard);
      return send(201, { dashboard });
    }
    if (path.startsWith('/api/workspaces/workspace-1/dashboards/') && method === 'PATCH') {
      const id = path.split('/').at(-1);
      const dashboard = dashboards.find((item) => item.id === id);
      if (!dashboard || role === 'viewer') return send(403, { error: 'Dashboard editing is denied.' });
      const input = request.postDataJSON();
      Object.assign(dashboard, { name: input.name, isShared: input.isShared, configuration: input.configuration });
      return send(200, { dashboard });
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
  test(`home reports and shared custom dashboards work in ${theme} theme`, async ({ page }) => {
    await page.addInitScript((initialTheme) => localStorage.setItem('cortex-theme', initialTheme), theme);
    await mockReportsApi(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Dashboards' }).click();

    await expect(page.getByRole('heading', { name: 'My open' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'My work summary' })).toContainText('2');
    await expect(page.getByRole('region', { name: 'Project progress' })).toContainText('1/4 · 25%');
    await expect(page.getByRole('region', { name: 'Team workload' })).toContainText('Alex');
    await expect(page.getByRole('region', { name: 'Recent activity' })).toContainText('Prepare weekly report');
    await axeCheck(page);

    await page.getByRole('button', { name: 'Create dashboard' }).click();
    await page.getByLabel('Dashboard name').fill('Sprint lens');
    await page.getByLabel('By assignee').check();
    await page.getByLabel('By priority').check();
    await page.getByLabel('Due over time').check();
    await page.getByLabel('Dashboard status filter').selectOption('doing');
    await page.getByLabel('Dashboard priority filter').selectOption('urgent');
    await page.getByLabel('Dashboard assignee filter').selectOption('user-2');
    await page.getByLabel('Dashboard due from').fill('2026-12-01');
    await page.getByLabel('Dashboard due through').fill('2026-12-31');
    await page.getByLabel('Share read-only with this workspace').check();
    await page.getByRole('button', { name: 'Save dashboard' }).click();

    await expect(page.getByRole('heading', { name: 'Sprint lens' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Task counts' })).toContainText('1');
    await expect(page.getByRole('region', { name: 'Tasks by status' })).toContainText('In progress');
    await expect(page.getByRole('region', { name: 'Tasks by assignee' })).toContainText('Jordan');
    await expect(page.getByRole('region', { name: 'Tasks by priority' })).toContainText('Urgent');
    await expect(page.getByRole('region', { name: 'Tasks due over time' })).toContainText('2026-12-06');
    await expect(page.getByText('Shared read-only · Alex')).toBeVisible();
    await axeCheck(page);

    const viewerPage = await page.context().newPage();
    await viewerPage.addInitScript((initialTheme) => localStorage.setItem('cortex-theme', initialTheme), theme);
    await mockReportsApi(viewerPage, {
      role: 'viewer',
      initialDashboards: [{
        id: 'shared-dashboard',
        name: 'Shared overview',
        isShared: true,
        ownerId: 'user-2',
        ownerName: 'Jordan',
        configuration,
        canEdit: false,
      }],
    });
    await viewerPage.goto('/');
    await viewerPage.getByRole('button', { name: 'Dashboards' }).click();
    await viewerPage.getByLabel('Choose dashboard').selectOption('shared-dashboard');
    await expect(viewerPage.getByRole('heading', { name: 'Shared overview' })).toBeVisible();
    await expect(viewerPage.getByText('This dashboard is shared read-only.')).toBeVisible();
    await expect(viewerPage.getByRole('button', { name: 'Create dashboard' })).toHaveCount(0);
    await expect(viewerPage.getByRole('button', { name: 'Edit dashboard' })).toHaveCount(0);
    await axeCheck(viewerPage);
  });

  test(`reports loading failures are retryable in ${theme} theme`, async ({ page }) => {
    await page.addInitScript((initialTheme) => localStorage.setItem('cortex-theme', initialTheme), theme);
    await mockReportsApi(page, { reportsErrorOnce: true });
    await page.goto('/');
    await page.getByRole('button', { name: 'Dashboards' }).click();
    await expect(page.getByRole('alert')).toContainText('Reports are temporarily unavailable.');
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByRole('region', { name: 'My work summary' })).toBeVisible();
  });

  test(`reports permission denials are explicit in ${theme} theme`, async ({ page }) => {
    await page.addInitScript((initialTheme) => localStorage.setItem('cortex-theme', initialTheme), theme);
    await mockReportsApi(page, { reportsStatus: 403 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Dashboards' }).click();
    await expect(page.getByRole('alert')).toContainText('You do not have permission to view reports in this workspace.');
    await expect(page.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  });
}
