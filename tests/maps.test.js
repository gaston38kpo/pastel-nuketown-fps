'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AI = require('../src/shared/bots.js');
const MAP = require('../src/shared/mapspec.js');

function spawnBlocked(map, sp) {
  const r = map.actor.radius;
  const y0 = sp.y, y1 = sp.y + map.actor.height;
  for (const s of map.solids) {
    if (s.max[1] <= y0 + 0.015 || s.min[1] >= y1 - 0.015) continue;
    const x = Math.max(s.min[0], Math.min(sp.x, s.max[0]));
    const z = Math.max(s.min[2], Math.min(sp.z, s.max[2]));
    if (Math.hypot(sp.x - x, sp.z - z) < r) return true;
  }
  return false;
}

test('the default map is the large four-house town for 10 players', () => {
  const classic = MAP.classicMap;
  assert.equal(MAP.id, 'grande');
  assert.ok(classic && classic.id === 'classic');
  assert.equal(MAP.lots.length, 4);
  assert.equal(classic.lots.length, 2);
  assert.equal(MAP.links.length, MAP.lots.length);
  assert.equal(classic.links.length, classic.lots.length);

  const width = MAP.bounds.maxX - MAP.bounds.minX;
  const depth = MAP.bounds.maxZ - MAP.bounds.minZ;
  const classicWidth = classic.bounds.maxX - classic.bounds.minX;
  const classicDepth = classic.bounds.maxZ - classic.bounds.minZ;
  assert.ok(width >= classicWidth * 2 && depth >= classicDepth * 2,
    `map span ${width}x${depth} is not at least twice the classic ${classicWidth}x${classicDepth}`);
  assert.ok(MAP.spawns.length >= 10 && MAP.spawns.length > classic.spawns.length);
  assert.ok(MAP.layout.crossStreet, 'large map exposes its cross street layout');
  assert.equal(classic.layout.crossStreet, null);
});

test('every spawn on both town maps stays inside bounds and out of solids', () => {
  for (const map of [MAP, MAP.classicMap]) {
    assert.ok(map.spawns.length >= 10 || map.id === 'classic');
    for (const sp of map.spawns) {
      assert.ok(sp.x >= map.bounds.minX && sp.x <= map.bounds.maxX,
        `${map.id} spawn x ${sp.x} outside bounds`);
      assert.ok(sp.z >= map.bounds.minZ && sp.z <= map.bounds.maxZ,
        `${map.id} spawn z ${sp.z} outside bounds`);
      assert.equal(spawnBlocked(map, sp), false,
        `${map.id} spawn at ${sp.x},${sp.z} intersects a solid`);
    }
  }
});

test('both town maps keep 180-degree rotational spawn symmetry', () => {
  for (const map of [MAP, MAP.classicMap]) {
    for (const sp of map.spawns) {
      const mate = map.spawns.find((other) =>
        Math.abs(other.x + sp.x) < 1e-6 && Math.abs(other.z + sp.z) < 1e-6);
      assert.ok(mate, `${map.id} spawn ${sp.x},${sp.z} has no rotated counterpart`);
    }
  }
});

test('the classic map still builds a navigable two-level grid', () => {
  const classic = MAP.classicMap;
  const nav = AI.buildNav(classic);
  assert.ok(nav.nodes.length > 0);
  assert.ok(nav.nodes.some((node) => node.level === 1));
  const ground = nav.nodes.filter((node) => node.level === 0);
  const fraction = ground.length / (nav.width * nav.height);
  assert.ok(fraction > 0.55 && fraction < 0.96, `classic ground fraction ${fraction}`);
});
