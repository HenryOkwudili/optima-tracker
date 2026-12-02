'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { createServer: createViteServer, loadConfigFromFile } = require('vite');

test('Vite dev proxy preserves origin for cookie-authenticated writes', async () => {
  const backend = http.createServer((req, res) => {
    let originHost;
    try {
      originHost = new URL(req.headers.origin).host;
    } catch {
      res.writeHead(403).end();
      return;
    }

    res.writeHead(originHost === req.headers.host ? 204 : 403).end();
  });
  await new Promise((resolve) => backend.listen(0, '127.0.0.1', resolve));

  let vite;
  try {
    const loaded = await loadConfigFromFile(
      { command: 'serve', mode: 'test' },
      path.resolve(__dirname, '../vite.config.js'),
    );
    assert.ok(loaded);
    const proxy = loaded.config.server.proxy['/api'];
    const target = `http://127.0.0.1:${backend.address().port}`;
    vite = await createViteServer({
      configFile: false,
      server: {
        host: '127.0.0.1',
        port: 0,
        proxy: { '/api': { ...proxy, target } },
      },
    });
    await vite.listen();

    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    const response = await fetch(`${origin}/api/origin-check`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(response.status, 204);
  } finally {
    if (vite) await vite.close();
    await new Promise((resolve) => backend.close(resolve));
  }
});
