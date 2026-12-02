'use strict';
/* ---------- validation ---------- */
const STATUS = ['todo', 'doing', 'done', 'merged', 'closed'];
const PRIORITY = ['high', 'med', 'low'];
const str = (max) => (v) => typeof v === 'string' && v.length <= max;
const ms = (v) => Number.isFinite(v) && v >= 0;
const msOrNull = (v) => v === null || ms(v);
const SCHEMA = {
  tasks: {
    n: (v) => Number.isInteger(v) && v >= 0 && v < 1e6,
    title: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 300,
    ws: str(60), owner: str(80), watcher: str(80),
    priority: (v) => PRIORITY.includes(v),
    status: (v) => STATUS.includes(v),
    day: (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v),
    due: (v) => typeof v === 'string' && /^(\d{2}:\d{2})?$/.test(v),
    note: str(5000),
    createdAt: ms, doneAt: msOrNull, escalatedAt: msOrNull, updatedAt: msOrNull,
    escalatedTo: (v) => v === null || str(80)(v),
    taskType: (v) => ['task','bug','story','epic'].includes(v),
    parentTaskId: (v) => v === null || str(100)(v),
  },
  subtasks: {
    parent: str(100),
    title: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 300,
    done: (v) => typeof v === 'boolean',
    owner: str(80),
    createdAt: ms,
  },
};
const OPTION_TYPES = {
  workstreams: { field: 'ws', maxLength: 60, label: 'workstream' },
  owners: { field: 'owner', maxLength: 80, label: 'team owner' },
};
const PLACEHOLDER_TASK_IDS = [
  't-print-paper-feedback',
  't-dams-feedback',
  't-opex-feedback',
  't-e2e-testing',
];
const REQUIRED = {
  tasks: ['title', 'day', 'status', 'priority'],
  subtasks: ['parent', 'title'],
};
function clean(coll, data, creating) {
  const sch = SCHEMA[coll];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { error: 'Body must be an object.' };
  const out = {};
  for (const k of Object.keys(data)) {
    if (!sch[k]) return { error: 'Unknown field: ' + k };
    if (!sch[k](data[k])) return { error: 'Invalid value for ' + k };
    out[k] = data[k];
  }
  if (creating) for (const k of REQUIRED[coll]) if (!(k in out)) return { error: 'Missing field: ' + k };
  return { data: out };
}


module.exports = { SCHEMA, OPTION_TYPES, clean };
