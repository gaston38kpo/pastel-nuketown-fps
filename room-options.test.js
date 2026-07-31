'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const Protocol = require('./net-protocol.js');

test('room names and passwords are normalized with strict length limits', () => {
  assert.equal(Protocol.cleanRoomName('  <粉彩>   对战房  '), '粉彩 对战房');
  assert.equal(Protocol.cleanRoomName(null), '');
  assert.equal(
    Array.from(Protocol.cleanRoomName('房'.repeat(80))).length,
    Protocol.MAX_ROOM_NAME_LENGTH
  );

  assert.equal(Protocol.cleanRoomPassword('  密\u0000码 123  '), '密码 123');
  assert.equal(Protocol.cleanRoomPassword(null), '');
  assert.equal(
    Array.from(Protocol.cleanRoomPassword('密'.repeat(80))).length,
    Protocol.MAX_ROOM_PASSWORD_LENGTH
  );
});

test('room options default to public, passwordless and zero bots', () => {
  assert.deepEqual(
    Protocol.sanitizeRoomOptions({ name: '  周末对战  ' }),
    {
      ok: true,
      value: { name: '周末对战', password: '', bots: 0, listed: true },
      error: null
    }
  );

  assert.deepEqual(
    Protocol.sanitizeRoomOptions({
      name: '<训练 房>',
      password: '  甜甜圈  ',
      bots: 2,
      listed: false
    }).value,
    { name: '训练 房', password: '甜甜圈', bots: 2, listed: false }
  );
});

test('room options reject malformed values and out-of-range bot counts', () => {
  const cases = [
    [null, /object/],
    [{}, /name/],
    [{ name: '<>' }, /name/],
    [{ name: '房间', password: {} }, /password/],
    [{ name: '房间', password: 'x'.repeat(Protocol.MAX_ROOM_PASSWORD_LENGTH + 1) }, /too long/],
    [{ name: '房间', bots: -1 }, /bot count/],
    [{ name: '房间', bots: Protocol.MAX_PLAYERS }, /bot count/],
    [{ name: '房间', bots: 1.5 }, /bot count/],
    [{ name: '房间', listed: 'yes' }, /listed/]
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
      name: '  <粉彩房>  ',
      host: ' Nova ',
      players: 2,
      max: 4,
      bots: 1,
      locked: true,
      password: 'never-broadcast-this'
    },
    {
      code: 'BBBBBB',
      name: '零机器人',
      host: 'Host',
      players: 1,
      max: 4,
      bots: 0,
      locked: false
    },
    {
      code: 'CCCCCC',
      name: '坏配置',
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
      name: '粉彩房',
      host: 'Nova',
      players: 2,
      max: 4,
      bots: 1,
      locked: true
    },
    {
      code: 'BBBBBB',
      name: '零机器人',
      host: 'Host',
      players: 1,
      max: 4,
      bots: 0,
      locked: false
    }
  ]);
  assert.equal(JSON.stringify(cleaned).includes('never-broadcast-this'), false);
});
