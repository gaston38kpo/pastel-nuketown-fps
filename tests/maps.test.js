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

test('classic is the default and the large map is a 120x80 four-house town', () => {
  const large = MAP.largeMap;
  assert.equal(MAP.id, 'classic');
  assert.ok(large && large.id === 'grande');
  assert.equal(MAP.lots.length, 2);
  assert.equal(large.lots.length, 4);
  assert.equal(MAP.links.length, MAP.lots.length);
  assert.equal(large.links.length, large.lots.length);
  assert.deepEqual(large.bounds, { minX: -60, maxX: 60, minZ: -40, maxZ: 40 });
  assert.equal(large.spawns.length, 20);
  assert.equal(new Set(large.spawns.map((sp) => `${sp.x},${sp.y},${sp.z}`)).size, 20);
  assert.ok(large.layout.crossStreet, 'large map exposes its cross street layout');
  assert.equal(MAP.layout.crossStreet, null);
});

test('every spawn on every public map stays inside bounds and out of solids', () => {
  for (const map of [MAP, MAP.largeMap, MAP.dust2Map]) {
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
  for (const map of [MAP, MAP.largeMap]) {
    for (const sp of map.spawns) {
      const mate = map.spawns.find((other) =>
        Math.abs(other.x + sp.x) < 1e-6 && Math.abs(other.z + sp.z) < 1e-6);
      assert.ok(mate, `${map.id} spawn ${sp.x},${sp.z} has no rotated counterpart`);
    }
  }
});

test('the classic map still builds a navigable two-level grid', () => {
  const nav = AI.buildNav(MAP);
  assert.ok(nav.nodes.length > 0);
  assert.ok(nav.nodes.some((node) => node.level === 1));
  const ground = nav.nodes.filter((node) => node.level === 0);
  const fraction = ground.length / (nav.width * nav.height);
  assert.ok(fraction > 0.55 && fraction < 0.96, `classic ground fraction ${fraction}`);
});

test('dust2 is a 100x100 two-site arena with de_dust2 rooms and spawns', () => {
  const dust = MAP.dust2Map;
  assert.ok(dust && dust.id === 'dust2');
  assert.equal(dust.name, 'El arenero');
  assert.deepEqual(dust.bounds, { minX: -50, maxX: 50, minZ: -50, maxZ: 50 });
  assert.equal(dust.levels.length, 1);
  assert.ok(dust.spawns.length >= 10);
  assert.equal(new Set(dust.spawns.map((sp) => `${sp.x},${sp.y},${sp.z}`)).size,
    dust.spawns.length);
  const rooms = new Map(dust.layout.rooms.map((room) => [room.id, room]));
  for (const id of ['tspawn', 'previa_oscuro', 'previa_fondo', 'mid', 'oscuro',
    'oscuro_bajo', 'b_site', 'b_doors', 'ct_spawn', 'ct_mid', 'mid_doors',
    'ct_ramp', 'a_site', 'long', 'pit', 'catwalk', 'catwalk_a']) {
    assert.ok(rooms.has(id), `dust2 is missing room ${id}`);
  }
  const a = rooms.get('a_site'), b = rooms.get('b_site');
  assert.ok(a.min[0] > 0 && a.min[1] < -20, 'A site sits north-east');
  assert.ok(b.max[0] < 0 && b.min[1] < -20, 'B site sits north-west');
  assert.ok(rooms.get('tspawn').min[1] > 20, 'T spawn sits south');
  assert.ok(rooms.get('ct_spawn').max[1] < -20, 'CT spawn sits north');
  assert.ok(dust.layout.zones.some((z) => z.id === 'A'));
  assert.ok(dust.layout.zones.some((z) => z.id === 'B'));
  assert.equal(dust.layout.mannequins.length, 0);
});

test('dust2 nav is fully connected from T spawn and A* reaches every callout', () => {
  const dust = MAP.dust2Map;
  const nav = AI.buildNav(dust);
  const start = nav.nearest(dust.spawns[0].x, dust.spawns[0].y, dust.spawns[0].z);
  const queue = [start];
  const seen = new Uint8Array(nav.nodes.length);
  seen[start] = 1;
  for (let head = 0; head < queue.length; head++) {
    for (const edge of nav.nodes[queue[head]].edges) {
      if (!seen[edge.to]) { seen[edge.to] = 1; queue.push(edge.to); }
    }
  }
  for (const node of nav.nodes) {
    assert.equal(seen[node.id], 1, `dust2 unreachable node ${node.id} at ${node.x},${node.z}`);
  }
  for (const room of dust.layout.rooms) {
    const cx = (room.min[0] + room.max[0]) / 2, cz = (room.min[1] + room.max[1]) / 2;
    const goal = nav.nearest(cx, 0, cz);
    assert.ok(goal >= 0, `dust2 no nav node near ${room.id}`);
    const path = nav.findPath(start, goal, 20000);
    assert.ok(path.length >= 2 && path.at(-1).nodeId === goal,
      `dust2 path from T spawn to ${room.id} failed`);
  }
});

test('every large-map floor is spawn-reachable and A* crosses the town', () => {
  const large = MAP.largeMap;
  const nav = AI.buildNav(large);
  const start = nav.nearest(large.spawns[0].x, large.spawns[0].y, large.spawns[0].z);
  const queue = [start];
  const seen = new Uint8Array(nav.nodes.length);
  seen[start] = 1;
  for (let head = 0; head < queue.length; head++) {
    for (const edge of nav.nodes[queue[head]].edges) {
      if (!seen[edge.to]) {
        seen[edge.to] = 1;
        queue.push(edge.to);
      }
    }
  }

  for (const node of nav.nodes) {
    assert.equal(seen[node.id], 1, `unreachable ${node.level ? 'upper' : 'ground'} node ${node.id}`);
  }
  const upper = nav.nodes.find((node) => node.level === 1);
  const upstairs = nav.findPath(start, upper.id, 12000);
  assert.equal(upstairs.at(-1).nodeId, upper.id);
  assert.ok(upstairs.some((waypoint) => waypoint.via === 'stair'));

  let farthest = large.spawns[0];
  for (const spawn of large.spawns) {
    if (Math.hypot(spawn.x - large.spawns[0].x, spawn.z - large.spawns[0].z) >
        Math.hypot(farthest.x - large.spawns[0].x, farthest.z - large.spawns[0].z)) {
      farthest = spawn;
    }
  }
  const goal = nav.nearest(farthest.x, farthest.y, farthest.z);
  const across = nav.findPath(start, goal, 12000);
  assert.equal(across[0].nodeId, start);
  assert.equal(across.at(-1).nodeId, goal);
  assert.ok(across.length >= 2);
});
