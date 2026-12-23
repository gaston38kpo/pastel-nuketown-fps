/* =====================================================================
   PASTEL ITO — SHARED MAP SPEC  (contract file; do not restructure)
   =====================================================================
   Consumed by BOTH:
     - index.html   (renderer + engine)   -> globalThis.PASTEL_ITO_MAP
     - bots.js      (nav + AI)            -> require('./mapspec.js')

   COORDINATES
     Y is up, meters. Street runs along X. Maps are 180deg-rotationally
     symmetric about the origin (classic two-house layout): lots are emitted
     in House A local coordinates and rotated/translated per lot.

     Default map "classic": x in [-30, 30], z in [-20, 20], two houses.
     Large map "grande" (?map=grande): x in [-60, 60], z in [-40, 40],
     four houses around a central crossroads.
     y = 0 ground, 3.3 = upper floor, 6.6 = roof top

   DATA
     solids    [{min:[x,y,z], max:[x,y,z], mat, house?}]  block movement
     platforms [{min:[x,z], max:[x,z], y}]                walkable tops
     links     [{a:[x,y,z], b:[x,y,z], w}]                stairs (2-way)
     spawns    [{x,y,z,yaw}]
     bounds    {minX,maxX,minZ,maxZ}
     lots      [{dx,dz,flip,style}]  house placements used by the renderer
     layout    visual metadata (streets, lawns, vehicles, props)
   ===================================================================== */
(function (root, factory) {
  const maps = factory();
  /* `?map=grande` loads the large town, `?map=test` the hidden testing
     arena. The original classic town is the default. The map is chosen once
     at parse time because this file loads before the engine. */
  let requested = null;
  try {
    requested = typeof location !== 'undefined' &&
      new URLSearchParams(location.search).get('map');
  } catch (e) {}
  if (typeof module !== 'undefined' && module.exports) {
    const exported = maps.classic;
    Object.defineProperty(exported, 'testMap', { value: maps.test, enumerable: false });
    Object.defineProperty(exported, 'largeMap', { value: maps.grande, enumerable: false });
    module.exports = exported;
  }
  if (root) {
    root.PASTEL_ITO_MAP = requested === 'test' ? maps.test
      : (requested === 'grande' ? maps.grande : maps.classic);
    root.PASTEL_ITO_MAPS = { main: maps.classic, classic: maps.classic, grande: maps.grande, test: maps.test };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const W = 0.3;      // wall thickness
  const H0 = 3.0;     // ground-floor ceiling height
  const SLAB = 0.3;   // floor slab thickness
  const F1 = H0 + SLAB;   // 3.3 upper floor level
  const H1 = 6.3;     // upper ceiling
  const ROOF = 6.6;

  /* =====================================================================
     TOWN BUILDER — shared by the classic map and the large map. Every
     house is emitted in House A local coordinates (x[-12,4], z[-18,-7])
     and placed by its lot transform: rotate 180deg when flip is set, then
     translate by (dx, dz).
     ===================================================================== */
  function buildTown(config) {
    const solids = [];
    const platforms = [];
    const links = [];
    const spawns = [];

    function placePoint(lot, x, z) {
      return lot.flip ? [lot.dx - x, lot.dz - z] : [lot.dx + x, lot.dz + z];
    }
    function placeBox(lot, x0, y0, z0, x1, y1, z1, mat, house) {
      const ax = lot.flip ? lot.dx - x1 : lot.dx + x0;
      const bx = lot.flip ? lot.dx - x0 : lot.dx + x1;
      const az = lot.flip ? lot.dz - z1 : lot.dz + z0;
      const bz = lot.flip ? lot.dz - z0 : lot.dz + z1;
      solids.push({
        min: [ax, y0, az], max: [bx, y1, bz],
        mat: mat || 'wall', house: house || null
      });
    }
    function emitHouse(lot) {
      const hc = lot.style;
      const box = (x0, y0, z0, x1, y1, z1, mat, house) =>
        placeBox(lot, x0, y0, z0, x1, y1, z1, mat, house);
      const plat = (x0, z0, x1, z1, y) => {
        const a = placePoint(lot, x0, z0), b = placePoint(lot, x1, z1);
        platforms.push({
          min: [Math.min(a[0], b[0]), Math.min(a[1], b[1])],
          max: [Math.max(a[0], b[0]), Math.max(a[1], b[1])],
          y: y
        });
      };
      const link = (ax, ay, az, bx, by, bz, w) => {
        const a = placePoint(lot, ax, az), b = placePoint(lot, bx, bz);
        links.push({ a: [a[0], ay, a[1]], b: [b[0], by, b[1]], w: w || 1.6 });
      };

      const X0 = -12, X1 = 4, ZB = -18, ZF = -7;

      // ---- ground floor shell (y 0..H0) ----
      // front (street-facing) wall, door gap x[-5.5,-3.5]
      box(X0, 0, ZF - W, -5.5, H0, ZF, 'house', hc);
      box(-3.5, 0, ZF - W, X1, H0, ZF, 'house', hc);
      box(-5.5, 2.25, ZF - W, -3.5, H0, ZF, 'house', hc);   // door header
      // back wall, door gap x[-1.5,0.5]
      box(X0, 0, ZB, -1.5, H0, ZB + W, 'house', hc);
      box(0.5, 0, ZB, X1, H0, ZB + W, 'house', hc);
      box(-1.5, 2.25, ZB, 0.5, H0, ZB + W, 'house', hc);
      // west wall, side opening z[-13.5,-11.5]
      box(X0, 0, ZB, X0 + W, H0, -13.5, 'house', hc);
      box(X0, 0, -11.5, X0 + W, H0, ZF, 'house', hc);
      box(X0, 2.25, -13.5, X0 + W, H0, -11.5, 'house', hc);
      // east wall solid
      box(X1 - W, 0, ZB, X1, H0, ZF, 'house', hc);
      // interior dividers
      box(-5.5, 0, ZB, -5.2, H0, -12.5, 'trim', hc);
      box(-5.5, 0, -12.8, -1.0, H0, -12.5, 'trim', hc);

      // ---- staircase: rises along -Z, bottom z=-12.5 -> top z=-16.2 ----
      const SX0 = 1.6, SX1 = 3.7, STEPS = 9;
      const sz0 = -12.5, sz1 = -16.2;
      for (let i = 0; i < STEPS; i++) {
        const za = sz0 + (sz1 - sz0) * (i / STEPS);
        const zb = sz0 + (sz1 - sz0) * ((i + 1) / STEPS);
        const top = F1 * ((i + 1) / STEPS);
        box(SX0, 0, Math.min(za, zb), SX1, top, Math.max(za, zb), 'stair', hc);
      }
      link((SX0 + SX1) / 2, 0, -11.9, (SX0 + SX1) / 2, F1, -16.8, 1.8);

      // ---- upper floor slab (hole over the stairwell) ----
      box(X0, H0, ZB, SX0, F1, ZF, 'slab', hc);
      box(SX0, H0, ZB, X1, F1, sz1, 'slab', hc);
      box(SX0, H0, sz0, X1, F1, ZF, 'slab', hc);
      plat(X0, ZB, SX0, ZF, F1);
      plat(SX0, ZB, X1, sz1, F1);
      plat(SX0, sz0, X1, ZF, F1);

      // ---- upper floor shell (y F1..H1) ----
      // front wall, balcony doorway gap x[-9,-1]
      box(X0, F1, ZF - W, -9, H1, ZF, 'house', hc);
      box(-1, F1, ZF - W, X1, H1, ZF, 'house', hc);
      box(-9, F1 + 2.25, ZF - W, -1, H1, ZF, 'house', hc);
      // back wall with a drop-out window gap x[-6,-3] (jump down to alley)
      box(X0, F1, ZB, -6, H1, ZB + W, 'house', hc);
      box(-3, F1, ZB, X1, H1, ZB + W, 'house', hc);
      box(-6, F1 + 1.9, ZB, -3, H1, ZB + W, 'house', hc);
      // west wall, upper opening z[-14,-12]
      box(X0, F1, ZB, X0 + W, H1, -14, 'house', hc);
      box(X0, F1, -12, X0 + W, H1, ZF, 'house', hc);
      box(X0, F1 + 1.9, -14, X0 + W, H1, -12, 'house', hc);
      // east wall solid
      box(X1 - W, F1, ZB, X1, H1, ZF, 'house', hc);
      // upper divider
      box(-4.0, F1, ZB, -3.7, H1, -13.0, 'trim', hc);

      // ---- roof ----
      box(X0, H1, ZB, X1, ROOF, ZF, 'roof', hc);

      // ---- porch + balcony ----
      const PZ0 = ZF, PZ1 = ZF + 1.7;
      box(-10, H0, PZ0, 2, F1, PZ1, 'slab', hc);
      plat(-10, PZ0, 2, PZ1, F1);
      box(-10, 0, PZ1 - 0.45, -9.55, H0, PZ1, 'post', hc);
      box(1.55, 0, PZ1 - 0.45, 2, H0, PZ1, 'post', hc);
      box(-10, F1, PZ1 - 0.14, 2, F1 + 1.0, PZ1, 'rail', hc);
      box(-10, F1, PZ0, -9.86, F1 + 1.0, PZ1, 'rail', hc);
      box(1.86, F1, PZ0, 2, F1 + 1.0, PZ1, 'rail', hc);
      box(-6.2, 0, PZ1, -2.8, 0.25, PZ1 + 0.7, 'trim', hc);

      // ---- front-yard picket fences (waist high, cover) ----
      box(-17.5, 0, PZ1 + 0.5, -10.5, 1.15, PZ1 + 0.68, 'picket', hc);
      box(2.5, 0, PZ1 + 0.5, 8.5, 1.15, PZ1 + 0.68, 'picket', hc);
      box(-17.68, 0, -12.5, -17.5, 1.15, PZ1 + 0.68, 'picket', hc);
      box(8.32, 0, -12.5, 8.5, 1.15, PZ1 + 0.68, 'picket', hc);
    }

    for (const lot of config.lots) emitHouse(lot);

    /* ===================================================================
       STREET FURNITURE / VEHICLES  (AABBs shifted like their meshes)
       =================================================================== */
    const veh = config.vehicles;
    solids.push({ min: [-27 + veh.bus.dx, 0, -2.4 + veh.bus.dz],
                  max: [-16.5 + veh.bus.dx, 3.0, 2.4 + veh.bus.dz], mat: 'bus' });
    solids.push({ min: [17 + veh.truck.dx, 0, -2.1 + veh.truck.dz],
                  max: [25 + veh.truck.dx, 2.0, 2.1 + veh.truck.dz], mat: 'truck' });

    const cover = config.cover;
    for (const [x0, z0, x1, z1, h] of cover) {
      solids.push({ min: [x0, 0, z0], max: [x1, h, z1], mat: 'crate' });
      solids.push({ min: [-x1, 0, -z1], max: [-x0, h, -z0], mat: 'crate' });
    }

    /* ===================================================================
       PERIMETER
       =================================================================== */
    const B = config.bounds;
    const PH = 4.5;
    solids.push({ min: [B.minX - 0.6, 0, B.minZ - 0.6], max: [B.minX, PH, B.maxZ + 0.6], mat: 'perimeter' });
    solids.push({ min: [B.maxX, 0, B.minZ - 0.6], max: [B.maxX + 0.6, PH, B.maxZ + 0.6], mat: 'perimeter' });
    solids.push({ min: [B.minX, 0, B.minZ - 0.6], max: [B.maxX, PH, B.minZ], mat: 'perimeter' });
    solids.push({ min: [B.minX, 0, B.maxZ], max: [B.maxX, PH, B.maxZ + 0.6], mat: 'perimeter' });

    /* ===================================================================
       SPAWNS — mirrored end clusters; yaw 0 faces +X (contract yaw).
       =================================================================== */
    for (const [x, z, yaw] of config.spawnBase) {
      spawns.push({ x: x, y: 0, z: z, yaw: yaw });
      spawns.push({ x: -x, y: 0, z: -z, yaw: yaw + Math.PI });
    }

    const layout = Object.assign({}, config.layout, {
      mannequins: (config.layout.mannequinsBase || []).flatMap(([x, z, yaw]) =>
        [[x, z, yaw], [-x, -z, yaw + Math.PI]])
    });

    return {
      id: config.id,
      name: config.name,
      solids: solids,
      platforms: platforms,
      links: links,
      spawns: spawns,
      bounds: B,
      levels: [0, F1],
      consts: { W: W, H0: H0, SLAB: SLAB, F1: F1, H1: H1, ROOF: ROOF },
      lots: config.lots,
      layout: layout,
      // canonical player/bot collision cylinder + eye height
      actor: { radius: 0.38, height: 1.8, eye: 1.62, step: 0.55 }
    };
  }

  /* =====================================================================
     CLASSIC MAP — the original two-house layout and default town.
     ===================================================================== */
  function buildClassicMap() {
    return buildTown({
      id: 'classic',
      name: 'Ito clásico',
      bounds: { minX: -30, maxX: 30, minZ: -20, maxZ: 20 },
      lots: [
        { dx: 0, dz: 0, flip: false, style: 'A' },   // House A — north
        { dx: 0, dz: 0, flip: true, style: 'B' }     // House B — south
      ],
      vehicles: { bus: { dx: 0, dz: 0 }, truck: { dx: 0, dz: 0 } },
      cover: [
        [-4.6, -2.6, -3.0, -1.0, 1.6],
        [-14.5, 3.2, -12.9, 4.8, 1.5],
        [-9.0, -5.0, -7.6, -3.6, 1.2],
        [-20.5, -5.6, -19.1, -4.2, 1.5],
        [-15.5, -9.5, -14.1, -8.1, 1.2]
      ],
      spawnBase: [
        [-28.0, -9.0, 0.2], [-28.5, 6.0, -0.2], [-24.0, -14.5, 0.6],
        [-25.0, 13.5, -0.6], [-28.8, 0.0, 0.0], [-21.0, -16.5, 0.5],
        [-19.0, 9.0, -0.4]
      ],
      layout: {
        lawns: [
          [-18.5, -12.5, 8.5, -5.3], [-30, -12.5, -18.5, -5.3], [8.5, -12.5, 30, -5.3],
          [-8.5, 5.3, 18.5, 12.5], [18.5, 5.3, 30, 12.5], [-30, 5.3, -8.5, 12.5]
        ],
        mainStreet: { z0: -4, z1: 4, walkOuter: 5.5 },
        crossStreet: null,
        vehicles: { bus: { dx: 0, dz: 0 }, truck: { dx: 0, dz: 0 } },
        poles: [[-24, 6.6], [-8, 6.6], [8, 6.6], [24, 6.6]],
        tower: { x: -6, z: -74, h: 34 },
        sign: { x: 28.5, z: -8.5 },
        petals: [[-27.5, 0, 0xffc9dc], [27.5, 0, 0xc9e8ff]],
        mannequinsBase: [
          [-8.5, -5.9, 0.3], [1.2, -5.9, -0.6], [-14.5, -8.5, 1.2], [6.2, -9.4, 2.4],
          [-19.5, 2.0, 1.9], [-2.5, 1.4, 0.8], [10.5, -3.2, 3.6]
        ]
      }
    });
  }

  /* =====================================================================
     GRANDE MAP — the selectable 10-player town. 120x80 m (4x the classic
     area): four two-storey houses around a central crossroads, a long
     avenue, expanded yards and backyards, 20 mirrored spawns.
     ===================================================================== */
  function buildGrandeMap() {
    return buildTown({
      id: 'grande',
      name: 'Avenida grande',
      bounds: { minX: -60, maxX: 60, minZ: -40, maxZ: 40 },
      lots: [
        { dx: -26, dz: 0, flip: false, style: 'A' },  // north-west
        { dx: 26, dz: 0, flip: true, style: 'A' },    // south-east (rotated pair)
        { dx: 26, dz: 0, flip: false, style: 'B' },   // north-east
        { dx: -26, dz: 0, flip: true, style: 'B' }    // south-west (rotated pair)
      ],
      vehicles: { bus: { dx: -28, dz: 0 }, truck: { dx: 28, dz: 0 } },
      cover: [
        [-10.0, -2.4, -8.2, -0.6, 1.6],
        [-31.0, 1.8, -29.4, 3.4, 1.5],
        [-42.6, -3.4, -41.0, -1.8, 1.5],
        [-11.0, -16.0, -9.2, -14.2, 1.8],
        [-34.0, -30.0, -32.2, -28.2, 1.6],
        [18.0, -30.0, 20.0, -28.0, 1.5],
        [-48.0, -12.0, -46.2, -10.2, 1.6],
        [-2.4, -34.0, -0.6, -32.2, 1.4],
        [-3.4, -25.0, -1.6, -23.2, 1.5],
        [-18.0, 2.2, -16.4, 3.8, 1.2]
      ],
      spawnBase: [
        [-57.5, -9.0, 0.2], [-58.0, 6.0, -0.2], [-55.0, -14.5, 0.6],
        [-56.0, 13.5, -0.6], [-58.8, 0.0, 0.0], [-50.0, -16.5, 0.5],
        [-48.0, 9.0, -0.4], [-44.0, 30.0, -0.9], [-46.0, -30.0, 0.9],
        [-10.0, 30.0, -1.0]
      ],
      layout: {
        lawns: [
          [-58.5, -39.0, 58.5, -7.7],
          [-58.5, 7.7, 58.5, 39.0]
        ],
        mainStreet: { z0: -4, z1: 4, walkOuter: 5.5 },
        crossStreet: { x0: -4, x1: 4, walkOuter: 5.5 },
        vehicles: { bus: { dx: -28, dz: 0 }, truck: { dx: 28, dz: 0 } },
        poles: [[-52, 6.6], [-42, 6.6], [-10, 6.6], [10, 6.6], [42, 6.6], [52, 6.6]],
        tower: { x: 0, z: -82, h: 38 },
        sign: { x: 53, z: -11 },
        petals: [[-57.5, 0, 0xffc9dc], [57.5, 0, 0xc9e8ff]],
        mannequinsBase: [
          [-9.0, -9.0, 0.4], [2.0, -9.2, -0.4], [-9.0, 9.0, 1.2], [9.5, 9.0, 2.4],
          [-20.0, 2.0, 1.9], [-2.5, 1.6, 0.8], [11.0, -3.2, 3.6], [-34.0, 26.0, 1.0]
        ]
      }
    });
  }

  /* =====================================================================
     TEST MAP — a small, flat, predictable arena for the hidden testing
     tools (?map=test). Open shooting lane, a few known-size obstacle
     boxes, a stepped deck at the back, and eight dummy pads facing the
     player spawn. spawns[0] is the player pad; the rest are bot pads.
     ===================================================================== */
  function buildTestMap() {
    const bounds = { minX: -16, maxX: 16, minZ: -12, maxZ: 12 };
    const PH = 4.5;
    const tSolids = [];
    const box = (x0, y0, z0, x1, y1, z1, mat) =>
      tSolids.push({ min: [x0, y0, z0], max: [x1, y1, z1], mat: mat || 'crate' });

    // perimeter walls
    box(bounds.minX - 0.6, 0, bounds.minZ - 0.6, bounds.minX, PH, bounds.maxZ + 0.6, 'perimeter');
    box(bounds.maxX, 0, bounds.minZ - 0.6, bounds.maxX + 0.6, PH, bounds.maxZ + 0.6, 'perimeter');
    box(bounds.minX, 0, bounds.minZ - 0.6, bounds.maxX, PH, bounds.minZ, 'perimeter');
    box(bounds.minX, 0, bounds.maxZ, bounds.maxX, PH, bounds.maxZ + 0.6, 'perimeter');

    // known-size obstacles (the centre lane stays clear to the dummy pads)
    box(-14.5, 0, 4.0, -13.0, 0.5, 5.5, 'crate');       // step-height (climbable)
    box(13.0, 0, 4.0, 14.5, 0.5, 5.5, 'crate');
    box(-11.0, 0, 6.0, -10.0, 0.5, 7.0, 'crate');       // low crouch cover
    box(10.0, 0, 6.0, 11.0, 0.5, 7.0, 'crate');
    box(-14.5, 0, -8.0, -13.0, 2.2, -6.5, 'crate');     // tall pillars
    box(13.0, 0, -8.0, 14.5, 2.2, -6.5, 'crate');
    box(-10.0, 0, -1.5, -9.0, 1.1, -0.5, 'crate');      // waist-high cover crates
    box(9.0, 0, -1.5, 10.0, 1.1, -0.5, 'crate');
    // stepped deck at the back: three 0.4m rises up to a 1.2m top
    box(-3.0, 0, -11.0, 3.0, 1.2, -8.0, 'slab');
    box(-2.0, 0, -8.0, 2.0, 0.8, -7.4, 'stair');
    box(-2.0, 0, -7.4, 2.0, 0.4, -6.8, 'stair');

    const tSpawns = [{ x: 0, y: 0, z: 9, yaw: -Math.PI / 2 }];
    const dummyYaw = Math.PI / 2;                       // contract yaw: face +Z
    for (const [x, z] of [[-9, 2], [-3, 2], [3, 2], [9, 2],
                          [-7.5, -5], [-2.5, -5], [2.5, -5], [7.5, -5]]) {
      tSpawns.push({ x: x, y: 0, z: z, yaw: dummyYaw });
    }

    return {
      id: 'test', test: true,
      solids: tSolids,
      platforms: [],
      links: [],
      spawns: tSpawns,
      bounds: bounds,
      levels: [0],
      consts: { W: W, H0: H0, SLAB: SLAB, F1: F1, H1: H1, ROOF: ROOF },
      actor: { radius: 0.38, height: 1.8, eye: 1.62, step: 0.55 }
    };
  }

  return {
    grande: buildGrandeMap(),
    classic: buildClassicMap(),
    test: buildTestMap()
  };
});
