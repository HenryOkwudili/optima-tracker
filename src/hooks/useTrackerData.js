import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest, collectionApi } from '../api.js';
import { isFinished } from '../utils.js';

export default function useTrackerData(workspaceId) {
  const [tasks, setTasks] = useState([]);
  const [subtasks, setSubtasks] = useState([]);
  const [workstreams, setWorkstreams] = useState([]);
  const [owners, setOwners] = useState([]);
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
    setSyncStatus('Connecting');
    refresh();
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 4000);
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  async function saveTask(task, values) {
    if (task?.id) {
      const changes = { ...values, updatedAt: Date.now() };
      if (values.status !== task.status) changes.doneAt = isFinished(values.status) ? (task.doneAt || Date.now()) : null;
      await collectionApi('tasks', workspaceId).update(task.id, changes);
    } else {
      const now = Date.now();
      await collectionApi('tasks', workspaceId).create({ ...values, createdAt: now, doneAt: isFinished(values.status) ? now : null });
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

  return {
    addOption,
    addSubtask,
    deleteSubtask,
    deleteTask,
    notice,
    owners,
    refresh,
    removeOption,
    saveTask,
    setNotice,
    subtasks,
    syncStatus,
    tasks,
    updateSubtask,
    updateTask,
    workstreams,
  };
}
