'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const test = require('node:test');
const { createServer } = require('vite');

test('an empty backlog does not treat undefined sprint IDs as a match', async () => {
  const vite = await createServer({
    configFile: path.resolve(__dirname, '../vite.config.js'),
    server: { middlewareMode: true },
    appType: 'custom',
  });

  try {
    const { default: ProjectBacklog } = await vite.ssrLoadModule('/src/components/ProjectBacklog.jsx');
    const markup = renderToStaticMarkup(React.createElement(ProjectBacklog, {
      workspace: { id: 'workspace-1' },
      project: { id: 'project-1', archivedAt: null },
      tasks: [],
      canWrite: true,
      onChanged: async () => {},
    }));

    assert.match(markup, /aria-label="Project backlog"/);
    assert.doesNotMatch(markup, /Edit undefined|Complete undefined/);
  } finally {
    await vite.close();
  }
});
