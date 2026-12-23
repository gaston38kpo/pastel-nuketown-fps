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
     Arenero map "dust2" (?map=dust2): x in [-50, 50], z in [-50, 50],
     a flat two-site arena following de_dust2's lanes and dimensions.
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
  /* `?map=grande` loads the large town, `?map=dust2` the El arenero arena
     and `?map=test` the hidden testing arena. The original classic town is
     the default. The map is chosen once at parse time because this file
     loads before the engine. */
  let requested = null;
  try {
    requested = typeof location !== 'undefined' &&
      new URLSearchParams(location.search).get('map');
  } catch (e) {}
  if (typeof module !== 'undefined' && module.exports) {
    const exported = maps.classic;
    Object.defineProperty(exported, 'testMap', { value: maps.test, enumerable: false });
    Object.defineProperty(exported, 'largeMap', { value: maps.grande, enumerable: false });
    Object.defineProperty(exported, 'dust2Map', { value: maps.dust2, enumerable: false });
    module.exports = exported;
  }
  if (root) {
    root.PASTEL_ITO_MAP = requested === 'test' ? maps.test
      : (requested === 'grande' ? maps.grande
      : (requested === 'dust2' ? maps.dust2 : maps.classic));
    root.PASTEL_ITO_MAPS = {
      main: maps.classic, classic: maps.classic, grande: maps.grande,
      dust2: maps.dust2, test: maps.test
    };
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
     ARENERO MAP ("El arenero", id dust2) — a 100x100 m pastel take on
     de_dust2. Playable floors are painted on a 2 m cell grid and the wall
     mass is merged into the complement, so every lane, site, pasillo and
     doorway below is the single source of truth for collision, bot
     navigation and the renderer.
     Routes (north = -Z):
       T spawn -> Previa de oscuro -> Oscuro -> B site
       T spawn -> Previa de oscuro -> Tubo oeste -> B site
       Oscuro <-> Oscuro bajo <-> Medio
       Oscuro <-> Paso de oscuro <-> Medio CT
       T spawn -> Medio -> Puerta medio -> Medio CT -> Base CT
       Base CT <-> Puerta B <-> B site, Base CT <-> Rampa CT <-> A site
       Base CT <-> Paso de B <-> B site, Base CT <-> Paso de A norte <-> A site
       Medio CT <-> Paso de A <-> A site
       T spawn -> Previa de fondo -> Fondo/Larga -> A site
       Fondo/Larga <-> Fosa <-> A site, Fondo/Larga <-> Casita/Baranda <-> Medio
       Medio <-> Paso de largo <-> Fondo/Larga
       Casita/Baranda <-> Subida A <-> A site
     ===================================================================== */
  function buildDust2Map() {
    const N = 50;
    const CS = 2;
    const bounds = { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
    const walk = new Uint8Array(N * N);
    const rooms = [];

    function carve(id, name, ix0, iz0, ix1, iz1, kind) {
      for (let iz = iz0; iz < iz1; iz++)
        for (let ix = ix0; ix < ix1; ix++) walk[iz * N + ix] = 1;
      rooms.push({
        id: id, name: name, kind: kind,
        min: [-50 + ix0 * CS, -50 + iz0 * CS],
        max: [-50 + ix1 * CS, -50 + iz1 * CS]
      });
    }

    // --- T side (south) ---
    carve('tspawn', 'Base T', 19, 41, 31, 48, 'spawn');
    carve('previa_oscuro', 'Previa de oscuro', 3, 42, 19, 46, 'road');
    carve('previa_fondo', 'Previa de fondo', 31, 42, 44, 47, 'road');
    carve('mid', 'Medio', 23, 21, 27, 41, 'road');
    // --- west: tunnels + B ---
    carve('oscuro', 'Oscuro', 5, 13, 10, 42, 'tunnel');
    carve('oscuro_bajo', 'Oscuro bajo', 10, 27, 23, 30, 'tunnel');
    carve('b_site', 'Sitio B', 3, 2, 18, 13, 'site');
    // --- centre/north: CT ---
    carve('b_doors', 'Puerta B', 18, 5, 21, 9, 'indoor');
    carve('ct_spawn', 'Base CT', 21, 3, 31, 10, 'spawn');
    carve('ct_mid', 'Medio CT', 23, 10, 27, 20, 'road');
    carve('mid_doors', 'Puerta medio', 24, 20, 26, 21, 'indoor');
    carve('ct_ramp', 'Rampa CT', 31, 5, 35, 9, 'road');
    // --- east: A + long + catwalk ---
    carve('a_site', 'Sitio A', 35, 2, 47, 15, 'site');
    carve('long', 'Fondo / Larga', 40, 15, 44, 42, 'road');
    carve('pit', 'Fosa', 44, 15, 48, 22, 'road');
    carve('catwalk', 'Baranda / Casita', 27, 23, 40, 26, 'road');
    carve('catwalk_a', 'Subida A', 35, 15, 39, 23, 'road');

    // --- extra corridors: parallel loops and short cuts between lanes ---
    carve('tubo_oeste', 'Tubo oeste', 1, 12, 4, 43, 'tunnel');
    carve('tubo_oeste_boca', 'Boca del tubo', 1, 12, 5, 15, 'tunnel');
    carve('tubo_oeste_sur', 'Boca sur del tubo', 1, 42, 6, 45, 'tunnel');
    carve('paso_oscuro', 'Paso de oscuro', 10, 17, 23, 20, 'road');
    carve('paso_a', 'Paso de A', 27, 12, 35, 15, 'road');
    carve('paso_largo', 'Paso de largo', 27, 31, 40, 34, 'road');
    carve('paso_b_norte', 'Paso de B', 18, 2, 21, 5, 'road');
    carve('paso_a_norte', 'Paso de A norte', 31, 2, 35, 5, 'road');

    /* ---- wall mass = every cell not carved above, merged greedily ---- */
    const solids = [];
    const used = new Uint8Array(N * N);
    const WALL_H = 4.6, TALL_H = 6.4;
    for (let iz = 0; iz < N; iz++) {
      for (let ix = 0; ix < N; ix++) {
        const i = iz * N + ix;
        if (walk[i] || used[i]) continue;
        let w = 1;
        while (ix + w < N && !walk[iz * N + ix + w] && !used[iz * N + ix + w]) w++;
        let h = 1;
        grow: while (iz + h < N) {
          for (let k = ix; k < ix + w; k++) {
            const j = (iz + h) * N + k;
            if (walk[j] || used[j]) break grow;
          }
          h++;
        }
        for (let zz = iz; zz < iz + h; zz++)
          for (let xx = ix; xx < ix + w; xx++) used[zz * N + xx] = 1;
        const x0 = -50 + ix * CS, x1 = -50 + (ix + w) * CS;
        const z0 = -50 + iz * CS, z1 = -50 + (iz + h) * CS;
        const thick = Math.min(x1 - x0, z1 - z0);
        // thick masses read as taller sandstone buildings, thin strips as walls
        solids.push({
          min: [x0, 0, z0],
          max: [x1, thick >= 4 ? TALL_H : WALL_H, z1],
          mat: 'sandstone'
        });
      }
    }

    const box = (x0, y0, z0, x1, y1, z1, mat) =>
      solids.push({ min: [x0, y0, z0], max: [x1, y1, z1], mat: mat });

    /* ---- overhead: covered tunnels, doorways and the casita roof ---- */
    box(-40, 3.0, -24, -30, 4.6, 34, 'dustroof');       // Oscuro
    box(-30, 3.0, 4, -4, 4.6, 10, 'dustroof');          // Oscuro bajo
    box(-14, 3.0, -40, -8, 4.6, -32, 'dustroof');       // Puerta B
    box(-4, 3.0, -10, 4, 4.6, -8, 'dustroof');          // Puerta medio
    box(30, 3.0, 34, 38, 4.6, 36, 'dustroof');          // Puerta de largo
    box(22, 3.0, -4, 30, 4.6, 2, 'dustroof');           // Casita / caverna
    box(-48, 3.0, -26, -42, 4.6, 40, 'dustroof');       // Tubo oeste

    /* ---- door posts ---- */
    box(-11.6, 0, -36.8, -10.4, 3.0, -35.2, 'doorpost'); // Puerta B centre post
    box(33.2, 0, 34, 34.8, 3.0, 36, 'doorpost');         // long doors centre post
    box(22, 0, -4, 22.6, 3.0, -3.2, 'doorpost');         // casita arch posts
    box(22, 0, 1.2, 22.6, 3.0, 2, 'doorpost');

    /* ---- crates & cover (each hugs a wall so no nav pockets open up) ---- */
    box(27, 0, -41, 31, 1.7, -37, 'crate');             // A site
    box(34, 0, -43, 37, 1.4, -40, 'crate');
    box(24, 0, -28, 26.4, 1.3, -25.6, 'crate');
    box(41, 0, -46, 44, 2.2, -42, 'crate');
    box(-36, 0, -43, -31, 1.7, -39, 'crate');           // B site
    box(-27, 0, -32, -24, 1.4, -29, 'crate');
    box(1.2, 0, 10, 3.6, 1.3, 12.4, 'crate');           // xbox de medio
    box(14, 0, -4, 16, 1.4, -2, 'crate');               // baranda
    box(35.4, 0, -16, 38, 1.5, -13.6, 'crateblue');     // caja azul (largo)
    box(30, 0, 8, 32.2, 1.3, 10.2, 'crate');
    box(35.8, 0, -4, 38, 1.4, -1.8, 'crate');
    box(43.5, 0, -13, 46, 1.5, -10, 'crate');           // fosa
    box(-40, 0, 16, -37.6, 1.3, 18.4, 'crate');         // oscuro
    box(-32.4, 0, -6, -30, 1.4, -3.6, 'crate');
    box(-17, 0, 8, -15, 1.4, 10, 'crate');              // oscuro bajo
    box(2, 0, -44, 5.2, 1.4, -41.6, 'car');             // coche de medio (base CT)
    box(-12, 0, 43.6, -9, 1.4, 46, 'crate');            // base T
    box(9, 0, 43.6, 12, 1.4, 46, 'crate');
    box(-44, 0, 34, -41.6, 1.3, 36.4, 'crate');         // previa de oscuro
    box(35.6, 0, 41.6, 38, 1.4, 44, 'crate');           // previa de fondo

    /* ---- extra cover of every height (0.45 m barriers up to 4.6 m pillars) ---- */
    // A site
    box(20, 0, -33, 22.4, 0.45, -30, 'crate');          // low barrier
    box(20, 0, -24, 22, 2.6, -20, 'crateblue');
    box(24, 0, -39, 26, 1.4, -37, 'crate');
    box(30, 0, -33, 32, 4.2, -31, 'sandstone');         // tall pillar
    box(31, 0, -22.4, 34, 1.1, -20, 'crate');
    box(35, 0, -28, 37, 1.0, -26, 'crateblue');
    box(38, 0, -33, 40, 0.7, -31, 'crate');
    box(41, 0, -24, 44, 3.4, -20.5, 'crate');
    // B site
    box(-44, 0, -32, -41.6, 0.45, -29, 'crate');
    box(-44, 0, -27.5, -42, 2.8, -24, 'crate');
    box(-41, 0, -38, -39, 3.2, -35, 'crate');
    box(-30, 0, -35, -28, 4.4, -33, 'sandstone');
    box(-24, 0, -42, -21, 0.6, -40, 'crate');
    box(-22, 0, -44, -20, 1.1, -41, 'crate');
    box(-19, 0, -36, -16, 2.0, -33, 'crateblue');
    // Medio
    box(-4, 0, 0, -2.2, 0.6, 3, 'crate');
    box(2.2, 0, 16, 4, 2.4, 19, 'crate');
    box(-4, 0, 22, -1.8, 4.0, 24, 'sandstone');
    box(2, 0, 26, 4, 1.0, 28, 'crateblue');
    box(-4, 0, 30, -2.6, 0.45, 32, 'crate');
    // Oscuro (bajo techo: los altos son columnas que llegan al techo)
    box(-40, 0, -20, -37.6, 0.6, -17, 'crate');
    box(-32.4, 0, -16, -30, 2.8, -13, 'crate');
    box(-40, 0, -2, -37.6, 3.0, -0.4, 'sandstone');     // support column
    box(-32.4, 0, 4, -30, 1.0, 7, 'crateblue');
    box(-40, 0, 24, -37.6, 1.8, 27, 'crate');
    box(-36, 0, -9, -34, 0.45, -8, 'crate');
    // Fondo / Larga
    box(30, 0, -12, 32, 0.6, -9, 'crate');
    box(36, 0, -8, 38, 3.0, -5, 'crate');
    box(30, 0, 14, 32.4, 4.6, 17, 'sandstone');
    box(36, 0, 20, 38, 1.1, 23, 'crateblue');
    box(30, 0, 26, 32, 2.2, 29, 'crate');
    box(36, 0, 30, 38, 0.45, 32, 'crate');
    // Baranda / Casita y Subida A
    box(8, 0, -4, 10, 0.6, -2.2, 'crate');
    box(20, 0, 0.4, 22, 2.6, 2, 'crate');
    box(26, 0, -4, 28, 1.0, -2, 'crateblue');
    box(20, 0, -16, 22, 0.6, -13, 'crate');
    box(26, 0, -12, 28, 2.4, -9, 'crate');
    // Tubo oeste
    box(-48, 0, -18, -46, 0.6, -15, 'crate');
    box(-44, 0, -6, -42, 2.2, -3, 'crate');
    box(-48, 0, 8, -46, 1.0, 11, 'crateblue');
    box(-44, 0, 22, -42, 2.8, 25, 'crate');
    // Pasillos nuevos
    box(-24, 0, -16, -21, 0.6, -14, 'crate');           // paso de oscuro
    box(-16, 0, -12, -13, 2.0, -10, 'crate');
    box(-10, 0, -16, -8, 1.0, -14, 'crateblue');
    box(8, 0, -26, 10.5, 0.6, -24, 'crate');            // paso de A
    box(14, 0, -22, 16.5, 1.8, -20, 'crate');
    box(10, 0, 12, 12.5, 0.6, 14, 'crate');             // paso de largo
    box(18, 0, 16, 20.5, 2.4, 18, 'crate');
    box(25, 0, 12, 27, 1.0, 14, 'crateblue');
    box(-14, 0, -45, -12.2, 0.6, -43, 'crate');         // paso de B
    box(-10, 0, -42, -8, 1.6, -40, 'crate');
    box(12, 0, -45, 14, 0.6, -43, 'crate');             // paso de A norte
    box(18, 0, -42, 20, 1.6, -40, 'crate');

    const spawns = [
      // Base T — facing north (-Z)
      { x: -9.5, y: 0, z: 35.5, yaw: -Math.PI / 2 + 0.08 },
      { x: -5, y: 0, z: 35.5, yaw: -Math.PI / 2 - 0.06 },
      { x: -0.5, y: 0, z: 35.5, yaw: -Math.PI / 2 + 0.05 },
      { x: 4.5, y: 0, z: 35.5, yaw: -Math.PI / 2 - 0.05 },
      { x: 9.5, y: 0, z: 35.5, yaw: -Math.PI / 2 + 0.04 },
      { x: -5, y: 0, z: 43, yaw: -Math.PI / 2 - 0.1 },
      { x: 0, y: 0, z: 43, yaw: -Math.PI / 2 + 0.06 },
      { x: 4.5, y: 0, z: 43, yaw: -Math.PI / 2 },
      // Base CT — facing south (+Z)
      { x: -6, y: 0, z: -41.5, yaw: Math.PI / 2 + 0.06 },
      { x: -1.5, y: 0, z: -41.5, yaw: Math.PI / 2 - 0.05 },
      { x: 7.5, y: 0, z: -41.5, yaw: Math.PI / 2 + 0.04 },
      { x: 10, y: 0, z: -41.5, yaw: Math.PI / 2 - 0.08 },
      { x: -6, y: 0, z: -33.5, yaw: Math.PI / 2 + 0.05 },
      { x: -1.5, y: 0, z: -33.5, yaw: Math.PI / 2 - 0.04 },
      { x: 3, y: 0, z: -33.5, yaw: Math.PI / 2 },
      { x: 8.5, y: 0, z: -33.5, yaw: Math.PI / 2 + 0.07 }
    ];

    const layout = {
      rooms: rooms,
      zones: [
        { id: 'A', min: [25, -43], max: [40, -25], color: 0xffbba6, ink: 0xff8e76 },
        { id: 'B', min: [-36, -42], max: [-22, -27], color: 0xaad9f2, ink: 0x76b4dc }
      ],
      pools: [{ min: [-43, -45], max: [-37, -39] }],
      tower: { x: 0, z: -84, h: 30 },
      petals: [[-9.5, 0, 0xffc9dc], [10, 0, 0xc9e8ff]],
      mannequins: []
    };

    return {
      id: 'dust2',
      name: 'El arenero',
      solids: solids,
      platforms: [],
      links: [],
      spawns: spawns,
      bounds: bounds,
      levels: [0],
      consts: { W: W, H0: H0, SLAB: SLAB, F1: F1, H1: H1, ROOF: ROOF },
      lots: [],
      layout: layout,
      actor: { radius: 0.38, height: 1.8, eye: 1.62, step: 0.55 }
    };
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
    dust2: buildDust2Map(),
    classic: buildClassicMap(),
    test: buildTestMap()
  };
});
