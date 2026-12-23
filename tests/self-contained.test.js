'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');

const read = (file) => readFile(path.join(__dirname, '..', file), 'utf8');

test('multiplayer stays on the current application origin', async () => {
  const client = await read('src/features/network/network.js');

  assert.match(client, /location\.host \+ '\/ws'/);
  assert.match(client, /return netSameOriginURL\(\);/);
  assert.doesNotMatch(client, /relay\.luckeysystems\.com/);
  assert.doesNotMatch(client, /QS\.get\(['"]server['"]\)/);
  assert.doesNotMatch(client, /netNormalizeServer/);
});

test('the application bundles browser assets instead of loading third-party hosts', async () => {
  const [head, build, wrapper, packageJson] = await Promise.all([
    read('src/entry/00-head.html'),
    read('scripts/build.mjs'),
    read('build.sh'),
    read('package.json')
  ]);

  // The inline SVG favicon carries the w3.org XML namespace inside a data URI;
  // it is not a network request, so only external hosts count here.
  const headWithoutDataUris = head.replace(/data:image\/svg\+xml[^"]*/g, '');
  assert.doesNotMatch(headWithoutDataUris, /https?:\/\//);
  assert.doesNotMatch(build, /https?:\/\//);
  assert.match(build, /node_modules\/three\/build\/three\.min\.js/);
  assert.match(wrapper, /scripts\/build\.mjs/);
  assert.equal(JSON.parse(packageJson).dependencies.three, '0.128.0');
});

test('the cross-platform build check matches the committed bundle', () => {
  const output = execFileSync(process.execPath, ['scripts/build.mjs', '--check'], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8'
  });
  assert.match(output, /index\.html is current/);
});

test('the same server exposes health, room discovery and websocket upgrade routes', async () => {
  const server = await read('server/server.mjs');

  assert.match(server, /pathname === '\/api\/health'/);
  assert.match(server, /pathname === '\/rooms'/);
  assert.match(server, /pathname !== '\/ws'/);
  assert.match(server, /multiplayer: 'ready'/);
});

test('menus keep unique controls and never put room passwords in invite links', async () => {
  const [body, main, network] = await Promise.all([
    read('src/entry/01-body.html'),
    read('src/entry/main.js'),
    read('src/features/network/network.js')
  ]);

  const ids = Array.from(body.matchAll(/\bid="([^"]+)"/g), (match) => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  assert.deepEqual(duplicates, []);
  assert.equal(ids.filter((id) => id === 'quitGame').length, 1);
  assert.equal(
    (main.match(/quitGame'\)\.addEventListener/g) || []).length,
    1
  );

  const copyStart = network.indexOf("document.getElementById('copyRoom')");
  assert.notEqual(copyStart, -1);
  const inviteBlock = network.slice(copyStart, copyStart + 700);
  assert.match(inviteBlock, /searchParams\.set\('room', NET\.room\)/);
  assert.doesNotMatch(inviteBlock, /password/i);
});

test('the testing map stays hidden in the map list and bot matches stay gated to usertesting', async () => {
  const [body, head, network] = await Promise.all([
    read('src/entry/01-body.html'),
    read('src/entry/00-head.html'),
    read('src/features/network/network.js')
  ]);

  const selectStart = body.indexOf('<select id="mapSelect"');
  const selectEnd = body.indexOf('</select>', selectStart);
  const mapSelect = body.slice(selectStart, selectEnd);
  assert.ok(selectStart >= 0 && selectEnd > selectStart);
  for (const map of ['classic', 'grande', 'dust2']) {
    assert.match(mapSelect, new RegExp(`<option value="${map}"`));
  }
  assert.match(mapSelect, /<option value="test" hidden>/);
  assert.doesNotMatch(body, /id="testMapToggle"/);

  assert.match(head, /#menu:not\(\.pause\) #play\.bot-match-locked\{display:none\}/);
  assert.match(head, /#menu\.local-only-map \.menu-row,#menu\.local-only-map \.rooms\{display:none\}/);
  assert.match(network, /bots: isTestUserName\(name\) \?/);
  assert.match(network, /TEST_USER = active/);
  assert.match(network, /testMapOption\.hidden = !active/);
});

test('room creation settings open only after choosing create room', async () => {
  const [body, network] = await Promise.all([
    read('src/entry/01-body.html'),
    read('src/features/network/network.js')
  ]);

  const menuStart = body.indexOf('<div id="menu"');
  const panelStart = body.indexOf('<div id="createRoomPanel"');
  assert.ok(menuStart >= 0 && panelStart > menuStart);
  const homeMenu = body.slice(menuStart, panelStart);
  assert.match(homeMenu, /id="hostGame"/);
  assert.match(homeMenu, /id="joinGame"/);
  assert.doesNotMatch(homeMenu, /id="roomCode"/);
  assert.doesNotMatch(homeMenu, /id="joinPassword"/);
  assert.doesNotMatch(homeMenu, /id="createRoomName"/);
  assert.doesNotMatch(homeMenu, /id="createRoomPassword"/);
  assert.doesNotMatch(homeMenu, /id="createBotCount"/);
  assert.doesNotMatch(homeMenu, /id="roomPublic"/);

  const panelEnd = body.indexOf('<div id="joinRoomPanel"', panelStart);
  const createPanel = body.slice(panelStart, panelEnd);
  assert.match(createPanel, /id="createRoomPanel"[^>]*hidden/);
  assert.match(createPanel, /id="createRoomName"/);
  assert.match(createPanel, /id="createRoomPassword"/);
  assert.match(createPanel, /id="createBotCount"/);
  assert.match(createPanel, /id="roomPublic"/);
  assert.match(createPanel, /id="createRoomCancel"/);
  assert.match(createPanel, /id="createRoomConfirm"/);

  const joinPanelEnd = body.indexOf('<div id="lobby"', panelEnd);
  const joinPanel = body.slice(panelEnd, joinPanelEnd);
  assert.match(joinPanel, /id="joinRoomPanel"[^>]*hidden/);
  assert.match(joinPanel, /id="roomCode"/);
  assert.match(joinPanel, /id="joinPassword"/);
  assert.match(joinPanel, /id="joinRoomCancel"/);
  assert.match(joinPanel, /id="joinRoomConfirm"/);

  assert.match(network, /hostGame'\)\.addEventListener\('click',[\s\S]{0,500}createPanel\.hidden = false/);
  assert.match(network, /createCancel\.addEventListener\('click',[\s\S]{0,300}createPanel\.hidden = true/);
  assert.match(network, /createConfirm\.addEventListener\('click', \(\) => netConnect\('create'\)\)/);
  assert.match(network, /joinGame'\)\.addEventListener\('click', \(\) => netOpenJoinPanel/);
  assert.match(network, /joinConfirm\.addEventListener\('click', \(\) => netConnect\('join'/);
});
