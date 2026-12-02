'use strict';
/* ---------- validation ---------- */
const STATUS = ['todo', 'doing', 'done', 'merged', 'closed'];
const PRIORITY = ['high', 'med', 'low'];
const str = (max) => (v) => typeof v === 'string' && v.length <= max;
const ms = (v) => Number.isFinite(v) && v >= 0;
const msOrNull = (v) => v === null || ms(v);
const calendarDate = (v) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const parsed = new Date(`${v}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === v;
};
const optionalDate = (v) => v === '' || calendarDate(v);
const optionalTime = (v) => v === '' || (typeof v === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v));
const uuid = (v) => typeof v === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const SCHEMA = {
  tasks: {
    n: (v) => Number.isInteger(v) && v >= 0 && v < 1e6,
    title: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 300,
    ws: str(60), owner: str(80), watcher: str(80),
    priority: (v) => ['urgent', ...PRIORITY, 'none'].includes(v),
    status: (v) => STATUS.includes(v),
    day: optionalDate, startDate: optionalDate,
    due: optionalTime,
    note: str(5000),
    assigneeId: (v) => v === null || uuid(v),
    estimateMinutes: (v) => v === null || (Number.isInteger(v) && v >= 0),
    storyPoints: (v) => v === null || (Number.isFinite(v) && v >= 0),
    createdAt: ms, doneAt: msOrNull, escalatedAt: msOrNull, updatedAt: msOrNull,
    escalatedTo: (v) => v === null || str(80)(v),
    taskType: (v) => ['task','bug','story','epic'].includes(v),
    parentTaskId: (v) => v === null || str(100)(v),
  },
  subtasks: {
    parent: str(100),
    title: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 300,
    done: (v) => typeof v === 'boolean',
    status: (v) => ['todo', 'doing', 'done'].includes(v),
    owner: str(80),
    assigneeId: (v) => v === null || uuid(v),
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
  tasks: ['title', 'status', 'priority'],
  subtasks: ['parent', 'title'],
};

function validateTaskDates(data) {
  if (data.due && !data.day) return 'A due time requires a due date.';
  if (data.startDate && data.day && data.startDate > data.day) {
    return 'The start date cannot be after the due date.';
  }
  return null;
}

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
  if (coll === 'tasks') {
    const error = validateTaskDates(out);
    if (error) return { error };
  }
  return { data: out };
}


module.exports = { SCHEMA, OPTION_TYPES, clean, validateTaskDates };
