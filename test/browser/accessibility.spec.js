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

function localDay(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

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

async function mockApi(page, {
  setupRequired = false,
  signedIn = true,
  customFields = [],
  syncTasks = [taskFixture],
  myTasks = [],
  inboxReminders = [],
  mentionNotifications = [],
  myTasksStatus = 200,
  inboxStatus = 200,
  notificationsStatus = 200,
  myTasksDelay = 0,
  inboxDelay = 0,
} = {}) {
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
        tasks: syncTasks,
        subtasks: [],
        workstreams: ['Operations'],
        owners: ['Alex'],
        assignees: [],
        customFields,
      };
    } else if (path === '/api/me/tasks') {
      if (myTasksDelay) await new Promise((resolve) => setTimeout(resolve, myTasksDelay));
      response = myTasksStatus === 200
        ? { status: 200, body: { tasks: myTasks, groups: ['overdue', 'today', 'upcoming', 'no-date', 'done-this-week'] } }
        : { status: myTasksStatus, body: { error: 'Your tasks are unavailable.' } };
    } else if (path === '/api/me/inbox') {
      if (inboxDelay) await new Promise((resolve) => setTimeout(resolve, inboxDelay));
      response = inboxStatus === 200
        ? { status: 200, body: { reminders: inboxReminders } }
        : { status: inboxStatus, body: { error: 'Inbox is unavailable.' } };
    } else if (path === '/api/me/notifications') {
      response = notificationsStatus === 200
        ? {
          status: 200,
          body: {
            notifications: mentionNotifications,
            unreadCount: mentionNotifications.filter((item) => !item.read_at).length,
          },
        }
        : { status: notificationsStatus, body: { error: 'Notifications are unavailable.' } };
    } else if (path === '/api/me/notifications/read-all' && route.request().method() === 'POST') {
      for (const notification of mentionNotifications) notification.read_at ||= new Date().toISOString();
      response.body = { readCount: mentionNotifications.length, unreadCount: 0 };
    } else if (/^\/api\/me\/notifications\/[^/]+\/read$/.test(path) && route.request().method() === 'PATCH') {
      const notificationId = path.split('/').at(-2);
      const notification = mentionNotifications.find((item) => item.id === notificationId);
      if (notification) notification.read_at ||= new Date().toISOString();
      response.body = { notificationId, unreadCount: mentionNotifications.filter((item) => !item.read_at).length };
    } else if (/^\/api\/tasks\/[^/]+\/position$/.test(path) && route.request().method() === 'PUT') {
      const taskId = path.split('/').at(-2);
      const status = route.request().postDataJSON().status;
      const task = myTasks.find((item) => item.id === taskId);
      if (task) {
        task.status = status;
        task.group = status === 'done' ? 'done-this-week' : 'today';
      }
      response.body = { ok: true, status };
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
    customFields: [],
    nextTaskNumber: 1,
  };
}

async function mockProjectApi(page, {
  role = 'owner',
  availableWorkspaces,
  projects = [],
  projectListStatus = 200,
  listDelay = 0,
  customFieldWriteStatus = 201,
  sprintListStatus = 200,
  sprintListDelay = 0,
  initialTasks = [],
  initialSprints = [],
  taskSearchStatus = 200,
  activityItems = [],
  activityStatus = 200,
  updateTaskAfterPoll = false,
  integrationFailures = 0,
  automationFailures = 0,
  auditFailures = 0,
  passwordChangeFailures = 0,
} = {}) {
  let project = projects[0] ? structuredClone(projects[0]) : null;
  const projectList = projects.map((item) => structuredClone(item));
  const tasks = structuredClone(initialTasks);
  const sprints = structuredClone(initialSprints);
  let projectTaskListRequests = 0;
  const customFields = project?.customFields || [];
  const fieldViews = [];
  const imports = [];
  const apiTokens = [];
  const createdTokens = [];
  const webhooks = [];
  const automationRules = [];
  const auditEntries = [{
    id: 'audit-1',
    actor_name: 'Alex',
    action: 'change_role',
    target_type: 'member',
    target_id: 'member-1',
    ip_address: '127.0.0.1',
    result: 'success',
    created_at: '2026-03-10T12:00:00.000Z',
  }];
  const auditRequests = [];
  const passwordChanges = [];
  let remainingIntegrationFailures = integrationFailures;
  let remainingAutomationFailures = automationFailures;
  let remainingAuditFailures = auditFailures;
  let remainingPasswordChangeFailures = passwordChangeFailures;
  const members = [{ id: 'user-1', displayName: 'Alex', email: 'alex@example.com', role }];
  const workspace = { id: 'workspace-1', name: 'Operations workspace', timezone: 'Africa/Lagos', role };
  const workspaceList = availableWorkspaces || [workspace];
  const deletedWorkspaces = [];
  const invitations = [];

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
    if (requestPath === '/api/auth/password/change' && method === 'POST') {
      passwordChanges.push(route.request().postDataJSON());
      if (remainingPasswordChangeFailures > 0) {
        remainingPasswordChangeFailures -= 1;
        return send(401, { error: 'The current password is incorrect.' });
      }
      return send(200, { ok: true });
    }
    if (requestPath === '/api/workspaces' && method === 'GET') return send(200, { workspaces: workspaceList, deletedWorkspaces });
    const workspaceMembersPath = /^\/api\/workspaces\/([^/]+)\/members$/.exec(requestPath);
    if (workspaceMembersPath && method === 'GET') {
      return send(200, { members: workspaceMembersPath[1] === 'workspace-1' ? members : [] });
    }
    const invitationsPath = /^\/api\/workspaces\/([^/]+)\/invitations$/.exec(requestPath);
    if (invitationsPath && method === 'GET') return send(200, { invitations });
    if (invitationsPath && method === 'POST') {
      const input = route.request().postDataJSON();
      const invitation = {
        id: `invitation-${invitations.length + 1}`,
        email: input.email,
        role: input.role,
        expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
        emailSent: false,
        invitationUrl: 'https://tracker.example.test/?invite=one-time-token',
      };
      invitations.unshift(invitation);
      return send(201, { invitation });
    }
    if (/^\/api\/workspaces\/[^/]+\/invitations\/[^/]+$/.test(requestPath) && method === 'DELETE') {
      const invitationId = requestPath.split('/').at(-1);
      const index = invitations.findIndex((item) => item.id === invitationId);
      if (index >= 0) invitations.splice(index, 1);
      return send(200, { ok: true });
    }
    if (/^\/api\/workspaces\/[^/]+\/settings$/.test(requestPath) && method === 'PATCH') {
      Object.assign(workspace, route.request().postDataJSON());
      return send(200, { workspace });
    }
    if (requestPath === '/api/workspaces' && method === 'POST') {
      const input = route.request().postDataJSON();
      const created = { id: `workspace-${workspaceList.length + 1}`, name: input.name, timezone: 'Africa/Lagos', role: 'owner' };
      workspaceList.push(created);
      return send(201, { workspace: created });
    }
    if (/^\/api\/workspaces\/[^/]+\/members\/[^/]+$/.test(requestPath) && method === 'PATCH') {
      const memberId = requestPath.split('/').at(-1);
      const member = members.find((item) => item.id === memberId);
      if (member) Object.assign(member, route.request().postDataJSON());
      return send(200, { ok: true });
    }
    if (/^\/api\/workspaces\/[^/]+\/members\/[^/]+$/.test(requestPath) && method === 'DELETE') {
      const memberId = requestPath.split('/').at(-1);
      const index = members.findIndex((item) => item.id === memberId);
      if (index >= 0) members.splice(index, 1);
      return send(200, { ok: true });
    }
    if (requestPath === '/api/workspaces/workspace-1/projects' && method === 'GET') {
      if (listDelay) await new Promise((resolve) => setTimeout(resolve, listDelay));
      if (projectListStatus !== 200) return send(projectListStatus, { error: 'You do not have permission to view these projects.' });
      return send(200, { projects: projectList });
    }
    if (/^\/api\/workspaces\/[^/]+\/projects$/.test(requestPath) && method === 'GET') {
      return send(200, { projects: [] });
    }
    if (requestPath === '/api/workspaces/workspace-1/audit-log' && method === 'GET') {
      auditRequests.push(url.toString());
      if (remainingAuditFailures > 0) {
        remainingAuditFailures -= 1;
        return send(503, { error: 'The audit log is unavailable.' });
      }
      const action = url.searchParams.get('action') || '';
      return send(200, { entries: auditEntries.filter((entry) => entry.action.includes(action)), retentionMonthsMinimum: 12 });
    }
    if (requestPath === '/api/workspaces/workspace-1/audit-log/export.csv' && method === 'GET') {
      return route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body: 'Actor,Action\r\nAlex,change_role\r\n' });
    }
    if (requestPath === '/api/me/notifications') return send(200, { notifications: [], unreadCount: 0 });
    if (requestPath === '/api/tasks/activity') {
      if (activityStatus !== 200) return send(activityStatus, { error: 'Activity is unavailable.' });
      const selectedProjectId = url.searchParams.get('projectId');
      return send(200, { activity: selectedProjectId ? activityItems.filter((item) => item.project_id === selectedProjectId) : activityItems });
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
        customFields,
      };
      projectList.push(project);
      return send(201, { project });
    }

    const projectRoot = '/api/workspaces/workspace-1/projects/project-1';
    if (requestPath === projectRoot && method === 'GET') return send(200, { project });
    if (requestPath === `${projectRoot}/exports` && method === 'POST') {
      if (!['member', 'admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to export project tasks.' });
      return send(201, { ok: true });
    }
    if (requestPath === '/api/workspaces/workspace-1/api-tokens' && method === 'GET') {
      if (remainingIntegrationFailures > 0) {
        remainingIntegrationFailures -= 1;
        return send(503, { error: 'Workspace integrations are unavailable.' });
      }
      return send(200, { tokens: apiTokens });
    }
    if (requestPath === '/api/workspaces/workspace-1/api-tokens' && method === 'POST') {
      const input = route.request().postDataJSON();
      createdTokens.push(input);
      const token = {
        id: 'api-token-1',
        name: input.name,
        kind: input.kind,
        scopes: input.scopes,
        projectIds: input.projectIds,
        revokedAt: null,
      };
      apiTokens.push(token);
      return send(201, { token: 'ctx_test-secret-once', apiToken: token });
    }
    if (requestPath === '/api/workspaces/workspace-1/webhooks' && method === 'GET') return send(200, { endpoints: webhooks });
    if (requestPath === '/api/workspaces/workspace-1/webhooks' && method === 'POST') {
      const input = route.request().postDataJSON();
      const endpoint = { id: 'webhook-1', ...input, active: true };
      webhooks.push(endpoint);
      return send(201, { endpoint, secret: 'webhook-secret-once' });
    }
    if (requestPath === `${projectRoot}/automation-rules` && method === 'GET') {
      if (remainingAutomationFailures > 0) {
        remainingAutomationFailures -= 1;
        return send(503, { error: 'Automation rules are unavailable.' });
      }
      return send(200, { rules: automationRules });
    }
    if (requestPath === `${projectRoot}/automation-rules` && method === 'POST') {
      if (!['admin', 'owner'].includes(role)) return send(403, { error: 'Automation rule changes are limited to workspace Admins and Owners.' });
      const input = route.request().postDataJSON();
      const rule = { id: `rule-${automationRules.length + 1}`, ...input, trigger_event: input.triggerEvent, enabled: true, runs: [] };
      automationRules.push(rule);
      return send(201, { rule });
    }
    if (requestPath === `${projectRoot}/automation-rules/test` && method === 'POST') {
      if (!['admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to test automation rules.' });
      const input = route.request().postDataJSON();
      const field = input.action.type === 'set_status' ? 'status' : input.action.type === 'set_priority' ? 'priority' : 'due';
      return send(200, { matched: true, wouldDo: { field, value: input.action.value } });
    }
    if (/^\/api\/workspaces\/workspace-1\/projects\/project-1\/automation-rules\/[^/]+$/.test(requestPath) && method === 'PATCH') {
      if (!['admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to update automation rules.' });
      const rule = automationRules.find((item) => item.id === requestPath.split('/').at(-1));
      if (!rule) return send(404, { error: 'That automation rule was not found.' });
      Object.assign(rule, route.request().postDataJSON());
      return send(200, { rule });
    }
    if (requestPath === `${projectRoot}/imports` && method === 'GET') return send(200, { imports });
    if (requestPath === `${projectRoot}/imports/preview` && method === 'POST') {
      if (!['member', 'admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to import CSV files.' });
      return send(200, {
        headers: ['Title', 'Status', 'Notes'],
        rows: [{ Title: 'Imported task', Status: 'To do', Notes: 'Imported note' }],
        values: { Title: ['Imported task'], Status: ['To do'], Notes: ['Imported note'] },
        rowCount: 1,
        mapping: { columns: { Title: 'title', Status: 'status', Notes: 'note' }, statusMap: {} },
      });
    }
    if (requestPath === `${projectRoot}/imports/dry-run` && method === 'POST') {
      if (!['member', 'admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to import CSV files.' });
      return send(200, { created: 1, failed: 0, skipped: 0, errors: [] });
    }
    if (requestPath === `${projectRoot}/imports` && method === 'POST') {
      const imported = {
        id: 'import-1',
        state: 'queued',
        sourceName: 'tasks.csv',
        totalRows: 1,
        processedRows: 0,
        progress: 0,
        createdCount: 0,
        failedCount: 0,
        skippedCount: 0,
        createdBy: 'user-1',
      };
      imports.unshift(imported);
      return send(202, { import: imported });
    }
    if (requestPath === `${projectRoot}/imports/import-1` && method === 'GET') {
      Object.assign(imports[0], { state: 'completed', progress: 100, processedRows: 1, createdCount: 1 });
      return send(200, { import: imports[0] });
    }
    if (requestPath === `${projectRoot}/field-views` && method === 'GET') return send(200, { views: fieldViews });
    if (requestPath === `${projectRoot}/field-views` && method === 'POST') {
      const input = route.request().postDataJSON();
      const view = { id: `field-view-${fieldViews.length + 1}`, ...input };
      fieldViews.push(view);
      return send(201, { view });
    }
    if (requestPath === `${projectRoot}/sprints` && method === 'GET') {
      if (sprintListDelay) await new Promise((resolve) => setTimeout(resolve, sprintListDelay));
      if (sprintListStatus !== 200) return send(sprintListStatus, { error: 'You do not have permission to view this backlog.' });
      return send(200, { sprints });
    }
    if (requestPath === `${projectRoot}/sprints` && method === 'POST') {
      if (!['member', 'admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to create a sprint.' });
      const sprint = { id: `sprint-${sprints.length + 1}`, ...route.request().postDataJSON(), state: 'planned' };
      sprints.push(sprint);
      return send(201, { sprint });
    }
    if (/^\/api\/workspaces\/workspace-1\/projects\/project-1\/sprints\/[^/]+$/.test(requestPath)) {
      if (!['member', 'admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to manage sprints.' });
      const sprintId = requestPath.split('/').at(-1);
      const index = sprints.findIndex((sprint) => sprint.id === sprintId);
      if (index < 0) return send(404, { error: 'That sprint was not found.' });
      if (method === 'PATCH') {
        if (sprints[index].state === 'completed') return send(409, { error: 'Completed sprints are read-only.' });
        Object.assign(sprints[index], route.request().postDataJSON());
        return send(200, { sprint: sprints[index] });
      }
      if (method === 'DELETE') {
        if (sprints[index].state !== 'planned') return send(409, { error: 'Only planned sprints can be deleted.' });
        for (const task of tasks) if (task.sprintId === sprintId) task.sprintId = null;
        sprints.splice(index, 1);
        return send(200, { ok: true });
      }
    }
    if (/^\/api\/workspaces\/workspace-1\/projects\/project-1\/sprints\/[^/]+\/start$/.test(requestPath) && method === 'POST') {
      if (!['member', 'admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to start sprints.' });
      const sprint = sprints.find((item) => item.id === requestPath.split('/').at(-2));
      if (!sprint) return send(404, { error: 'That sprint was not found.' });
      if (sprints.some((item) => item.state === 'active')) return send(409, { error: 'Only one sprint can be active per project.' });
      if (sprint.state !== 'planned') return send(409, { error: 'Only planned sprints can be started.' });
      sprint.state = 'active';
      sprint.startDate ||= '2026-03-10';
      sprint.endDate ||= '2026-03-24';
      return send(200, { sprint });
    }
    if (/^\/api\/workspaces\/workspace-1\/projects\/project-1\/sprints\/[^/]+\/complete$/.test(requestPath) && method === 'POST') {
      if (!['member', 'admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to complete sprints.' });
      const sprint = sprints.find((item) => item.id === requestPath.split('/').at(-2));
      if (!sprint || sprint.state !== 'active') return send(409, { error: 'Only an active sprint can be completed.' });
      const { destinationSprintId } = route.request().postDataJSON();
      const sprintTasks = tasks.filter((task) => task.sprintId === sprint.id);
      const done = sprintTasks.filter((task) => ['done', 'merged', 'closed'].includes(task.status));
      sprint.snapshot = {
        tasks: sprintTasks.map((task) => ({ id: task.id, title: task.title, number: task.number, status: task.status, storyPoints: task.storyPoints, subtasks: [] })),
        totals: {
          tasks: sprintTasks.length,
          done: done.length,
          storyPoints: sprintTasks.reduce((sum, task) => sum + (Number(task.storyPoints) || 0), 0),
        },
      };
      for (const task of sprintTasks) {
        if (!['done', 'merged', 'closed'].includes(task.status)) task.sprintId = destinationSprintId || null;
      }
      sprint.state = 'completed';
      return send(200, { sprint });
    }
    if (/^\/api\/workspaces\/workspace-1\/projects\/project-1\/tasks\/[^/]+\/story-points$/.test(requestPath) && method === 'PATCH') {
      if (!['member', 'admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to change story points.' });
      const task = tasks.find((item) => item.id === requestPath.split('/').at(-2));
      if (task) task.storyPoints = route.request().postDataJSON().storyPoints;
      return send(200, { ok: true });
    }
    if (requestPath === `${projectRoot}/tasks/sprint` && method === 'PUT') {
      if (!['member', 'admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to change task sprints.' });
      const { taskIds, sprintId } = route.request().postDataJSON();
      for (const task of tasks) if (taskIds.includes(task.id)) task.sprintId = sprintId;
      return send(200, { ok: true, sprintId, taskIds });
    }
    if (/^\/api\/workspaces\/workspace-1\/projects\/project-1\/tasks\/[^/]+\/sprint$/.test(requestPath) && method === 'PUT') {
      if (!['member', 'admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to change this task sprint.' });
      const taskId = requestPath.split('/').at(-2);
      const task = tasks.find((item) => item.id === taskId);
      if (task) task.sprintId = route.request().postDataJSON().sprintId;
      return send(200, { ok: true, sprintId: task?.sprintId });
    }
    if (/^\/api\/workspaces\/workspace-1\/projects\/project-1\/tasks\/[^/]+\/story-points$/.test(requestPath) && method === 'PATCH') {
      if (!['member', 'admin', 'owner'].includes(role)) return send(403, { error: 'You do not have permission to change story points.' });
      const taskId = requestPath.split('/').at(-2);
      const task = tasks.find((item) => item.id === taskId);
      if (task) task.storyPoints = route.request().postDataJSON().storyPoints;
      return send(200, { ok: true });
    }
    if (/^\/api\/workspaces\/workspace-1\/projects\/project-1\/field-views\/[^/]+$/.test(requestPath) && method === 'DELETE') {
      const viewId = requestPath.split('/').at(-1);
      const index = fieldViews.findIndex((view) => view.id === viewId);
      if (index >= 0) fieldViews.splice(index, 1);
      return send(200, { ok: true });
    }
    if (requestPath === `${projectRoot}/custom-fields` && method === 'POST') {
      if (!['admin', 'owner'].includes(role)) return send(403, { error: 'Only workspace Admins and Owners can manage custom fields.' });
      if (customFieldWriteStatus !== 201) return send(customFieldWriteStatus, { error: 'Custom fields are unavailable.' });
      const input = route.request().postDataJSON();
      const field = {
        id: `field-${customFields.length + 1}`,
        name: input.name,
        field_type: input.fieldType,
        choices: input.choices || [],
      };
      customFields.push(field);
      project.customFields = customFields;
      return send(201, { field });
    }
    if (/^\/api\/workspaces\/workspace-1\/projects\/project-1\/custom-fields\/[^/]+$/.test(requestPath) && method === 'PATCH') {
      const fieldId = requestPath.split('/').at(-1);
      const field = customFields.find((item) => item.id === fieldId);
      const input = route.request().postDataJSON();
      Object.assign(field, input);
      if ('choices' in input) field.choices = input.choices;
      return send(200, { field });
    }
    if (/^\/api\/workspaces\/workspace-1\/projects\/project-1\/custom-fields\/[^/]+$/.test(requestPath) && method === 'DELETE') {
      const fieldId = requestPath.split('/').at(-1);
      const index = customFields.findIndex((item) => item.id === fieldId);
      if (index >= 0) customFields.splice(index, 1);
      return send(200, { ok: true });
    }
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
    if (requestPath === `${projectRoot}/tasks` && method === 'GET') {
      const query = url.searchParams.get('q');
      if (query && taskSearchStatus !== 200) return send(taskSearchStatus, { error: 'You do not have permission to search project tasks.' });
      if (!query) {
        projectTaskListRequests += 1;
        if (updateTaskAfterPoll && projectTaskListRequests > 1 && tasks[0]) tasks[0].title = 'Updated by a teammate';
      }
      const matchingTasks = query
        ? tasks.filter((task) => `${task.number || ''} ${task.title || ''}`.toLowerCase().includes(query.toLowerCase()))
        : tasks;
      return send(200, { tasks: matchingTasks });
    }
    if (requestPath === `${projectRoot}/tasks` && method === 'POST') {
      const input = route.request().postDataJSON();
      const created = {
        id: `task-${tasks.length + 1}`,
        number: `OPS-${tasks.length + 1}`,
        title: input.data.title,
        statusId: input.statusId,
        status: 'todo',
        statusName: project.statuses.find((item) => item.id === input.statusId)?.name,
        sprintId: input.sprintId || null,
        storyPoints: null,
        labels: project.labels.filter((item) => input.labelIds.includes(item.id)),
        customFieldValues: Object.fromEntries(customFields.map((field) => [
          field.id,
          field.field_type === 'choice' ? (tasks.length ? 'Closed' : 'Open') : null,
        ])),
      };
      tasks.push(created);
      created.storyPoints = null;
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
  return { tasks, sprints, createdTokens, auditRequests, passwordChanges };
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

  test(`custom fields appear and can be filtered, grouped and sorted in the tracker list in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    const customFields = [{
      id: 'field-release',
      name: 'Release stage',
      field_type: 'choice',
      choices: ['Open', 'Closed'],
    }];
    const syncTasks = [
      { ...taskFixture, id: 'open-task', data: { ...taskFixture.data, title: 'Open release task', customFieldValues: { 'field-release': 'Open' } } },
      { ...taskFixture, id: 'closed-task', data: { ...taskFixture.data, title: 'Closed release task', customFieldValues: { 'field-release': 'Closed' } } },
    ];
    await mockApi(page, { customFields, syncTasks });
    await page.goto('/');
    const table = page.getByRole('table');
    await expect(table.getByRole('columnheader', { name: 'Release stage' })).toBeVisible();
    await page.getByLabel('Filter Release stage').selectOption('Open');
    await expect(table.getByRole('row').filter({ hasText: 'Open release task' })).toBeVisible();
    await expect(table.getByRole('row').filter({ hasText: 'Closed release task' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear field filters (1)' }).click();

    await page.getByLabel('Sort by custom field').selectOption('field-release');
    await expect(table.locator('tbody tr').first()).toContainText('Closed release task');
    await page.getByLabel('Custom field sort direction').selectOption('desc');
    await expect(table.locator('tbody tr').first()).toContainText('Open release task');
    await page.getByLabel('Group tasks by').selectOption('field-release');
    await expect(page.getByText('Release stage: Open (1)')).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });

  test(`project backlog supports sprint assignment and story points without serious ${theme}-theme axe findings`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { projects: [projectFixture()], sprintListDelay: 200 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    await page.getByRole('tab', { name: 'Backlog' }).click();
    await expect(page.getByText('Loading backlog…')).toBeVisible();
    await expect(page.getByText('No tasks in the backlog.')).toBeVisible();
    await page.getByRole('tab', { name: 'Tasks' }).click();
    await page.getByLabel('Task title').fill('Backlog candidate');
    await page.getByRole('button', { name: 'Add task' }).click();
    await expect(page.getByRole('cell', { name: 'Backlog candidate' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Adding…' })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Backlog' }).click();

    await page.getByLabel('Sprint name').fill('Sprint one');
    await page.getByLabel('Sprint goal').fill('Deliver the first slice');
    await page.getByRole('button', { name: 'Create sprint' }).click();
    const sprint = page.getByRole('region', { name: 'Sprint one tasks' });
    await expect(sprint).toBeVisible();
    await expect(page.getByRole('button', { name: 'Saving…' })).toHaveCount(0);
    const backlog = page.getByRole('region', { name: 'Backlog tasks' });
    await backlog.locator('li').dragTo(sprint);
    await expect(sprint).toContainText('Backlog candidate');
    await page.getByLabel('Sprint for Backlog candidate').selectOption('');
    await expect(backlog).toContainText('Backlog candidate');
    await page.getByLabel('Sprint for Backlog candidate').selectOption('sprint-1');
    await expect(sprint).toContainText('Backlog candidate');
    const storyPoints = page.getByLabel('Story points for Backlog candidate');
    await storyPoints.fill('3.5');
    await storyPoints.press('Tab');
    await expect(storyPoints).toHaveValue('3.5');
    await expectNoSeriousAxeViolations(page);
  });

  test(`tasks can be assigned to a sprint using the keyboard in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    const { tasks } = await mockProjectApi(page, { projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    await page.getByRole('tab', { name: 'Backlog' }).click();

    await page.getByLabel('Sprint name').fill('Keyboard sprint');
    await page.getByRole('button', { name: 'Create sprint' }).click();
    await expect(page.getByRole('region', { name: 'Keyboard sprint tasks' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Saving…' })).toHaveCount(0);

    await page.getByRole('tab', { name: 'Tasks' }).click();
    await page.getByLabel('Task title').fill('Keyboard assignment candidate');
    await page.getByRole('button', { name: 'Add task' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'Keyboard assignment candidate' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Adding…' })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Backlog' }).click();

    const sprint = page.getByRole('region', { name: 'Keyboard sprint tasks' });
    const assignment = page.getByLabel('Sprint for Keyboard assignment candidate');
    await assignment.focus();
    await assignment.press('k');
    await expect(assignment).toHaveValue('sprint-1');
    await expect(sprint).toContainText('Keyboard assignment candidate');
    await expect.poll(() => tasks[0].sprintId).toBe('sprint-1');
    await expectNoSeriousAxeViolations(page);
  });

  test(`sprints support editing, task creation, bulk assignment, completion snapshots and deletion in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    const { tasks } = await mockProjectApi(page, { projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    await page.getByRole('tab', { name: 'Backlog' }).click();

    await page.getByLabel('Sprint name').fill('Sprint one');
    await page.getByLabel('Sprint goal').fill('Complete the planned work');
    await page.getByLabel('Sprint start date').fill('2026-03-10');
    await page.getByLabel('Sprint end date').fill('2026-03-24');
    await page.getByRole('button', { name: 'Create sprint' }).click();
    await expect(page.getByRole('region', { name: 'Sprint one tasks' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Saving…' })).toHaveCount(0);
    await page.getByLabel('Sprint name').fill('Sprint two');
    await page.getByRole('button', { name: 'Create sprint' }).click();
    await expect(page.getByRole('region', { name: 'Sprint two tasks' })).toBeVisible();

    await page.getByRole('tab', { name: 'Tasks' }).click();
    await page.getByLabel('Task sprint').selectOption('sprint-1');
    await page.getByLabel('Task title').fill('Finished candidate');
    await page.getByRole('button', { name: 'Add task' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'Finished candidate' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Adding…' })).toHaveCount(0);
    tasks[0].status = 'done';
    await page.getByLabel('Task sprint').selectOption('sprint-1');
    await page.getByLabel('Task title').fill('Unfinished candidate');
    await page.getByRole('button', { name: 'Add task' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'Unfinished candidate' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Adding…' })).toHaveCount(0);
    await page.getByLabel('Task title').fill('Bulk candidate');
    await page.getByRole('button', { name: 'Add task' }).click();
    await expect(page.getByRole('row').filter({ hasText: 'Bulk candidate' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Adding…' })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Backlog' }).click();

    const firstSprint = page.getByRole('region', { name: 'Sprint one tasks' });
    await firstSprint.getByRole('button', { name: 'Edit sprint' }).click();
    await page.getByLabel('Edit sprint name').fill('Sprint renamed');
    await page.getByLabel('Edit sprint goal').fill('Updated sprint goal');
    await page.getByRole('button', { name: 'Save sprint' }).click();
    const renamedSprint = page.getByRole('region', { name: 'Sprint renamed tasks' });
    const finishedPoints = page.getByLabel('Story points for Finished candidate');
    await finishedPoints.fill('3');
    await finishedPoints.press('Tab');
    const unfinishedPoints = page.getByLabel('Story points for Unfinished candidate');
    await unfinishedPoints.fill('5');
    await unfinishedPoints.press('Tab');
    await expect(renamedSprint).toContainText('2 tasks · 1 done · 8 points · 3 done points');

    await page.getByLabel('Select Bulk candidate for bulk sprint action').check();
    await page.getByLabel('Move selected tasks to sprint').selectOption('sprint-2');
    await expect(page.getByRole('region', { name: 'Sprint two tasks' })).toContainText('Bulk candidate');

    await renamedSprint.getByRole('button', { name: 'Start sprint' }).click();
    await expect(renamedSprint).toContainText('active');
    await renamedSprint.getByRole('button', { name: 'Complete sprint' }).click();
    await page.getByLabel('Unfinished task destination').selectOption('sprint-2');
    await page.getByRole('button', { name: 'Confirm completion' }).click();
    await expect(renamedSprint).toContainText('completed');
    await expect(renamedSprint).toContainText('Completion snapshot: 2 tasks, 1 done, 8 points');
    await expect(renamedSprint).toContainText('Finished candidate');
    await expect(page.getByRole('region', { name: 'Sprint two tasks' })).toContainText('Unfinished candidate');
    await expectNoSeriousAxeViolations(page);

    const secondSprint = page.getByRole('region', { name: 'Sprint two tasks' });
    await secondSprint.getByRole('button', { name: 'Delete sprint' }).click();
    await page.getByRole('button', { name: 'Confirm delete sprint' }).click();
    await expect(page.getByRole('region', { name: 'Backlog tasks' })).toContainText('Bulk candidate');
    await expect(page.getByRole('region', { name: 'Backlog tasks' })).toContainText('Unfinished candidate');
    await expectNoSeriousAxeViolations(page);
  });

  test(`backlog permission failures and My Tasks/Inbox errors are explicit in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { projects: [projectFixture()], sprintListStatus: 403, sprintListDelay: 200 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    await page.getByRole('tab', { name: 'Backlog' }).click();
    await expect(page.getByText('Loading backlog…')).toBeVisible();
    const backlog = page.getByRole('region', { name: 'Project backlog' });
    await expect(backlog.getByRole('alert')).toContainText('You do not have permission to view or change this backlog.');
    await expect(page.getByText('Loading backlog…')).toHaveCount(0);
    await expect(backlog.getByRole('region', { name: 'Backlog tasks' })).toHaveCount(0);
    await expect(backlog.getByRole('region', { name: 'Sprint one tasks' })).toHaveCount(0);
    await expectNoSeriousAxeViolations(page);

    await mockApi(page, { myTasksStatus: 403, inboxStatus: 503, myTasksDelay: 200, inboxDelay: 200 });
    await page.goto('/');
    await page.getByRole('button', { name: 'My Tasks' }).click();
    await expect(page.getByText('Loading your tasks…')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Your account does not have permission');
    await expectNoSeriousAxeViolations(page);
    await page.getByRole('button', { name: 'Inbox' }).click();
    await expect(page.getByText('Loading inbox…')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Inbox is unavailable.');
    await expectNoSeriousAxeViolations(page);
  });

  test(`My Tasks completes assigned work and Inbox shows due reminders in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    const task = {
      id: 'my-task-1',
      title: 'Review sprint plan',
      status: 'todo',
      day: fixtureDay,
      priority: 'high',
      projectId: 'project-1',
      projectKey: 'OPS',
      projectName: 'Operations',
      workspaceId: 'workspace-1',
      workspaceName: 'Close-out',
      number: 'OPS-11',
      group: 'today',
      canWrite: true,
    };
    const overdue = { ...task, id: 'overdue-task', title: 'Resolve overdue issue', group: 'overdue', reminder: 'overdue' };
    const dueToday = { ...task, id: 'due-today-task', title: 'Review release', reminder: 'due-today' };
    await mockApi(page, {
      myTasks: [task],
      inboxReminders: [overdue, dueToday],
      mentionNotifications: [{
        id: 'mention-1', project_id: 'project-1', task_id: task.id, project_key: 'OPS',
        project_number: 11, task_title: task.title, actor_name: 'Jordan', notification_type: 'mention', created_at: new Date().toISOString(),
      }, {
        id: 'mention-2', project_id: 'project-1', task_id: task.id, project_key: 'OPS',
        project_number: 11, task_title: task.title, actor_name: 'Jordan', notification_type: 'mention', created_at: new Date().toISOString(),
      }],
      myTasksDelay: 200,
      inboxDelay: 200,
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'My Tasks' }).click();
    await expect(page.getByText('Loading your tasks…')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'My Tasks' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Today tasks' })).toContainText('Review sprint plan');
    await page.getByLabel('Mark Review sprint plan complete').check();
    await expect(page.getByRole('region', { name: 'Done this week tasks' })).toContainText('Review sprint plan');
    await expectNoSeriousAxeViolations(page);
    await page.getByRole('button', { name: 'Inbox' }).click();
    await expect(page.getByText('Loading inbox…')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Inbox' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Due task reminders' })).toContainText('Resolve overdue issue');
    await expect(page.getByRole('list', { name: 'Due task reminders' })).toContainText('Due today');
    await expect(page.getByRole('link', { name: /Jordan mentioned you on OPS-11/ }).first()).toHaveAttribute('href', `/?project=project-1&task=${task.id}`);
    await page.getByRole('button', { name: 'Mark notification read' }).first().click();
    await expect(page.getByRole('button', { name: 'Mark notification read' })).toHaveCount(1);
    await page.getByRole('button', { name: 'Mark all read' }).click();
    await expect(page.getByRole('button', { name: 'Mark notification read' })).toHaveCount(0);
    await expectNoSeriousAxeViolations(page);
  });

  test(`My Tasks and Inbox show explicit empty states in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockApi(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'My Tasks' }).click();
    await expect(page.getByRole('heading', { name: 'No assigned tasks' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await page.getByRole('button', { name: 'Inbox' }).click();
    await expect(page.getByRole('heading', { name: 'You are all caught up' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });

  test(`notification bell stays available from Inbox and shows errors in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockApi(page, {
      mentionNotifications: [{
        id: 'bell-notification',
        project_id: 'project-1',
        task_id: 'my-task-1',
        project_key: 'OPS',
        project_number: 11,
        task_title: 'Review sprint plan',
        actor_name: 'Jordan',
        notification_type: 'mention',
        created_at: new Date().toISOString(),
      }],
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Inbox' }).click();
    const notificationButton = page.getByRole('button', { name: 'Notifications 1 unread' });
    await expect(notificationButton).toBeVisible();
    await notificationButton.click();
    const panel = page.getByRole('region', { name: 'Overdue notifications' });
    await expect(panel).toContainText('Jordan');
    await expect(panel).toContainText('Review sprint plan');
    await expectNoSeriousAxeViolations(page);

    await page.getByRole('button', { name: 'Close notifications' }).click();
    await mockApi(page, { notificationsStatus: 503 });
    await page.reload();
    await page.getByRole('button', { name: 'Inbox' }).click();
    await page.getByRole('button', { name: 'Notifications 0 unread' }).click();
    await expect(page.getByText('Notifications are unavailable.', { exact: true })).toBeVisible();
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
    await expect(page.getByText('No custom fields defined yet.')).toBeVisible();
    await expectNoLegacyBranding(page);
    await expectNoSeriousAxeViolations(page);
  });

  test(`workspace administration supports settings, invitations, creation and switching in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();

    await page.getByLabel('Workspace name').fill('Renamed workspace');
    await page.getByLabel('Time zone').fill('Europe/London');
    await page.getByRole('button', { name: 'Save workspace settings' }).click();
    await expect(page.getByText('Workspace settings saved.', { exact: true })).toBeVisible();

    await page.getByLabel('Email address').fill('invitee@example.test');
    await page.getByRole('combobox', { name: 'Role', exact: true }).selectOption('viewer');
    await page.getByRole('button', { name: 'Create invitation' }).click();
    await expect(page.getByLabel('One-time invitation link')).toHaveValue(/invite=one-time-token/);
    await expect(page.getByText('invitee@example.test · viewer')).toBeVisible();

    await page.getByLabel('Create another workspace').fill('Expansion');
    const workspaceCreated = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/workspaces' && response.request().method() === 'POST');
    await page.getByRole('button', { name: 'Create workspace' }).click();
    expect((await workspaceCreated).status()).toBe(201);
    await expect(page.getByLabel('Active workspace')).toHaveValue('workspace-2');
    await expectNoSeriousAxeViolations(page);
  });

  test(`workspace viewers see a visible management-denied state in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { role: 'viewer', projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.getByText('Only workspace Admins and Owners can manage settings, invitations, and membership.', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Email address')).toHaveCount(0);
    await expectNoSeriousAxeViolations(page);
  });

  test(`invited new users can create an account and accept the invitation in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    let acceptedBody;
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const requestPath = new URL(request.url()).pathname;
      if (requestPath === '/api/invitations/one-time-token' && request.method() === 'GET') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            invitation: {
              email: 'new-user@example.test',
              role: 'member',
              workspaceName: 'Invited workspace',
              expiresAt: '2026-12-16T00:00:00.000Z',
            },
          }),
        });
      }
      if (requestPath === '/api/auth/me') {
        return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Sign in to continue.' }) });
      }
      if (requestPath === '/api/auth/status') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ setupRequired: false }) });
      }
      if (requestPath === '/api/invitations/one-time-token/accept' && request.method() === 'POST') {
        acceptedBody = request.postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            user: { id: 'new-user', email: 'new-user@example.test', displayName: 'New User' },
            workspace: { id: 'workspace-2', name: 'Invited workspace', role: 'member' },
          }),
        });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.goto('/?invite=one-time-token');
    await expect(page.getByText('Invited workspace')).toBeVisible();
    await page.getByLabel('Display name').fill('New User');
    await page.getByLabel('Create a password').fill('Strong!Password-4701');
    await page.getByRole('button', { name: 'Create account and accept' }).click();
    await expect(page.getByRole('status')).toContainText('You joined Invited workspace.');
    expect(acceptedBody).toEqual({ displayName: 'New User', password: 'Strong!Password-4701' });
    await expectNoSeriousAxeViolations(page);
  });

  test(`custom fields support saved filters and axe checks in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();

    await page.getByLabel('New field name').fill('Release stage');
    await page.getByLabel('Field type').selectOption('choice');
    await page.getByLabel('New field choices').fill('Open\nClosed');
    await page.getByRole('button', { name: 'Add field' }).click();
    await page.getByLabel('Task title').fill('Prepare release');
    await page.getByRole('button', { name: 'Add task' }).click();
    await expect(page.getByRole('cell', { name: 'Prepare release' })).toBeVisible();
    await page.getByLabel('Task title').fill('Close release');
    await expect(page.getByRole('button', { name: 'Add task' })).toBeEnabled();
    await page.getByRole('button', { name: 'Add task' }).click();
    await expect(page.getByRole('cell', { name: 'Close release' })).toBeVisible();

    await expect(page.getByRole('columnheader', { name: 'Release stage' })).toBeVisible();
    await page.getByLabel('Filter Release stage').selectOption('Open');
    await expect(page.getByRole('cell', { name: 'Prepare release' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Close release' })).toHaveCount(0);
    await page.getByLabel('Saved field view name').fill('Open releases');
    await page.getByRole('button', { name: 'Save view' }).click();
    await expect(page.getByLabel('Saved custom-field view')).toHaveValue('field-view-1');
    await expectNoSeriousAxeViolations(page);

    await page.getByLabel('Filter Release stage').selectOption('');
    await expect(page.getByRole('cell', { name: 'Close release' })).toBeVisible();
    await page.getByLabel('Saved custom-field view').selectOption('field-view-1');
    await expect(page.getByRole('cell', { name: 'Close release' })).toHaveCount(0);
    await page.getByLabel('Group by custom field').selectOption('field-1');
    await expect(page.getByText('Release stage: Open (1)')).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });

  test(`project task search, filters, grouping, and saved sort choices work in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    const project = projectFixture();
    project.labels = [{ id: 'label-release', name: 'Release', colour: '#86BC25' }];
    const initialTasks = [
      {
        id: 'task-1', number: 'OPS-1', title: 'Prepare release', statusId: 'status-todo',
        status: 'todo', statusName: 'To do', statusCategory: 'todo',
        assigneeId: 'user-1', owner: 'Alex', priority: 'high', day: fixtureDay, due: '',
        sprintId: 'sprint-1', labels: project.labels, subtasks: [
          { id: 'subtask-1', title: 'Draft release checklist', status: 'todo', assigneeId: 'user-1' },
        ], createdAt: '2026-03-01T10:00:00.000Z', updatedAt: '2026-03-02T10:00:00.000Z',
      },
      {
        id: 'task-2', number: 'OPS-2', title: 'Ship release', statusId: 'status-done',
        status: 'done', statusName: 'Done', statusCategory: 'done',
        assigneeId: null, owner: '', priority: 'low', day: localDay(), due: '',
        sprintId: null, labels: [], subtasks: [], createdAt: '2026-03-03T10:00:00.000Z', updatedAt: '2026-03-04T10:00:00.000Z',
      },
      {
        id: 'task-3', number: 'OPS-3', title: 'Review follow-up', statusId: 'status-active',
        status: 'doing', statusName: 'In progress', statusCategory: 'active',
        assigneeId: 'user-1', owner: 'Alex', priority: 'med', day: localDay(2), due: '',
        sprintId: null, labels: [], subtasks: [], createdAt: '2026-03-05T10:00:00.000Z', updatedAt: '2026-03-06T10:00:00.000Z',
      },
      {
        id: 'task-4', number: 'OPS-4', title: 'Plan next work', statusId: 'status-todo',
        status: 'todo', statusName: 'To do', statusCategory: 'todo',
        assigneeId: null, owner: '', priority: 'none', labels: [], subtasks: [],
        createdAt: '2026-03-07T10:00:00.000Z', updatedAt: '2026-03-08T10:00:00.000Z',
      },
    ];
    await mockProjectApi(page, {
      projects: [project],
      initialTasks,
      initialSprints: [{ id: 'sprint-1', name: 'Release sprint', state: 'planned' }],
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    await expect(page.getByRole('heading', { name: 'Operations' })).toBeVisible();

    const searchResponse = page.waitForResponse((response) => response.url().includes('/tasks?q=OPS-1'));
    await page.getByLabel('Search project tasks by title or key').fill('OPS-1');
    await searchResponse;
    await expect(page.getByRole('cell', { name: 'Prepare release' })).toBeVisible();
    await page.getByLabel('Filter project tasks by status').selectOption('status-todo');
    await page.getByLabel('Filter project tasks by assignee').selectOption('__me');
    await page.getByLabel('Filter project tasks by priority').selectOption('high');
    await page.getByLabel('Filter project tasks by label').selectOption('label-release');
    await page.getByLabel('Filter project tasks by due date').selectOption('overdue');
    await page.getByLabel('Filter project tasks by sprint').selectOption('sprint-1');
    await page.getByLabel('Hide done').check();
    await page.getByLabel('Show subtasks').check();
    await expect(page.getByRole('cell', { name: 'Draft release checklist' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'active filters' })).toContainText('9 active filters');
    await page.getByLabel('Group project tasks by').selectOption('label');
    await expect(page.getByText('Label: Release (2)')).toBeVisible();
    await expectNoSeriousAxeViolations(page);

    await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
    await page.getByLabel('Filter project tasks by assignee').selectOption('__none');
    await expect(page.getByRole('cell', { name: 'Ship release' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Plan next work' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Prepare release' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear filters', exact: true }).click();
    await page.getByLabel('Filter project tasks by due date').selectOption('today');
    await expect(page.getByRole('cell', { name: 'Ship release' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Prepare release' })).toHaveCount(0);
    await page.getByLabel('Filter project tasks by due date').selectOption('next-7');
    await expect(page.getByRole('cell', { name: 'Review follow-up' })).toBeVisible();
    await page.getByLabel('Filter project tasks by due date').selectOption('none');
    await expect(page.getByRole('cell', { name: 'Plan next work' })).toBeVisible();
    await page.getByLabel('Filter project tasks by due date').selectOption('all');

    await page.getByLabel('Group project tasks by').selectOption('status');
    await expect(page.getByText('Status: To do (2)')).toBeVisible();
    await page.getByLabel('Group project tasks by').selectOption('assignee');
    await expect(page.getByText('Assignee: Unassigned (2)')).toBeVisible();
    await page.getByLabel('Group project tasks by').selectOption('priority');
    await expect(page.getByText('Priority: high (1)')).toBeVisible();
    await page.getByLabel('Group project tasks by').selectOption('label');
    await expect(page.getByText('Label: Release (1)')).toBeVisible();
    await page.getByLabel('Group project tasks by').selectOption('none');
    await page.getByLabel('Sort project tasks by').selectOption('title');
    await expect.poll(() => page.locator('tbody tr td:nth-child(2)').allTextContents()).toEqual([
      'Plan next work',
      'Prepare release',
      'Review follow-up',
      'Ship release',
    ]);
    await page.getByLabel('Sort project tasks by').selectOption('updated');
    await page.getByLabel('Project task sort direction').selectOption('desc');
    await expect.poll(() => page.locator('tbody tr td:nth-child(2)').allTextContents()).toEqual([
      'Plan next work',
      'Review follow-up',
      'Ship release',
      'Prepare release',
    ]);
    await page.getByLabel('Group project tasks by').selectOption('status');
    await expectNoSeriousAxeViolations(page);
    await page.reload();
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    await expect(page.getByLabel('Group project tasks by')).toHaveValue('status');
    await expect(page.getByLabel('Sort project tasks by')).toHaveValue('updated');
    await expect(page.getByLabel('Project task sort direction')).toHaveValue('desc');
    await expectNoSeriousAxeViolations(page);
  });

  test(`project task search shows a permission error in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { projects: [projectFixture()], taskSearchStatus: 403 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    await page.getByLabel('Search project tasks by title or key').fill('OPS-3');
    await expect(page.getByRole('alert')).toContainText('You do not have permission to search project tasks.');
    await expectNoSeriousAxeViolations(page);
  });

  test(`workspace and project activity is contextual and links to tasks in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, {
      projects: [projectFixture()],
      activityItems: [{
        id: 'activity-1',
        task_id: 'task-1',
        project_id: 'project-1',
        project_key: 'OPS',
        project_name: 'Operations',
        project_number: 1,
        task_title: 'Prepare release',
        actor_name: 'Alex',
        action: 'updated',
        field: 'status',
        before_value: 'todo',
        after_value: 'doing',
        created_at: new Date().toISOString(),
      }],
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Activity' }).click();
    const taskLink = page.getByRole('link', { name: /OPS-1 · Prepare release/ });
    await expect(taskLink).toBeVisible();
    await expect(taskLink).toHaveAttribute('href', '/?project=project-1&task=task-1');
    await expect(page.getByText('todo → doing')).toBeVisible();
    await page.getByLabel('Activity scope').selectOption('project-1');
    await expect(taskLink).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });

  test(`activity permission failures are explicit in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { projects: [projectFixture()], activityStatus: 403 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Activity' }).click();
    await expect(page.getByRole('alert')).toContainText('You do not have permission to view this activity.');
    await expect(page.getByRole('heading', { name: 'No recent activity' })).toHaveCount(0);
    await expectNoSeriousAxeViolations(page);
  });
}

test('project task changes from another session appear without reloading', async ({ page }) => {
  await mockProjectApi(page, {
    projects: [projectFixture()],
    initialTasks: [{
      id: 'task-1', number: 'OPS-1', title: 'Original task title', statusName: 'To do',
      statusId: 'status-todo', status: 'todo', labels: [], subtasks: [],
    }],
    updateTaskAfterPoll: true,
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: /OPS Operations/ }).click();
  await expect(page.getByRole('cell', { name: 'Original task title' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Updated by a teammate' })).toBeVisible({ timeout: 5000 });
});

test('theme controls switch the page and sidebar even when the OS prefers dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await mockApi(page);
  await page.goto('/');

  const colors = () => page.evaluate(() => ({
    theme: localStorage.getItem('cortex-theme'),
    dark: document.documentElement.classList.contains('dark'),
    shell: getComputedStyle(document.querySelector('#root > div')).backgroundColor,
    sidebar: getComputedStyle(document.querySelector('aside')).backgroundColor,
  }));
  await expect(page.getByRole('button', { name: 'dark theme', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(colors).toEqual({
    theme: 'dark',
    dark: true,
    shell: 'rgb(12, 14, 17)',
    sidebar: 'rgb(11, 13, 16)',
  });

  await page.getByRole('button', { name: 'light theme', exact: true }).click();
  await expect(page.getByRole('button', { name: 'light theme', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(colors).toEqual({
    theme: 'light',
    dark: false,
    shell: 'rgb(244, 245, 247)',
    sidebar: 'rgb(255, 255, 255)',
  });
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
  await expectNoSeriousAxeViolations(page);

  await page.reload();
  await expect(page.getByRole('button', { name: 'light theme', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(colors).toMatchObject({ theme: 'light', dark: false, sidebar: 'rgb(255, 255, 255)' });
});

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

for (const theme of ['light', 'dark']) {
  test(`workspace integrations create tokens and webhooks with one-time secret states in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    const { createdTokens } = await mockProjectApi(page, { projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.getByRole('heading', { name: 'Operations' })).toBeVisible();
    await page.getByText('API tokens and webhooks').click();
    await expect(page.getByText('No API tokens yet.')).toBeVisible();
    await expect(page.getByText('No webhook endpoints yet.')).toBeVisible();

    await page.getByLabel('Token name').fill('Automation client');
    await page.getByLabel('Limit token to current project (Operations)').check();
    await page.getByRole('button', { name: 'Create token' }).click();
    await expect(page.getByText('ctx_test-secret-once')).toBeVisible();
    await expect(page.getByText('Automation client · personal · read, write')).toBeVisible();
    expect(createdTokens[0].projectIds).toEqual(['project-1']);
    await page.getByRole('button', { name: 'Dismiss secret' }).click();

    await page.getByLabel('Webhook name').fill('Task event receiver');
    await page.getByLabel('HTTPS endpoint').fill('https://hooks.example.com/cortex');
    await page.getByRole('button', { name: 'Add webhook' }).click();
    await expect(page.getByText('webhook-secret-once')).toBeVisible();
    await expect(page.getByText(/Task event receiver · Active/)).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });

  test(`workspace integration loading failures can be retried in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { projects: [projectFixture()], integrationFailures: 1 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.getByRole('heading', { name: 'Operations' })).toBeVisible();
    await page.getByText('API tokens and webhooks').click();
    await expect(page.getByRole('alert')).toContainText('Workspace integrations are unavailable.');
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByText('No API tokens yet.')).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });

  test(`workspace viewers can create personal tokens but cannot manage webhooks in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { role: 'viewer', projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.getByRole('heading', { name: 'Operations' })).toBeVisible();
    await page.getByText('API tokens and webhooks').click();
    await expect(page.getByText('Webhook management is limited to workspace Admins and Owners.')).toBeVisible();
    await expect(page.getByLabel('Webhook name')).toHaveCount(0);
    await expect(page.getByLabel('Token name')).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });
}

for (const theme of ['light', 'dark']) {
  test(`project automation rules can be tested, created, paused and audited in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    const { tasks } = await mockProjectApi(page, {
      projects: [projectFixture()],
      initialTasks: [{
        id: 'task-automation',
        number: 'OPS-1',
        title: 'Review release',
        status: 'todo',
        statusId: 'status-todo',
        labels: [],
        customFieldValues: {},
      }],
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    await expect(page.getByText('No automation rules yet.')).toBeVisible();
    await page.getByLabel('Rule name').fill('Start new work');
    await page.getByRole('button', { name: 'Test rule' }).click();
    await expect(page.getByText('Conditions match. Would status to done.')).toBeVisible();
    await page.getByRole('button', { name: 'Save rule' }).click();
    await expect(page.getByText('Automation rule created.')).toBeVisible();
    await expect(page.getByText('Start new work', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Disable' }).click();
    await expect(page.getByText('Disabled', { exact: true })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });

  test(`project automation loading errors are retryable in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { projects: [projectFixture()], automationFailures: 1 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    await expect(page.getByRole('alert')).toContainText('Automation rules are unavailable.');
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByText('No automation rules yet.')).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });

  test(`project viewers can read but cannot change automation rules in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { role: 'viewer', projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    await expect(page.getByText('Automation rule changes are limited to workspace Admins and Owners.')).toBeVisible();
    await expect(page.getByLabel('Rule name')).toHaveCount(0);
    await expectNoSeriousAxeViolations(page);
  });
}

for (const theme of ['light', 'dark']) {
  test(`workspace audit log filters and exports in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    const { auditRequests } = await mockProjectApi(page, { projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();

    const auditLog = page.getByRole('region', { name: 'Security audit log' });
    await expect(auditLog.getByText('Alex', { exact: true })).toBeVisible();
    await expect(auditLog.getByText('127.0.0.1')).toBeVisible();
    await auditLog.getByLabel('Action').fill('change_role');
    await auditLog.getByRole('button', { name: 'Apply filters' }).click();
    await expect.poll(() => auditRequests.some((requestUrl) => new URL(requestUrl).searchParams.get('action') === 'change_role')).toBe(true);

    const downloadPromise = page.waitForEvent('download');
    await auditLog.getByRole('button', { name: 'Export CSV' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('cortex-audit-log.csv');
    await expect(auditLog.getByRole('status')).toContainText('Audit log CSV exported.');
    await expectNoSeriousAxeViolations(page);
  });

  test(`workspace audit log has a visible denied state for viewers in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { role: 'viewer', projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    const auditLog = page.getByRole('region', { name: 'Security audit log' });
    await expect(auditLog.getByRole('status')).toContainText('Only workspace Admins and Owners can view the audit log.');
    await expect(auditLog.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
    await expectNoSeriousAxeViolations(page);
  });

  test(`workspace audit log loading failures can be retried in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { projects: [projectFixture()], auditFailures: 1 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();
    const auditLog = page.getByRole('region', { name: 'Security audit log' });
    await expect(auditLog.getByRole('alert')).toContainText('The audit log is unavailable.');
    await auditLog.getByRole('button', { name: 'Retry' }).click();
    await expect(auditLog.getByText('Alex', { exact: true })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });
}

for (const theme of ['light', 'dark']) {
  test(`password changes show errors and success states in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    const { passwordChanges } = await mockProjectApi(page, {
      projects: [projectFixture()],
      passwordChangeFailures: 1,
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await page.getByRole('button', { name: /OPS Operations/ }).click();

    const security = page.getByRole('region', { name: 'Account security' });
    await security.getByLabel('Current password').fill('incorrect-current-password');
    await security.getByLabel('New password').fill('N!ghtly-River-824!');
    await security.getByRole('button', { name: 'Change password' }).click();
    await expect(security.getByRole('alert')).toContainText('The current password is incorrect.');
    await expectNoSeriousAxeViolations(page);

    await security.getByLabel('Current password').fill('correct-current-password');
    await security.getByRole('button', { name: 'Change password' }).click();
    await expect(security.getByRole('status')).toContainText('Other active sessions were signed out.');
    expect(passwordChanges).toHaveLength(2);
    await expectNoSeriousAxeViolations(page);
  });
}

for (const theme of ['light', 'dark']) {
  test(`project CSV import mapping and exports are accessible in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    const exportProject = {
      ...projectFixture(),
      customFields: [{ id: 'field-1', name: 'Release stage', field_type: 'text' }],
    };
    await mockProjectApi(page, {
      projects: [exportProject],
      initialSprints: [{ id: 'sprint-1', name: 'Sprint One' }],
      initialTasks: [{
        id: 'task-1',
        number: 'OPS-1',
        externalKey: 'LEG-1',
        title: 'Exported task',
        statusName: 'Done',
        statusCategory: 'done',
        priority: 'high',
        day: '2026-04-04',
        due: '15:30',
        note: 'Keep, quoted',
        owner: 'Alex',
        assigneeId: 'user-1',
        labels: [{ name: 'Urgent' }],
        sprintId: 'sprint-1',
        storyPoints: 3,
        repeatRule: 'weekly',
        subtasks: [{ title: 'Verify release', status: 'done', done: true, owner: 'Alex' }],
        customFieldValues: { 'field-1': 'Wave 1' },
      }],
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.getByRole('heading', { name: 'Operations' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Import and export' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);

    await page.getByLabel('CSV file (up to 20 MB and 50,000 rows)').setInputFiles({
      name: 'tasks.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Title,Status,Notes\nImported task,To do,Imported note\n'),
    });
    await page.getByRole('button', { name: 'Preview CSV' }).click();
    await expect(page.getByText('1 rows detected.')).toBeVisible();
    await expect(page.getByLabel('Title maps to')).toHaveValue('title');
    await page.getByLabel('Status maps to').selectOption('status');
    await page.getByRole('group', { name: 'Map source statuses' }).getByRole('combobox').selectOption('status-todo');
    await expectNoSeriousAxeViolations(page);

    await page.getByRole('button', { name: 'Run dry run' }).click();
    await expect(page.getByText('Dry run: 1 tasks will be created, 0 failed, 0 blank rows skipped.')).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    const importStatus = page.waitForResponse((response) => (
      new URL(response.url()).pathname.endsWith('/imports/import-1')
      && response.request().method() === 'GET'
    ));
    await page.getByRole('button', { name: 'Import 1 tasks' }).click();
    expect((await importStatus).status()).toBe(200);
    await expect(page.getByText('1 tasks imported.')).toBeVisible();
    await expectNoSeriousAxeViolations(page);

    const downloadPromise = page.waitForEvent('download');
    const importExport = page.getByRole('region', { name: 'Import and export' });
    await importExport.getByRole('button', { name: 'Export CSV' }).click();
    const csvDownload = await downloadPromise;
    expect(csvDownload.suggestedFilename()).toBe('cortex-OPS-export.csv');
    const csvContents = fs.readFileSync(await csvDownload.path(), 'utf8');
    expect(csvContents).toContain('"Task Key","Title","Status","Priority","Date","Due","Notes","Owner","Assignee Email","Labels","Sprint","Story Points","Repeat Rule","Subtasks","Custom Fields"');
    expect(csvContents).toContain('"LEG-1","Exported task","Done"');
    expect(csvContents).toContain('"Sprint One","3","weekly"');
    expect(csvContents).toContain('Verify release');
    expect(csvContents).toContain('Wave 1');

    const workbookPromise = page.waitForEvent('download');
    await importExport.getByRole('button', { name: 'Export Excel' }).click();
    expect((await workbookPromise).suggestedFilename()).toBe('cortex-OPS-export.xlsx');
  });

  test(`project viewers receive a visible import permission state in ${theme} theme`, async ({ page }) => {
    await setTheme(page, theme);
    await mockProjectApi(page, { role: 'viewer', projects: [projectFixture()] });
    await page.goto('/');
    await page.getByRole('button', { name: 'Projects' }).click();
    await expect(page.getByRole('heading', { name: 'Import and export' })).toBeVisible();
    await expect(page.getByText('Importing CSV files is not permitted for your workspace role. Export remains available.')).toBeVisible();
    await expect(page.getByLabel('CSV file (up to 20 MB and 50,000 rows)')).toHaveCount(0);
    await expectNoSeriousAxeViolations(page);
  });
}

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

test('project viewers can read custom fields but cannot manage them', async ({ page }) => {
  const project = {
    ...projectFixture(),
    customFields: [{ id: 'field-1', name: 'Release stage', field_type: 'choice', choices: ['Open', 'Closed'] }],
  };
  await mockProjectApi(page, { role: 'viewer', projects: [project] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: /OPS Operations/ }).click();
  await expect(page.getByText('Only workspace Admins and Owners can manage custom fields.')).toBeVisible();
  await expect(page.getByLabel('Name for Release stage')).toBeDisabled();
  await expect(page.getByLabel('New field name')).toHaveCount(0);
  await expect(page.getByLabel('Filter Release stage')).toBeVisible();
});

test('custom field manager surfaces server failures', async ({ page }) => {
  await mockProjectApi(page, { projects: [projectFixture()], customFieldWriteStatus: 503 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByRole('button', { name: /OPS Operations/ }).click();
  await page.getByLabel('New field name').fill('Release stage');
  await page.getByRole('button', { name: 'Add field' }).click();
  await expect(page.getByRole('alert')).toContainText('Custom fields are unavailable.');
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
