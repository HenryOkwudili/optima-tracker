import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest, collectionApi } from '../api.js';
import { isFinished } from '../utils.js';

export default function useTrackerData(workspaceId) {
  const [tasks, setTasks] = useState([]);
  const [subtasks, setSubtasks] = useState([]);
  const [workstreams, setWorkstreams] = useState([]);
  const [owners, setOwners] = useState([]);
  const [members, setMembers] = useState([]);
  const [labels, setLabels] = useState([]);
  const [customFields, setCustomFields] = useState([]);
  const [optionsLoading, setOptionsLoading] = useState(Boolean(workspaceId));
  const [syncStatus, setSyncStatus] = useState('Connecting');
  const [notice, setNotice] = useState('');
  const revision = useRef(null);
  const syncing = useRef(false);
  const syncFailures = useRef(0);

  const refresh = useCallback(async () => {
    if (!workspaceId) return;
    if (syncing.current) return;
    syncing.current = true;
    try {
      const suffix = revision.current === null ? '' : `?since=${revision.current}`;
      const result = await apiRequest(`/api/sync${suffix}`, { workspaceId });
      syncFailures.current = 0;
      setSyncStatus('Live');
      if (!result.unchanged) {
        revision.current = result.rev;
        setTasks(result.tasks.map(({ id, data }) => ({ id, ...data, status: data.status === 'blocked' ? 'doing' : data.status })));
        setSubtasks(result.subtasks.map(({ id, data }) => ({ id, ...data })));
        setWorkstreams(result.workstreams);
        setOwners(result.owners);
        setCustomFields(Array.isArray(result.customFields) ? result.customFields : []);
      }
    } catch (error) {
      syncFailures.current += 1;
      setSyncStatus('Reconnecting');
      if (syncFailures.current === 2) setNotice(error.message);
    } finally {
      syncing.current = false;
    }
  }, [workspaceId]);

  useEffect(() => {
    revision.current = null;
    setTasks([]);
    setSubtasks([]);
    setWorkstreams([]);
    setOwners([]);
    setCustomFields([]);
    setSyncStatus('Connecting');
    if (!workspaceId) {
      setOptionsLoading(false);
      setMembers([]);
      setLabels([]);
      return undefined;
    }

    let active = true;
    setOptionsLoading(true);
    async function loadOptions() {
      try {
        const [memberResult, projectResult] = await Promise.all([
          apiRequest(`/api/workspaces/${workspaceId}/members`),
          apiRequest(`/api/workspaces/${workspaceId}/projects`),
        ]);
        if (!Array.isArray(memberResult.members) || !Array.isArray(projectResult.projects)) {
          throw new Error('Workspace task options could not be loaded.');
        }
        const defaultProject = projectResult.projects.find((project) => project.isLegacyDefault);
        if (!defaultProject) throw new Error('The workspace task project is unavailable.');
        const detail = await apiRequest(`/api/workspaces/${workspaceId}/projects/${defaultProject.id}`);
        if (active) {
          setMembers(memberResult.members);
          setLabels(detail.project.labels);
        }
      } catch (error) {
        if (active) {
          setMembers([]);
          setLabels([]);
          setNotice(error.message);
        }
      } finally {
        if (active) setOptionsLoading(false);
      }
    }
    loadOptions();
    refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 4000);
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, workspaceId]);

  async function saveTask(task, values) {
    const { labelIds = [], ...taskValues } = values;
    let taskId = task?.id;
    if (task?.id) {
      const changes = { ...taskValues, updatedAt: Date.now() };
      if (taskValues.status !== task.status) changes.doneAt = isFinished(taskValues.status) ? (task.doneAt || Date.now()) : null;
      await collectionApi('tasks', workspaceId).update(task.id, changes);
    } else {
      const now = Date.now();
      const created = await collectionApi('tasks', workspaceId).create({ ...taskValues, createdAt: now, doneAt: isFinished(taskValues.status) ? now : null });
      taskId = created.id;
    }
    if (Array.isArray(labelIds)) {
      const previousLabelIds = task?.labelIds || [];
      const labelsChanged = [...labelIds].sort().join(',') !== [...previousLabelIds].sort().join(',');
      if (labelsChanged) {
        await apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/labels`, {
          method: 'PUT',
          body: { labelIds },
          workspaceId,
        });
      }
    }
    await refresh();
  }

  async function updateTask(task, changes) {
    const payload = { ...changes, updatedAt: Date.now() };
    if (changes.status && changes.status !== task.status) {
      payload.doneAt = isFinished(changes.status) ? (task.doneAt || Date.now()) : null;
    }
    await collectionApi('tasks', workspaceId).update(task.id, payload);
    await refresh();
  }

  async function moveTask(taskId, status, beforeTaskId = null) {
    await apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/position`, {
      method: 'PUT',
      body: { status, beforeTaskId },
      workspaceId,
    });
    await refresh();
  }

  async function deleteTask(id) {
    await collectionApi('tasks', workspaceId).remove(id);
    await refresh();
  }

  async function addSubtask(parentId, title) {
    await collectionApi('subtasks', workspaceId).create({ parent: parentId, title, done: false, owner: '', createdAt: Date.now() });
    await refresh();
  }

  async function updateSubtask(id, changes) {
    await collectionApi('subtasks', workspaceId).update(id, changes);
    await refresh();
  }

  async function deleteSubtask(id) {
    await collectionApi('subtasks', workspaceId).remove(id);
    await refresh();
  }

  async function addOption(kind, name) {
    await apiRequest(`/api/options/${kind}`, { method: 'POST', body: { name }, workspaceId });
    await refresh();
  }

  async function removeOption(kind, name) {
    await apiRequest(`/api/options/${kind}/${encodeURIComponent(name)}`, { method: 'DELETE', workspaceId });
    await refresh();
  }

  async function setWatching(taskId, watching) {
    await apiRequest(`/api/tasks/${encodeURIComponent(taskId)}/watch`, {
      method: 'PUT',
      body: { watching },
      workspaceId,
    });
    await refresh();
  }

  return {
    addOption,
    addSubtask,
    deleteSubtask,
    deleteTask,
    labels,
    customFields,
    members,
    moveTask,
    notice,
    optionsLoading,
    owners,
    refresh,
    removeOption,
    saveTask,
    setNotice,
    setWatching,
    subtasks,
    syncStatus,
    tasks,
    updateSubtask,
    updateTask,
    workstreams,
  };
}
