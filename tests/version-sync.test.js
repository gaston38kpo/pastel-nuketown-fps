'use strict';

const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');

const read = (file) => readFile(path.join(__dirname, '..', file), 'utf8');

test('development server restarts when protocol code changes', async () => {
  const [packageJson, cleanup] = await Promise.all([
    read('package.json'),
    read('scripts/clear-stale-server.mjs')
  ]);
  const scripts = JSON.parse(packageJson).scripts;
  assert.match(scripts.dev, /node --watch-preserve-output --watch server\/server\.mjs/);
  assert.ok(cleanup.includes('node(?:\\s+--[\\w-]+)*'));
  assert.ok(cleanup.includes('server\\/server\\.mjs'));
});

test('served pages use only the latest protocol bundle', async () => {
  const [protocol, bundle, server, network] = await Promise.all([
    read('src/shared/net-protocol.js'),
    read('index.html'),
    read('server/server.mjs'),
    read('src/features/network/network.js')
  ]);
  const sourceVersion = protocol.match(/var VERSION = (\d+);/);
  const bundleVersion = bundle.match(/var VERSION = (\d+);/);
  assert.ok(sourceVersion && bundleVersion);
  assert.equal(bundleVersion[1], sourceVersion[1]);
  assert.match(server, /protocolVersion: Protocol\.VERSION/);
  assert.match(server, /'cache-control': 'no-store, max-age=0'/);
  assert.match(server, /expected: Protocol\.VERSION/);
  assert.match(network, /netRecoverVersionMismatch\(msg\)/);
  assert.match(network, /location\.reload\(\)/);
  assert.doesNotMatch(network, /wireVersion|modo de compatibilidad|netAcceptRoomConfig/);
  assert.match(network, /t: 'configure', v: NETP\.VERSION, bots/);
  assert.match(network, /bots\.disabled = !netIsHost\(\) \|\| NET\.phase !== 'lobby'/);
});
