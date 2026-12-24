'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const WebSocket = require('ws');

const Protocol = require('../src/shared/net-protocol.js');

async function startServer(t, options = {}) {
  const { createRelayServer } = await import('../server/server.mjs');
  const relay = createRelayServer({ heartbeatMs: 0, ...options });
  await new Promise((resolve, reject) => {
    relay.server.once('error', reject);
    relay.listen(0, '127.0.0.1', resolve);
  });
  t.after(async () => relay.close());
  return { relay, port: relay.address().port };
}

function client(t, url) {
  const ws = new WebSocket(url);
  const queue = [];
  const waiters = [];

  ws.on('message', (raw) => {
    const message = JSON.parse(raw.toString('utf8'));
    const index = waiters.findIndex((waiter) => waiter.match(message));
    if (index < 0) queue.push(message);
    else {
      const [waiter] = waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    }
  });

  t.after(() => {
    for (const waiter of waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('client closed'));
    }
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.terminate();
  });

  function next(type, timeoutMs = 1500) {
    const match = typeof type === 'function' ? type : (message) => message.t === type;
    const index = queue.findIndex(match);
    if (index >= 0) return Promise.resolve(queue.splice(index, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = {
        match,
        resolve,
        reject,
        timer: setTimeout(() => {
          const at = waiters.indexOf(waiter);
          if (at >= 0) waiters.splice(at, 1);
          reject(new Error(`timed out waiting for ${String(type)}`));
        }, timeoutMs)
      };
      waiters.push(waiter);
    });
  }

  return {
    ws,
    opened: once(ws, 'open'),
    send(message) { ws.send(JSON.stringify(message)); },
    next
  };
}

function input(round, seq) {
  return {
    t: 'input', v: Protocol.VERSION, round, seq,
    fwd: 1, strafe: 0, jump: false, sprint: false, fire: false, aim: false,
    fireSeq: 0, reloadSeq: 0, yaw: 0, pitch: 0, weapon: 'smg'
  };
}

test('password room, safe listing, bot configuration and authoritative relay work end to end', async (t) => {
  let id = 0;
  const { port } = await startServer(t, {
    idFactory: () => `peer-${++id}`,
    roomRandom: () => 0
  });
  const url = `ws://127.0.0.1:${port}/ws`;
  const host = client(t, url);
  const guest = client(t, url);
  const intruder = client(t, url);
  await Promise.all([host.opened, guest.opened, intruder.opened]);

  host.send({
    t: 'create', v: Protocol.VERSION, name: 'usertesting',
    roomName: 'Torneo pastel', password: 'only-us', bots: 0, listed: true
  });
  const created = await host.next('room');
  assert.equal(created.v, Protocol.VERSION);
  assert.equal(created.room, 'AAAAAA');
  assert.deepEqual(created.config, {
    name: 'Torneo pastel', locked: true, bots: 0, max: Protocol.MAX_PLAYERS, map: 'classic'
  });
  await host.next('members');

  const healthResponse = await fetch(`http://127.0.0.1:${port}/api/health`);
  assert.equal(healthResponse.headers.get('cache-control'), 'no-store');
  const health = await healthResponse.json();
  assert.equal(health.multiplayer, 'ready');
  assert.equal(health.websocket, '/ws');
  assert.equal(health.protocolVersion, Protocol.VERSION);

  const pageResponse = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(pageResponse.headers.get('cache-control'), 'no-store, max-age=0');
  assert.equal(pageResponse.headers.get('x-pastel-protocol-version'), String(Protocol.VERSION));
  await pageResponse.body.cancel();
  const listed = await fetch(`http://127.0.0.1:${port}/rooms`).then((response) => response.json());
  assert.deepEqual(listed.rooms, [{
    code: 'AAAAAA', name: 'Torneo pastel', host: 'usertesting', players: 1,
    max: Protocol.MAX_PLAYERS, bots: 0, locked: true, map: 'classic'
  }]);
  assert.equal(JSON.stringify(listed).includes('only-us'), false);
  assert.equal(JSON.stringify(created).includes('only-us'), false);

  intruder.send({ t: 'join', v: Protocol.VERSION + 1, room: 'AAAAAA', name: 'Visitante de versión antigua' });
  const versionError = await intruder.next('error');
  assert.equal(versionError.code, 'version');
  assert.equal(versionError.v, Protocol.VERSION);
  assert.equal(versionError.expected, Protocol.VERSION);
  assert.equal(versionError.received, Protocol.VERSION + 1);

  intruder.send({
    t: 'join', v: Protocol.VERSION, room: 'AAAAAA', name: 'Visitante', password: 'wrong'
  });
  assert.equal((await intruder.next('error')).code, 'wrong-password');

  guest.send({
    t: 'join', v: Protocol.VERSION, room: 'AAAAAA', name: 'Compañero', password: 'only-us'
  });
  const joined = await guest.next('room');
  assert.equal(joined.role, 'guest');
  assert.equal(joined.config.bots, 0);
  assert.equal(joined.members.length, 2);
  assert.equal(JSON.stringify(joined).includes('only-us'), false);
  await Promise.all([host.next('members'), guest.next('members')]);

  guest.send({ t: 'configure', v: Protocol.VERSION, bots: 1 });
  assert.equal((await guest.next('error')).code, 'host-only');

  host.send({ t: 'configure', v: Protocol.VERSION, bots: 1 });
  const [hostConfig, guestConfig] = await Promise.all([
    host.next('config'), guest.next('config')
  ]);
  assert.equal(hostConfig.config.bots, 1);
  assert.deepEqual(guestConfig, hostConfig);

  host.send({ t: 'start', v: Protocol.VERSION });
  const [hostStart, guestStart] = await Promise.all([
    host.next('start'), guest.next('start')
  ]);
  assert.equal(hostStart.round, 1);
  assert.equal(hostStart.members.length, 2);
  assert.equal(hostStart.config.bots, 1);
  assert.deepEqual(guestStart, hostStart);

  const listedDuringMatch = await fetch(`http://127.0.0.1:${port}/rooms`).then((response) => response.json());
  assert.equal(listedDuringMatch.rooms.some((room) => room.code === 'AAAAAA'), true);

  intruder.send({
    t: 'join', v: Protocol.VERSION, room: 'AAAAAA', name: 'Tardío', password: 'only-us'
  });
  const lateJoined = await intruder.next('room');
  assert.equal(lateJoined.role, 'guest');
  assert.equal(lateJoined.started, true);
  assert.equal(lateJoined.round, hostStart.round);
  assert.equal(lateJoined.members.length, 3);
  await Promise.all([host.next('members'), guest.next('members'), intruder.next('members')]);

  guest.send(input(1, 1));
  const relayed = await host.next('input');
  assert.equal(relayed.from, joined.id);
  assert.equal(relayed.seq, 1);

  // RTT probe: guest pings reach the host, the host's pong goes back to that guest.
  guest.send({ t: 'ping', v: Protocol.VERSION, round: 1, id: 7, at: 1234.5 });
  const ping = await host.next('ping');
  assert.equal(ping.from, joined.id);
  assert.equal(ping.id, 7);
  assert.equal(ping.at, 1234.5);
  host.send({ t: 'pong', v: Protocol.VERSION, round: 1, id: 7, at: 1234.5, to: joined.id });
  const pong = await guest.next('pong');
  assert.equal(pong.id, 7);
  assert.equal(pong.at, 1234.5);
  assert.equal(pong.from, created.id);
  // A host cannot ping and a guest cannot answer: rejects wrong roles.
  host.send({ t: 'ping', v: Protocol.VERSION, round: 1, id: 8, at: 1 });
  assert.equal((await host.next('error')).code, 'guest-only');
  guest.send({ t: 'pong', v: Protocol.VERSION, round: 1, id: 8, at: 1, to: joined.id });
  assert.equal((await guest.next('error')).code, 'host-only');

  host.send({
    t: 'snapshot', v: Protocol.VERSION, round: 1, tick: 1,
    time: 0, actors: [], over: false, winner: null
  });
  assert.equal((await guest.next('snapshot')).tick, 1);
  host.send({
    t: 'event', v: Protocol.VERSION, round: 1,
    events: [{ id: 1, kind: 'shot' }]
  });
  assert.equal((await guest.next('event')).events[0].kind, 'shot');

  host.send({ t: 'lobby', v: Protocol.VERSION, round: 1, winner: created.id });
  const lobby = await guest.next('lobby');
  assert.equal(lobby.round, 1);
  assert.equal(lobby.config.bots, 1);

  host.send({ t: 'configure', v: Protocol.VERSION, bots: 2 });
  assert.equal((await host.next('config')).config.bots, 2);
  assert.equal((await guest.next('config')).config.bots, 2);
});

test('old versions, invalid configuration, room closure and capacity rules are rejected safely', async (t) => {
  let id = 0;
  const { port } = await startServer(t, {
    idFactory: () => `safe-${++id}`,
    roomRandom: () => 0
  });
  const url = `ws://127.0.0.1:${port}/ws`;
  const old = client(t, url);
  const host = client(t, url);
  const guest = client(t, url);
  await Promise.all([old.opened, host.opened, guest.opened]);

  old.send({ t: 'create', v: Protocol.VERSION - 1, name: 'Cliente antiguo' });
  assert.equal((await old.next('error')).code, 'version');

  host.send({
    t: 'create', v: Protocol.VERSION, name: 'Anfitrión',
    roomName: '<Sala segura>', password: '', bots: 0, listed: true
  });
  const room = await host.next('room');
  assert.equal(room.config.name, 'Sala segura');
  await host.next('members');

  host.send({ t: 'configure', v: Protocol.VERSION, bots: Protocol.MAX_PLAYERS });
  assert.equal((await host.next('error')).code, 'invalid-bot-count');
  host.send({ t: 'start', v: Protocol.VERSION });
  const soloStart = await host.next('start');
  assert.equal(soloStart.round, 1);
  assert.equal(soloStart.members.length, 1);

  guest.send({ t: 'join', v: Protocol.VERSION, room: room.room, name: 'Compañero', password: '' });
  await guest.next('room');
  await Promise.all([host.next('members'), guest.next('members')]);

  host.ws.close(1000, 'host leaves');
  const closed = await guest.next('room-closed');
  assert.equal(closed.v, Protocol.VERSION);
  assert.equal(closed.t, 'room-closed');
});

test('only usertesting can create or configure rooms with bots', async (t) => {
  let id = 0;
  const { port } = await startServer(t, {
    idFactory: () => `bot-${++id}`,
    roomRandom: () => 0
  });
  const url = `ws://127.0.0.1:${port}/ws`;
  const blocked = client(t, url);
  const host = client(t, url);
  await Promise.all([blocked.opened, host.opened]);

  blocked.send({
    t: 'create', v: Protocol.VERSION, name: 'Jugador',
    roomName: 'Con bots', password: '', bots: 1, listed: true
  });
  assert.equal((await blocked.next('error')).code, 'bots-restricted');

  host.send({
    t: 'create', v: Protocol.VERSION, name: 'Jugador',
    roomName: 'Solo humanos', password: '', bots: 0, listed: true
  });
  const created = await host.next('room');
  assert.equal(created.config.bots, 0);
  await host.next('members');

  host.send({ t: 'configure', v: Protocol.VERSION, bots: 1 });
  assert.equal((await host.next('error')).code, 'bots-restricted');
  host.send({ t: 'configure', v: Protocol.VERSION, bots: 0 });
  assert.equal((await host.next('config')).config.bots, 0);
});
