'use strict';

const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

async function loadSettings(overrides = {}) {
  const source = await readFile(path.join(__dirname, '..', 'src/features/settings/settings.js'), 'utf8');
  const store = new Map();
  const context = {
    clamp: (value, min, max) => Math.max(min, Math.min(max, value)),
    devicePixelRatio: 2,
    SOFTWARE_GPU: false,
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value))
    },
    ...overrides
  };
  vm.createContext(context);
  vm.runInContext(
    source + '\n;globalThis.__settings = { GAME_SETTINGS, GRAPHICS_PROFILES, GAME_SETTINGS_KEY, loadGameSettings, saveGameSettings, settingsGraphicsQuality, resolveGraphicsProfile, graphicsResolution };',
    context,
    { filename: 'src/features/settings/settings.js' }
  );
  return { api: context.__settings, store };
}

test('graphics quality defaults to auto, rejects invalid saved values, and persists valid presets', async () => {
  const { api, store } = await loadSettings();

  api.loadGameSettings();
  assert.equal(api.GAME_SETTINGS.graphicsQuality, 'auto');

  store.set(api.GAME_SETTINGS_KEY, JSON.stringify({ graphicsQuality: 'ultra' }));
  api.loadGameSettings();
  assert.equal(api.GAME_SETTINGS.graphicsQuality, 'auto');

  store.set(api.GAME_SETTINGS_KEY, JSON.stringify({ graphicsQuality: 'low', sensitivity: 70 }));
  api.loadGameSettings();
  assert.equal(api.GAME_SETTINGS.graphicsQuality, 'low');
  assert.equal(api.GAME_SETTINGS.sensitivity, 70);

  api.GAME_SETTINGS.graphicsQuality = 'medium';
  api.saveGameSettings();
  assert.equal(JSON.parse(store.get(api.GAME_SETTINGS_KEY)).graphicsQuality, 'medium');
});

test('auto quality follows the renderer and lower presets reduce rendering work', async () => {
  const { api } = await loadSettings();
  const high = api.resolveGraphicsProfile('auto', false);
  const softwareAuto = api.resolveGraphicsProfile('auto', true);
  const medium = api.resolveGraphicsProfile('medium', false);
  const low = api.resolveGraphicsProfile('low', false);

  assert.equal(high.active, 'high');
  assert.equal(softwareAuto.active, 'low');
  assert.equal(high.confetti, 900);
  assert.ok(low.confetti < medium.confetti && medium.confetti < high.confetti);
  assert.ok(low.spark < medium.spark && medium.spark < high.spark);
  assert.ok(low.emit < medium.emit && medium.emit < high.emit);
  assert.ok(low.motes < medium.motes && medium.motes < high.motes);
  assert.ok(low.clouds < medium.clouds && medium.clouds < high.clouds);
  for (const key of ['firefly', 'puff', 'bubble', 'petal']) {
    assert.ok(low.magic[key] < medium.magic[key] && medium.magic[key] < high.magic[key]);
  }
  assert.equal(low.shadows, false);
  assert.equal(high.shadows, true);
  assert.equal(medium.shadowMapSize, 1024);
  assert.equal(high.shadowMapSize, 2048);
});

test('resolution caps follow the display density and stay bounded on software renderers', async () => {
  const hw = await loadSettings({ devicePixelRatio: 2, SOFTWARE_GPU: false });
  const high = hw.api.resolveGraphicsProfile('high', false);
  const medium = hw.api.resolveGraphicsProfile('medium', false);
  const low = hw.api.resolveGraphicsProfile('low', false);

  assert.deepEqual({ ...hw.api.graphicsResolution(high) }, { max: 1.75, min: 0.6, start: 1.75 });
  assert.deepEqual({ ...hw.api.graphicsResolution(medium) }, { max: 1, min: 0.5, start: 1 });
  assert.deepEqual({ ...hw.api.graphicsResolution(low) }, { max: 0.65, min: 0.35, start: 0.5 });

  const dpr1 = await loadSettings({ devicePixelRatio: 1, SOFTWARE_GPU: false });
  assert.equal(dpr1.api.graphicsResolution(high).max, 1);

  const sw = await loadSettings({ devicePixelRatio: 2, SOFTWARE_GPU: true });
  assert.equal(sw.api.graphicsResolution(high).max, 0.72);
  assert.equal(sw.api.graphicsResolution(low).max, 0.65);
});
