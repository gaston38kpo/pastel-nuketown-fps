'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const Protocol = require('../src/shared/net-protocol.js');

test('room names and passwords are normalized with strict length limits', () => {
  assert.equal(Protocol.cleanRoomName('  <Pastel>   Sala  '), 'Pastel Sala');
  assert.equal(Protocol.cleanRoomName(null), '');
  assert.equal(
    Array.from(Protocol.cleanRoomName('S'.repeat(80))).length,
    Protocol.MAX_ROOM_NAME_LENGTH
  );

  assert.equal(Protocol.cleanRoomPassword('   cl\u0000ave 123  '), 'clave 123');
  assert.equal(Protocol.cleanRoomPassword(null), '');
  assert.equal(
    Array.from(Protocol.cleanRoomPassword('S'.repeat(80))).length,
    Protocol.MAX_ROOM_PASSWORD_LENGTH
  );
});

test('room options default to public, passwordless and zero bots', () => {
  assert.deepEqual(
    Protocol.sanitizeRoomOptions({ name: '  Partida fin de semana  ' }),
    {
      ok: true,
      value: { name: 'Partida fin de semana', password: '', bots: 0, listed: true, map: 'classic' },
      error: null
    }
  );

  assert.deepEqual(
    Protocol.sanitizeRoomOptions({
      name: '<Entrenamiento  Sala>',
      password: '  donas  ',
      bots: 2,
      listed: false,
      map: 'grande'
    }).value,
    { name: 'Entrenamiento Sala', password: 'donas', bots: 2, listed: false, map: 'grande' }
  );
});

test('map ids default to classic and accept the three public maps', () => {
  assert.deepEqual(Protocol.sanitizeMapId(undefined), {
    ok: true, value: 'classic', error: null
  });
  assert.deepEqual(Protocol.sanitizeMapId('grande'), {
    ok: true, value: 'grande', error: null
  });
  assert.deepEqual(Protocol.sanitizeMapId('dust2'), {
    ok: true, value: 'dust2', error: null
  });
  for (const value of [null, '', 'test', 'CLASSIC', 1, {}, ['classic']]) {
    assert.deepEqual(Protocol.sanitizeMapId(value), {
      ok: false, value: null, error: 'map is not supported'
    });
  }
});

test('room options reject malformed values and out-of-range bot counts', () => {
  const cases = [
    [null, /object/],
    [{}, /name/],
    [{ name: '<>' }, /name/],
    [{ name: 'Sala', password: {} }, /password/],
    [{ name: 'Sala', password: 'x'.repeat(Protocol.MAX_ROOM_PASSWORD_LENGTH + 1) }, /too long/],
    [{ name: 'Sala', bots: -1 }, /bot count/],
    [{ name: 'Sala', bots: Protocol.MAX_PLAYERS }, /bot count/],
    [{ name: 'Sala', bots: 1.5 }, /bot count/],
    [{ name: 'Sala', listed: 'yes' }, /listed/],
    [{ name: 'Sala', map: 'test' }, /map/],
    [{ name: 'Sala', map: null }, /map/]
  ];

  for (const [value, expected] of cases) {
    const checked = Protocol.sanitizeRoomOptions(value);
    assert.equal(checked.ok, false);
    assert.equal(checked.value, null);
    assert.match(checked.error, expected);
  }
});

test('room summaries expose only safe public metadata and never passwords', () => {
  const cleaned = Protocol.cleanRoomSummaries([
    {
      code: 'aaa-aaa',
      name: '  <Sala pastel>  ',
      host: ' Nova ',
      players: 2,
      max: 4,
      bots: 1,
      locked: true,
      map: 'grande',
      password: 'never-broadcast-this'
    },
    {
      code: 'BBBBBB',
      name: 'Sin bots',
      host: 'Host',
      players: 1,
      max: 4,
      bots: 0,
      locked: false
    },
    {
      code: 'CCCCCC',
      name: 'Configuración inválida',
      host: 'Host',
      players: 1,
      max: 4,
      bots: 99,
      locked: false
    }
  ]);

  assert.deepEqual(cleaned, [
    {
      code: 'AAAAAA',
      name: 'Sala pastel',
      host: 'Nova',
      players: 2,
      max: 4,
      bots: 1,
      locked: true,
      map: 'grande'
    },
    {
      code: 'BBBBBB',
      name: 'Sin bots',
      host: 'Host',
      players: 1,
      max: 4,
      bots: 0,
      locked: false,
      map: 'classic'
    }
  ]);
  assert.equal(JSON.stringify(cleaned).includes('never-broadcast-this'), false);
  assert.equal(Protocol.cleanRoomSummaries([{
    code: 'DDDDDD', name: 'Mapa inválido', host: 'Host', players: 1,
    max: 4, bots: 0, locked: false, map: 'test'
  }]).length, 0);
});

test('public room config carries a validated map without exposing secrets', () => {
  assert.deepEqual(
    Protocol.cleanPublicRoomConfig({ name: 'Sala', locked: false, bots: 0, max: 10 }, 1),
    { name: 'Sala', locked: false, bots: 0, max: 10, map: 'classic' }
  );
  assert.deepEqual(
    Protocol.cleanPublicRoomConfig({ name: 'Sala', locked: true, bots: 2, max: 10, map: 'grande' }, 2),
    { name: 'Sala', locked: true, bots: 2, max: 10, map: 'grande' }
  );
  assert.equal(Protocol.cleanPublicRoomConfig({
    name: 'Sala', locked: false, bots: 0, max: 10, map: 'test'
  }, 1), null);
});
