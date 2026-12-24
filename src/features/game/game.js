/* =====================================================================
   PASTEL ITO — game: actors, player control, combat, match flow
   ===================================================================== */

const CFG = {
  bots: 8,
  combatants: 9,
  killsToWin: 25,
  matchTime: 180,
  respawn: 3.0,
  spawnShield: 1.6,
  ammoRegenEvery: 30.0,
  playerSpeed: 5.9,
  sprintMul: 1.42,
  crouchMul: 0.55,
  botSpeed: 5.3,
  accelGround: 13,
  accelAir: 2.6
};

const G = {
  actors: [], player: null, nav: null, aiOK: false, aiErr: null,
  time: 0, started: false, over: false, paused: false,
  winner: null, endReason: null, frozen: false, hintT: 0,
  fixedAcc: 0, tick: 0,
  nades: [], nadeSeq: 0,
  rockets: [], rocketSeq: 0
};

/* =====================================================================
   ACTOR
   ===================================================================== */
let _nextId = 1;
function makeActor(opts) {
  const id = opts.id === undefined ? _nextId++ : opts.id;
  if (id >= _nextId) _nextId = id + 1;
  const a = {
    id: id,
    netId: opts.netId || null,
    name: opts.name,
    isPlayer: !!opts.isPlayer,
    controller: opts.controller || (opts.isPlayer ? 'local' : 'bot'),
    isHuman: !!opts.isHuman || !!opts.isPlayer || opts.controller === 'remote',
    colors: opts.colors,
    skill: opts.skill || 'normal',
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
    yaw: 0, pitch: 0, aimYaw: 0, aimPitch: 0,
    bodyYaw: 0, gait: 0, recoil: 0, flinch: 0, aimBlend: 0, aiming: false, ads: false,
    crouched: false, crouch: 0, slideT: 0, slideDirX: 0, slideDirZ: 0,
    health: 100, maxHealth: 100, alive: true,
    deathT: 0, deathDir: 1, spawnT: 0, respawnT: 0,
    weapon: opts.weapon || 'smg', ammo: 0, reserve: 0, reloadT: 0, fireCd: 0,
    nades: GRENADE.carry, nadeCd: 0, nadeRegenT: 0,
    kills: 0, deaths: 0, streak: 0, bestStreak: 0,
    onGround: false, stepPhase: 0,
    lastHitBy: null, lastHitT: -99, shield: 0,
    brain: null, char: null, plate: null, blob: null, bubble: null, state: 'idle',
    netInput: null, netTarget: null, lastInputSeq: -1,
    inputQueue: [], ackedSeq: 0, netHeldSemi: false,
    lastFireSeq: 0, lastReloadSeq: 0, lastNadeSeq: 0, lastSlideSeq: 0,
    static: !!opts.static, pad: null
  };
  const w = WBY[a.weapon];
  a.ammo = w.mag; a.reserve = w.reserve;
  return a;
}

function attachCharacter(a) {
  a.char = buildCharacter(a.colors);
  scene.add(a.char.root);
  a.blob = makeBlobShadow();
  a.bubble = makeBubble();
  a.plate = makePlate();
  a.plate.sprite.position.set(0, CH.headC + 0.55, 0);
  a.char.root.add(a.plate.sprite);
  drawPlate(a.plate, a.name, a.health, a.maxHealth, a.colors.body);
}

function disposeActorVisuals(a) {
  if (!a) return;
  if (a.char) {
    scene.remove(a.char.root);
    a.char.root.traverse(object => {
      if ((object.isMesh || object.isLine) && object.geometry) object.geometry.dispose();
      if ((object.isMesh || object.isLine) && object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material.dispose();
      }
    });
  }
  if (a.plate) {
    if (a.plate.sprite && a.plate.sprite.material) a.plate.sprite.material.dispose();
    if (a.plate.tex) a.plate.tex.dispose();
  }
  for (const object of [a.blob, a.bubble]) {
    if (!object) continue;
    scene.remove(object);
    if (object.geometry) object.geometry.dispose();
    if (object.material) object.material.dispose();
  }
  a.char = null;
  a.plate = null;
  a.blob = null;
  a.bubble = null;
}

function detachActor(a) {
  if (!a) return;
  disposeActorVisuals(a);
  const i = G.actors.indexOf(a);
  if (i >= 0) G.actors.splice(i, 1);
}

function soloBotMatch() {
  return TEST_USER && !(typeof netIsMultiplayer === 'function' && netIsMultiplayer());
}

function matchBotCount(remoteCount) {
  if (soloBotMatch()) return TEST_CFG.botCount;
  return typeof netBotCount === 'function' ? netBotCount(remoteCount) : CFG.bots;
}

function matchUsesStaticBots() {
  if (soloBotMatch()) return TEST_CFG.staticBots;
  return !!MAP.test;
}

function respawnActor(a, instant) {
  const sp = a.pad ? a.pad
    : (a.isPlayer && MAP.spawns[0] && (MAP.test || matchUsesStaticBots())
      ? MAP.spawns[0] : pickSpawn(G.actors, a.id));
  a.pos.x = sp.x; a.pos.y = sp.y; a.pos.z = sp.z;
  a.vel.x = a.vel.y = a.vel.z = 0;
  const spawnYaw = yawFlip(sp.yaw);          // mapspec yaws are contract-convention
  a.yaw = spawnYaw; a.pitch = 0;
  a.aimYaw = spawnYaw; a.aimPitch = 0; a.bodyYaw = spawnYaw + Math.PI;
  a.health = a.maxHealth; a.alive = true; a.ads = false;
  a.crouched = false; a.crouch = 0; a.slideT = 0;
  a.deathT = 0; a.spawnT = 0.45; a.respawnT = 0;
  a.shield = a.static ? 0 : CFG.spawnShield;
  a.streak = 0;
  const w = WBY[a.weapon];
  a.ammo = w.mag; a.reserve = w.reserve; a.reloadT = 0; a.fireCd = 0;
  a._ammoBy = {}; a._ammoRegenT = {};
  a.nades = GRENADE.carry; a.nadeCd = 0; a.nadeRegenT = 0;
  if (a.brain && G.aiOK && AI.resetBrain) { try { AI.resetBrain(a.brain); } catch (e) {} }
  if (a.char) { a.char.root.visible = true; a.char.root.scale.setScalar(0.001); }
  if (a.plate) drawPlate(a.plate, a.name, a.health, a.maxHealth, a.colors.body);
  fxSpawnPuff(a.pos.x, a.pos.y, a.pos.z, C(a.colors.body));
  if (a.isPlayer) { SFX.spawn(); setDamageDirsCleared(); }
  if (typeof netOnAuthoritativeRespawn === 'function') netOnAuthoritativeRespawn(a);
}

/* =====================================================================
   SETUP
   ===================================================================== */
function setupMatch() {
  clearGrenades();
  clearRockets();
  for (const a of G.actors) disposeActorVisuals(a);
  G.actors.length = 0;
  _nextId = 1;
  G.time = 0; G.tick = 0; G.over = false; G.winner = null; G.endReason = null;
  G.nadeSeq = 0;
  G.rocketSeq = 0;

  const localInfo = typeof netLocalPlayerInfo === 'function'
    ? netLocalPlayerInfo()
    : { id: null, name: 'Tú', colors: PLAYER_COLOR };
  const player = makeActor({
    name: localInfo.name || 'Tú',
    isPlayer: true,
    isHuman: true,
    controller: 'local',
    netId: localInfo.id || null,
    colors: localInfo.colors || PLAYER_COLOR,
    weapon: 'smg'
  });
  player.blob = makeBlobShadow();     // only ever seen in the death cam
  player.bubble = makeBubble();       // ditto, plus it shows in the death cam
  G.player = player;
  G.actors.push(player);

  const skills = ['easy', 'normal', 'normal', 'hard', 'normal', 'hard', 'easy', 'normal'];
  const guns   = ['smg', 'shotgun', 'smg', 'rifle', 'smg', 'bazooka', 'rifle', 'shotgun'];
  const remoteRoster = typeof netAuthorityRoster === 'function' ? netAuthorityRoster() : [];
  for (let i = 0; i < remoteRoster.length; i++) {
    const member = remoteRoster[i];
    const h = makeActor({
      name: member.name,
      netId: member.id,
      isHuman: true,
      controller: 'remote',
      colors: member.colors,
      weapon: 'smg'
    });
    attachCharacter(h);
    G.actors.push(h);
  }

  const botCount = matchBotCount(remoteRoster.length + 1);
  const dummyPads = MAP.spawns.slice(1);
  const isDummy = matchUsesStaticBots();
  for (let i = 0; i < botCount; i++) {
    const col = BOT_COLORS[i % BOT_COLORS.length];
    const b = makeActor({
      name: col.name.toUpperCase(),
      netId: 'bot-' + (i + 1),
      controller: 'bot',
      colors: col,
      weapon: guns[i % guns.length],
      skill: skills[i % skills.length],
      static: isDummy
    });
    if (isDummy && dummyPads.length) b.pad = dummyPads[i % dummyPads.length];
    if (G.aiOK && !isDummy) {
      try { b.brain = AI.createBrain({ id: b.id, seed: 1000 + i * 77, skill: b.skill }); }
      catch (e) { b.brain = null; G.aiErr = String(e); }
    }
    attachCharacter(b);
    G.actors.push(b);
  }
  for (const a of G.actors) respawnActor(a, true);
  // stagger the initial spawns so nobody starts inside someone else
  updateHUD();
  refreshBoard();
}

function initAI() {
  try {
    if (!AI || typeof AI.buildNav !== 'function') throw new Error('PASTEL_ITO_AI missing');
    G.nav = AI.buildNav(MAP);
    G.aiOK = true;
  } catch (e) {
    G.aiOK = false; G.aiErr = String(e && e.message || e);
    console.warn('[pastel-ito] AI unavailable, using fallback wander brains:', G.aiErr);
  }
}

/* Minimal stand-in so a broken AI module degrades to "bots still move and
   shoot" instead of a lobby full of statues. */
function fallbackThink(a, dt) {
  a._fbT = (a._fbT || 0) - dt;
  if (a._fbT <= 0) { a._fbT = rand(1.2, 3.0); a._fbA = rand(0, TAU); }
  let tgt = null, bd = 1e9;
  for (const o of G.actors) {
    if (o === a || !o.alive) continue;
    const d = Math.hypot(o.pos.x - a.pos.x, o.pos.z - a.pos.z);
    const oy = o.pos.y + HIT.headY - CROUCH.drop * (o.crouch || 0);
    if (d < bd && canSee(a.pos.x, a.pos.y + ACT.eye, a.pos.z, o.pos.x, oy, o.pos.z)) { bd = d; tgt = o; }
  }
  /* NB: like bots.js, this emits CONTRACT yaw — stepBot flips it back. */
  const out = { moveX: Math.cos(a._fbA), moveZ: Math.sin(a._fbA), jump: false,
                aimYaw: yawFlip(a.aimYaw), aimPitch: 0, fire: false, reload: a.ammo <= 0, targetId: null, state: 'wander' };
  if (tgt) {
    const want = Math.atan2(tgt.pos.z - a.pos.z, tgt.pos.x - a.pos.x);
    const ty = tgt.pos.y + HIT.headY - CROUCH.drop * (tgt.crouch || 0);
    out.aimYaw = approachAngle(yawFlip(a.aimYaw), want, dt * 3.4);
    out.aimPitch = Math.atan2(ty - (a.pos.y + ACT.eye), bd);
    out.fire = Math.abs(angDelta(out.aimYaw, want)) < 0.09;
    out.targetId = tgt.id; out.state = 'engage';
    out.moveX = Math.cos(a._fbA) * 0.5; out.moveZ = Math.sin(a._fbA) * 0.5;
  }
  return out;
}

/* =====================================================================
   COMBAT
   ===================================================================== */
function actorEye(a) {
  const cr = a.crouch || 0;
  return a.pos.y + (a.isPlayer ? ACT.eye - CROUCH.eyeDrop * cr : HIT.headY - CROUCH.drop * cr);
}

function tryReload(a) {
  if (a.reloadT > 0) return;
  const w = WBY[a.weapon];
  if (a.ammo >= w.mag || a.reserve <= 0) return;
  a.reloadT = w.reload;
  if (a.isPlayer) { vmStartReload(w.reload); SFX.reload(); }
  else SFX.reload(a.pos.x, a.pos.y + 1.2, a.pos.z);
}
function finishReload(a) {
  const w = WBY[a.weapon];
  const need = w.mag - a.ammo;
  const give = Math.min(need, a.reserve);
  a.ammo += give; a.reserve -= give;
  a.reloadT = 0;
  if (a.isPlayer) SFX.reloadDone(); else SFX.reloadDone(a.pos.x, a.pos.y + 1.2, a.pos.z);
}

function fireWeapon(a, rewindTime) {
  const w = WBY[a.weapon];
  const visualOnly = a.isPlayer && typeof netIsGuest === 'function' && netIsGuest();
  if (a.fireCd > 0 || a.reloadT > 0 || !a.alive) return false;
  if (a.ammo <= 0) {
    if (a.isPlayer && a.fireCd <= 0) { SFX.empty(); a.fireCd = 0.25; }
    tryReload(a);
    return false;
  }
  a.ammo--;
  a.shield = 0;                        // shooting drops your own bubble
  a.fireCd = 60 / w.rpm;
  a.recoil = 1;
  a.aiming = true;

  const ex = a.pos.x, ey = actorEye(a), ez = a.pos.z;
  const moving = Math.hypot(a.vel.x, a.vel.z) > 1.6;
  const spread = (moving ? w.spreadMove : w.spread) * (a.ads ? w.adsSpread : 1);

  // muzzle origin for tracers: bots use their gun, the player uses the viewmodel
  let mx = ex, my = ey, mz = ez;
  if (!a.isPlayer && a.char) {
    a.char.muzzle.updateWorldMatrix(true, false);
    const p = new THREE.Vector3().setFromMatrixPosition(a.char.muzzle.matrixWorld);
    mx = p.x; my = p.y; mz = p.z;
  }

  /* A guest shoots at the world it was shown, not at the host's present:
     rewind other actors to the shooter's view time for this trace. */
  let rewound = null;
  if (!visualOnly && !w.rocket && Number.isFinite(rewindTime) &&
      typeof netRewindActors === 'function') {
    rewound = netRewindActors(rewindTime, a.id);
  }

  const shotLines = [];
  const actorHits = [];
  if (w.rocket) {
    if (!visualOnly) spawnRocket(a, spread);
  } else {
    for (let p = 0; p < w.pellets; p++) {
      const yaw = a.aimYaw + rand(-spread, spread) * (p ? 1.6 : 0.35);
      const pit = a.aimPitch + rand(-spread, spread) * (p ? 1.6 : 0.35);
      const cp = Math.cos(pit);
      const dx = Math.sin(yaw) * cp, dy = Math.sin(pit), dz = Math.cos(yaw) * cp;
      const hit = hitscan(ex, ey, ez, dx, dy, dz, w.range, G.actors, a.id);
      const endX = hit ? hit.px : ex + dx * w.range;
      const endY = hit ? hit.py : ey + dy * w.range;
      const endZ = hit ? hit.pz : ez + dz * w.range;
      shotLines.push([mx, my, mz, endX, endY, endZ]);

      if (p === 0 || w.pellets <= 3 || p % 3 === 0)
        fxTracer(mx, my, mz, endX, endY, endZ, C(a.isPlayer ? (w.tracer || 0xfff0c0) : a.colors.trim));

      if (!hit) continue;
      if (hit.kind === 'actor') {
        if (visualOnly) {
          fxImpact(endX, endY, endZ, hit.nx, hit.ny, hit.nz, 'actor');
        } else {
          /* Damage waits until the rewind is restored so kill processing (and a
             possible end-of-match snapshot) sees the host's real present. */
          actorHits.push({
            actor: hit.actor, head: hit.head, dmg: w.dmg * (hit.head ? w.headMul : 1),
            x: endX, y: endY, z: endZ, nx: hit.nx, ny: hit.ny, nz: hit.nz
          });
        }
      } else if (hit.kind === 'mannequin') {
        hit.obj.userData.spin += rand(3, 7) * (rng() < 0.5 ? -1 : 1);
        hit.obj.userData.lean = Math.min(1.2, hit.obj.userData.lean + 0.4);
        fxImpact(endX, endY, endZ, hit.nx, hit.ny, hit.nz, 'map');
        SFX.tone(520, 300, 0.12, 0.14, 'triangle', endX, endY, endZ);
      } else {
        fxImpact(endX, endY, endZ, hit.nx, hit.ny, hit.nz, 'map');
      }
    }
  }
  if (rewound && typeof netRestoreActors === 'function') netRestoreActors(rewound);
  for (let i = 0; i < actorHits.length; i++) {
    const h = actorHits[i];
    applyDamage(h.actor, h.dmg, a, h.head, h.x, h.y, h.z);
    fxImpact(h.x, h.y, h.z, h.nx, h.ny, h.nz, 'actor');
  }

  if (a.isPlayer) {
    const recoilMul = a.ads ? ADS_RECOIL_MUL : 1;
    vmFire(w, recoilMul);
    SFX.shoot(w.id);
    fxShake(w.id === 'bazooka' ? 0.42 : (w.id === 'shotgun' ? 0.34 : (w.id === 'rifle' ? 0.24 : 0.09)));
    // view kick
    G.player.pitch = clamp(G.player.pitch + w.kickRot * recoilMul * rand(0.7, 1.15), -1.45, 1.45);
    G.player.yaw += rand(-1, 1) * w.kickRot * 0.35 * recoilMul;
    setCrosshairPunch((w.id === 'bazooka' ? 18 : (w.id === 'shotgun' ? 14 : 7)) * recoilMul);
  } else {
    SFX.shoot(w.id, a.pos.x, a.pos.y + 1.3, a.pos.z);
  }
  if (!visualOnly && typeof netOnAuthoritativeShot === 'function')
    netOnAuthoritativeShot(a, w, shotLines);
  return true;
}

function applyDamage(target, dmg, from, head, hx, hy, hz) {
  if (!target.alive) return;
  /* Spawn shield. Eight bots on a map this small means you can be dead
     within a second of appearing — playtesting gave three deaths in ~14s.
     A short bubble makes respawns survivable; it pops the moment you shoot,
     so it can't be camped behind. */
  if (target.shield > 0) {
    if (from) fxShieldHit(target, hx, hy, hz);
    if (typeof netOnAuthoritativeShieldHit === 'function')
      netOnAuthoritativeShieldHit(target, from, hx, hy, hz);
    return;
  }
  target.health -= dmg;
  target.flinch = 1;
  target.lastHitBy = from ? from.id : null;
  target.lastHitT = G.time;
  if (target.plate) drawPlate(target.plate, target.name, Math.max(0, target.health), target.maxHealth, target.colors.body);

  if (from && from.isPlayer && from !== target) {
    SFX.hit(head);
    showHitmarker(head);
    addFloater(head ? Math.round(dmg) + '!' : String(Math.round(dmg)), hx, hy, hz,
               head ? '#fff0a8' : '#ffffff', head);
  }
  if (target.isPlayer) {
    SFX.hurt();
    flashDamage();
    if (from && from !== target) addDamageDir(from);
    fxShake(0.18);
  }
  if (typeof netOnAuthoritativeDamage === 'function')
    netOnAuthoritativeDamage(target, from, dmg, head, hx, hy, hz);
  if (target.health <= 0) killActor(target, from);
}

function killActor(target, from) {
  target.alive = false;
  target.health = 0;
  target.deathT = 0;
  target.deathDir = rng() < 0.5 ? -1 : 1;
  target.respawnT = CFG.respawn;
  target.deaths++;
  target.streak = 0;
  target.aiming = false;
  fxKillBurst(target.pos.x, target.pos.y, target.pos.z, C(target.colors.body));
  if (target.plate) target.plate.sprite.visible = false;

  if (from && from !== target) {
    from.kills++;
    from.streak++;
    from.bestStreak = Math.max(from.bestStreak, from.streak);
    awardKillAmmo(from);
    if (from.isPlayer) {
      SFX.kill();
      addFloater('+1', target.pos.x, target.pos.y + 1.6, target.pos.z, '#b8f2d8', true);
      if (from.streak >= 3) showHint('¡Racha de ' + from.streak + ' bajas!');
    }
  }
  addKillFeed(from, target);
  if (typeof netOnAuthoritativeKill === 'function') netOnAuthoritativeKill(target, from);
  if (target.isPlayer) { SFX.die(); showDeadScreen(from); }
  refreshBoard();

  const top = matchLeader();
  if (top.kills >= CFG.killsToWin && !G.over) endMatch(top, 'kills');
}

function matchLeader() {
  let top = G.actors[0];
  for (const a of G.actors) {
    if (a.kills > top.kills ||
        (a.kills === top.kills && (a.deaths < top.deaths ||
          (a.deaths === top.deaths && a.bestStreak > top.bestStreak)))) top = a;
  }
  return top;
}

function endMatch(winner, reason) {
  G.over = true;
  G.winner = winner;
  G.endReason = reason === 'time' ? 'time' : 'kills';
  G.paused = false;
  document.getElementById('title').classList.add('off');
  const dead = document.getElementById('dead');
  dead.classList.add('off');
  delete dead.dataset.wasUp;
  showOverScreen(winner);
  if (winner.isPlayer) SFX.win();
  if (typeof netOnAuthoritativeMatchOver === 'function') netOnAuthoritativeMatchOver(winner);
  exitPointerLock();
}

/* =====================================================================
   GRENADES
   Inventory refills on respawn. Throws are simulated by whoever owns the
   authoritative world (solo/host); guests replay throw/boom events as
   visual-only ghosts and receive damage through the normal damage events.
   ===================================================================== */
function clearGrenades() {
  for (const n of G.nades) if (n.mesh) scene.remove(n.mesh);
  G.nades.length = 0;
}

function tryThrowGrenade(a) {
  if (!a || !a.alive) return false;
  if (a.nadeCd > 0) return false;
  if (a.nades <= 0) {
    if (a.isPlayer) { SFX.empty(); a.nadeCd = 0.25; }
    return false;
  }
  a.nades--;
  a.nadeCd = GRENADE.cooldown;
  a.aiming = true;
  a.shield = 0;                       // throwing drops your own bubble
  if (a.isPlayer) {
    VM.throwT = VM.throwDur;
    SFX.nadeThrow();
  }
  spawnGrenade(a);
  return true;
}

function spawnGrenade(a) {
  const cp = Math.cos(a.aimPitch), sp = Math.sin(a.aimPitch);
  const dx = Math.sin(a.aimYaw) * cp, dz = Math.cos(a.aimYaw) * cp;
  const ex = a.pos.x, ey = actorEye(a) - 0.16, ez = a.pos.z;
  let ox = ex + dx * 0.42, oy = ey + sp * 0.42 + 0.05, oz = ez + dz * 0.42;
  /* Pull the release point in if the player is hugging a wall, so the
     grenade never starts inside geometry. */
  const wall = raycastMap(ex, ey, ez, dx, sp, dz, 0.5);
  if (wall) {
    const t = Math.max(0.04, wall.dist - 0.15);
    ox = ex + dx * t; oy = ey + sp * t; oz = ez + dz * t;
  }
  oy = Math.max(GRENADE.physRadius, oy);
  const n = {
    nid: ++G.nadeSeq,
    owner: a,
    pos: { x: ox, y: oy, z: oz },
    vel: {
      x: dx * GRENADE.throwSpeed + a.vel.x * 0.45,
      y: sp * GRENADE.throwSpeed + GRENADE.upBias + Math.max(0, a.vel.y) * 0.3,
      z: dz * GRENADE.throwSpeed + a.vel.z * 0.45
    },
    fuse: GRENADE.fuse, age: 0, ghost: false, sleeping: false,
    mesh: makeGrenadeMesh(),
    spinX: rand(-7, 7), spinZ: rand(-7, 7)
  };
  n.mesh.position.set(n.pos.x, n.pos.y, n.pos.z);
  n.mesh.rotation.set(rand(0, TAU), rand(0, TAU), rand(0, TAU));
  scene.add(n.mesh);
  G.nades.push(n);
  if (typeof netOnAuthoritativeNadeThrow === 'function') netOnAuthoritativeNadeThrow(n);
  return n;
}

function spawnGhostGrenade(nid, at, vel) {
  if (!Array.isArray(at) || !Array.isArray(vel)) return null;
  for (const old of G.nades) if (old.ghost && old.nid === nid) return old;
  const n = {
    nid: nid, owner: null,
    pos: { x: at[0], y: at[1], z: at[2] },
    vel: { x: vel[0], y: vel[1], z: vel[2] },
    fuse: GRENADE.fuse, age: 0, ghost: true, sleeping: false,
    mesh: makeGrenadeMesh(),
    spinX: rand(-7, 7), spinZ: rand(-7, 7)
  };
  n.mesh.position.set(n.pos.x, n.pos.y, n.pos.z);
  n.mesh.rotation.set(rand(0, TAU), rand(0, TAU), rand(0, TAU));
  scene.add(n.mesh);
  G.nades.push(n);
  return n;
}

function removeGrenade(n) {
  const i = G.nades.indexOf(n);
  if (i >= 0) G.nades.splice(i, 1);
  if (n.mesh) { scene.remove(n.mesh); n.mesh = null; }
}

function detonateGhostGrenade(nid, at) {
  let target = null;
  for (const n of G.nades) if (n.ghost && n.nid === nid) { target = n; break; }
  if (target) removeGrenade(target);
  fxNadeBoom(at[0], at[1], at[2]);
}

function applyBlast(x, y, z, owner, radius, maxDmg, minDmg, selfMul, directTarget) {
  for (const a of G.actors.slice()) {
    if (!a.alive) continue;
    const cy = a.pos.y + 0.9;
    const d = Math.hypot(a.pos.x - x, cy - y, a.pos.z - z);
    if (d > radius) continue;
    const direct = a === directTarget;
    if (!direct && d > 0.85 && !canSee(x, y + 0.15, z, a.pos.x, cy, a.pos.z)) continue;
    const k = direct ? 1 : 1 - d / radius;
    let dmg = minDmg + (maxDmg - minDmg) * k;
    if (a === owner) dmg *= selfMul;
    applyDamage(a, Math.max(1, Math.round(dmg)), owner, false, a.pos.x, cy, a.pos.z);
  }
}

function explodeGrenade(n) {
  removeGrenade(n);
  const x = n.pos.x, y = Math.max(0.1, n.pos.y), z = n.pos.z;
  if (typeof netOnAuthoritativeNadeBoom === 'function') netOnAuthoritativeNadeBoom(n);
  fxNadeBoom(x, y, z);
  applyBlast(x, y, z, n.owner, GRENADE.radius, GRENADE.maxDmg, GRENADE.minDmg, GRENADE.selfMul, null);
}

/* =====================================================================
   BAZOOKA ROCKETS
   The authority simulates a straight-flying rocket and explodes it on
   the first hit; guests replay spawn/boom events as visual-only ghosts.
   ===================================================================== */
function clearRockets() {
  for (const r of G.rockets) if (r.mesh) scene.remove(r.mesh);
  G.rockets.length = 0;
}

function spawnRocket(a, spread) {
  const s = spread || 0;
  const yaw = a.aimYaw + rand(-s, s);
  const pit = clamp(a.aimPitch + rand(-s, s), -1.5, 1.5);
  const cp = Math.cos(pit);
  const dx = Math.sin(yaw) * cp, dy = Math.sin(pit), dz = Math.cos(yaw) * cp;
  const ex = a.pos.x, ey = actorEye(a) - 0.08, ez = a.pos.z;
  let ox = ex + dx * 0.6, oy = ey + dy * 0.6, oz = ez + dz * 0.6;
  const wall = raycastMap(ex, ey + 0.08, ez, dx, dy, dz, 0.7);
  if (wall) {
    const t = Math.max(0.12, wall.dist - 0.12);
    ox = ex + dx * t; oy = ey + dy * t; oz = ez + dz * t;
  }
  oy = Math.max(0.12, oy);
  const r = {
    rid: ++G.rocketSeq,
    owner: a,
    pos: { x: ox, y: oy, z: oz },
    vel: { x: dx * ROCKET.speed, y: dy * ROCKET.speed, z: dz * ROCKET.speed },
    age: 0, ghost: false, mesh: makeRocketMesh()
  };
  r.mesh.position.set(ox, oy, oz);
  r.mesh.lookAt(ox + dx, oy + dy, oz + dz);
  scene.add(r.mesh);
  G.rockets.push(r);
  if (typeof netOnAuthoritativeRocket === 'function') netOnAuthoritativeRocket(r);
  return r;
}

function spawnGhostRocket(rid, at, vel) {
  if (!Array.isArray(at) || !Array.isArray(vel)) return null;
  for (const old of G.rockets) if (old.ghost && old.rid === rid) return old;
  const r = {
    rid: rid, owner: null,
    pos: { x: at[0], y: at[1], z: at[2] },
    vel: { x: vel[0], y: vel[1], z: vel[2] },
    age: 0, ghost: true, mesh: makeRocketMesh()
  };
  const sp = Math.hypot(r.vel.x, r.vel.y, r.vel.z) || 1;
  r.mesh.position.set(r.pos.x, r.pos.y, r.pos.z);
  r.mesh.lookAt(r.pos.x + r.vel.x / sp, r.pos.y + r.vel.y / sp, r.pos.z + r.vel.z / sp);
  scene.add(r.mesh);
  G.rockets.push(r);
  return r;
}

function removeRocket(r) {
  const i = G.rockets.indexOf(r);
  if (i >= 0) G.rockets.splice(i, 1);
  if (r.mesh) { scene.remove(r.mesh); r.mesh = null; }
}

function detonateGhostRocket(rid, at) {
  let target = null;
  for (const r of G.rockets) if (r.ghost && r.rid === rid) { target = r; break; }
  if (target) removeRocket(target);
  fxNadeBoom(at[0], at[1], at[2]);
}

function explodeRocket(r, x, y, z, directTarget) {
  removeRocket(r);
  if (typeof netOnAuthoritativeRocketBoom === 'function') netOnAuthoritativeRocketBoom(r, x, y, z);
  fxNadeBoom(x, y, z);
  applyBlast(x, y, z, r.owner, ROCKET.radius, ROCKET.maxDmg, ROCKET.minDmg, ROCKET.selfMul, directTarget);
}

function stepRockets(dt) {
  for (let i = G.rockets.length - 1; i >= 0; i--) {
    const r = G.rockets[i];
    r.age += dt;
    const sp = Math.hypot(r.vel.x, r.vel.y, r.vel.z) || 1;
    const dx = r.vel.x / sp, dy = r.vel.y / sp, dz = r.vel.z / sp;
    const travel = sp * dt;

    if (r.ghost) {
      r.pos.x += dx * travel; r.pos.y += dy * travel; r.pos.z += dz * travel;
      if (r.mesh) r.mesh.position.set(r.pos.x, r.pos.y, r.pos.z);
      if (r.age >= ROCKET.life + 1.0) removeRocket(r);
      continue;
    }

    const hit = hitscan(r.pos.x, r.pos.y, r.pos.z, dx, dy, dz, travel,
      G.actors, r.owner ? r.owner.id : -1);
    if (hit) {
      const direct = hit.kind === 'actor' ? hit.actor : null;
      if (hit.kind === 'mannequin') {
        hit.obj.userData.spin += rand(3, 7) * (rng() < 0.5 ? -1 : 1);
        hit.obj.userData.lean = Math.min(1.2, hit.obj.userData.lean + 0.4);
      }
      explodeRocket(r, hit.px, hit.py, hit.pz, direct);
      continue;
    }

    r.pos.x += dx * travel; r.pos.y += dy * travel; r.pos.z += dz * travel;
    const B = MAP.bounds;
    const out = r.pos.x < B.minX - 4 || r.pos.x > B.maxX + 4 ||
                r.pos.z < B.minZ - 4 || r.pos.z > B.maxZ + 4;
    if (out || r.age >= ROCKET.life) {
      explodeRocket(r, r.pos.x, Math.max(0.1, r.pos.y), r.pos.z, null);
      continue;
    }
    if (r.mesh) {
      r.mesh.position.set(r.pos.x, r.pos.y, r.pos.z);
      r.mesh.lookAt(r.pos.x + dx, r.pos.y + dy, r.pos.z + dz);
    }
  }
}

/* Sphere vs map AABBs with a few substeps so fast throws can't tunnel.
   Deterministic: host and guest ghosts start from the same rounded event. */
function nadeStepPhysics(n, dt) {
  if (n.sleeping) return;
  const r = GRENADE.physRadius;
  let grounded = false;
  const substeps = Math.min(4, Math.max(1,
    Math.ceil(Math.hypot(n.vel.x, n.vel.y, n.vel.z) * dt / 0.2)));
  const h = dt / substeps;

  for (let step = 0; step < substeps; step++) {
    const v = n.vel, p = n.pos;
    v.y -= GRENADE.gravity * h;
    p.x += v.x * h; p.y += v.y * h; p.z += v.z * h;

    grounded = false;
    if (p.y < r) {
      p.y = r;
      if (v.y < 0) {
        const impact = -v.y;
        v.y = impact > 1.5 ? impact * GRENADE.bounce : 0;
        if (impact > 3.2) SFX.nadeBounce(p.x, p.y, p.z);
        v.x *= 0.82; v.z *= 0.82;
        grounded = Math.abs(v.y) <= 0.01;
      } else {
        grounded = true;
      }
    }

    for (let k = 0; k < SOLIDS.length; k++) {
      const s = SOLIDS[k];
      const cx = clamp(p.x, s.min[0], s.max[0]);
      const cy = clamp(p.y, s.min[1], s.max[1]);
      const cz = clamp(p.z, s.min[2], s.max[2]);
      const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) continue;

      let nx, ny, nz, pen;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        nx = dx / d; ny = dy / d; nz = dz / d;
        pen = r - d;
      } else {
        const dMinX = p.x - s.min[0], dMaxX = s.max[0] - p.x;
        const dMinY = p.y - s.min[1], dMaxY = s.max[1] - p.y;
        const dMinZ = p.z - s.min[2], dMaxZ = s.max[2] - p.z;
        let best = dMinX; nx = -1; ny = 0; nz = 0;
        if (dMaxX < best) { best = dMaxX; nx = 1; ny = 0; nz = 0; }
        if (dMinY < best) { best = dMinY; nx = 0; ny = -1; nz = 0; }
        if (dMaxY < best) { best = dMaxY; nx = 0; ny = 1; nz = 0; }
        if (dMinZ < best) { best = dMinZ; nx = 0; ny = 0; nz = -1; }
        if (dMaxZ < best) { best = dMaxZ; nx = 0; ny = 0; nz = 1; }
        pen = r + best;
      }
      p.x += nx * pen; p.y += ny * pen; p.z += nz * pen;

      const vn = v.x * nx + v.y * ny + v.z * nz;
      if (vn < 0) {
        const j = -(1 + GRENADE.bounce) * vn;
        v.x += nx * j; v.y += ny * j; v.z += nz * j;
        v.x *= GRENADE.friction; v.y *= GRENADE.friction; v.z *= GRENADE.friction;
        if (ny > 0.5) grounded = true;
        if (-vn > 3.2) SFX.nadeBounce(p.x, p.y, p.z);
      } else if (ny > 0.5) {
        grounded = true;
      }
    }

    const B = MAP.bounds;
    if (p.x < B.minX + r) { p.x = B.minX + r; if (v.x < 0) v.x = -v.x * GRENADE.bounce; }
    else if (p.x > B.maxX - r) { p.x = B.maxX - r; if (v.x > 0) v.x = -v.x * GRENADE.bounce; }
    if (p.z < B.minZ + r) { p.z = B.minZ + r; if (v.z < 0) v.z = -v.z * GRENADE.bounce; }
    else if (p.z > B.maxZ - r) { p.z = B.maxZ - r; if (v.z > 0) v.z = -v.z * GRENADE.bounce; }
  }

  const v = n.vel, p = n.pos;
  if (grounded) {
    const drag = Math.exp(-GRENADE.groundDrag * dt);
    v.x *= drag; v.z *= drag;
    if (v.y !== 0) v.y = 0;
    if (Math.hypot(v.x, v.z) < GRENADE.restSpeed) {
      v.x = 0; v.z = 0; n.sleeping = true;
    }
  }
  if (n.mesh) {
    n.mesh.position.set(p.x, p.y, p.z);
    if (!n.sleeping) {
      const spin = Math.min(Math.hypot(v.x, v.y, v.z), 22);
      n.mesh.rotation.x += n.spinX * dt * (0.35 + spin * 0.12);
      n.mesh.rotation.z += n.spinZ * dt * (0.35 + spin * 0.12);
    }
  }
}

function stepGrenades(dt) {
  for (let i = G.nades.length - 1; i >= 0; i--) {
    const n = G.nades[i];
    nadeStepPhysics(n, dt);
    if (n.ghost) {
      n.age += dt;
      if (n.age > GRENADE.fuse + GRENADE.ghostGrace) removeGrenade(n);
      continue;
    }
    n.fuse -= dt;
    if (n.fuse <= 0) explodeGrenade(n);
  }
}

/* =====================================================================
   PLAYER INPUT
   ===================================================================== */
const KEY = {};
const IN = {
  lookDX: 0, lookDY: 0, firing: false, aiming: false, sprinting: false, locked: false,
  fireSeq: 0, reloadSeq: 0, nadeSeq: 0, slideSeq: 0, nadeReq: false,
  slideReq: false, lastCPressAt: -Infinity
};
let mouseSens = 0.0021;

function initInput() {
  addEventListener('keydown', e => {
    if (e.code === 'Tab') e.preventDefault();
    KEY[e.code] = true;
    if (!G.started) return;
    if (e.code === 'KeyR' && !e.repeat) { IN.reloadSeq++; tryReload(G.player); }
    if (e.code === 'KeyG' && !e.repeat && !G.paused && !G.over && G.player && G.player.alive) {
      IN.nadeSeq++;
      IN.nadeReq = true;
    }
    if (e.code === 'KeyC' && !e.repeat && !G.paused && !G.over && G.player && G.player.alive) {
      const now = performance.now();
      if (now - IN.lastCPressAt <= SLIDE.doubleTap * 1000) {
        IN.lastCPressAt = -Infinity;
        IN.slideReq = true;
        IN.slideSeq++;
      } else IN.lastCPressAt = now;
    }
    if (e.code === 'Digit1') switchWeapon('smg');
    if (e.code === 'Digit2') switchWeapon('shotgun');
    if (e.code === 'Digit3') switchWeapon('rifle');
    if (e.code === 'Digit4') switchWeapon('bazooka');
    if (e.code === 'Tab') setBoard(true);
    if (e.code === 'Escape') { /* browser exits lock; handled below */ }
  });
  addEventListener('keyup', e => {
    KEY[e.code] = false;
    if (e.code === 'Tab') setBoard(false);
  });
  addEventListener('mousedown', e => {
    if (!IN.locked) return;
    if (e.button === 0) {
      if (!IN.firing) IN.fireSeq++;
      IN.firing = true;
    } else if (e.button === 2) {
      IN.aiming = true;
    }
  });
  addEventListener('mouseup', e => {
    if (e.button === 0) IN.firing = false;
    else if (e.button === 2) IN.aiming = false;
  });
  addEventListener('contextmenu', e => { if (IN.locked) e.preventDefault(); });
  addEventListener('wheel', e => {
    if (!IN.locked) return;
    const order = ['smg', 'shotgun', 'rifle', 'bazooka'];
    const i = order.indexOf(G.player.weapon);
    switchWeapon(order[(i + (e.deltaY > 0 ? 1 : order.length - 1)) % order.length]);
  }, { passive: true });

  addEventListener('mousemove', e => {
    if (!IN.locked) return;
    const dx = e.movementX || 0, dy = e.movementY || 0;
    const sens = mouseSens * (G.player.ads ? ADS_SENS_MUL : 1);
    G.player.yaw -= dx * sens;
    G.player.pitch = clamp(G.player.pitch - dy * sens, -1.45, 1.45);
    IN.lookDX = clamp(IN.lookDX + dx * 0.006, -1, 1);
    IN.lookDY = clamp(IN.lookDY + dy * 0.006, -1, 1);
  });

  document.addEventListener('pointerlockchange', () => {
    IN.locked = document.pointerLockElement === canvas;
    if (!IN.locked) { IN.aiming = false; IN.firing = false; }
    if (!IN.locked && G.started && !G.over) setPaused(true);
    else if (IN.locked) setPaused(false);
  });
}
/* Pointer Lock throws if there was no user gesture (autostart, headless).
   That's not fatal — the match still runs, you just aren't mouse-looking. */
function requestLock() {
  try {
    if (!canvas.requestPointerLock) return;
    const r = canvas.requestPointerLock();       // newer Chrome returns a Promise
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch (e) {}
}
function exitPointerLock() { try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) {} }

function switchWeapon(id) {
  if (!WBY[id] || G.player.weapon === id) return;
  G.player.weapon = id;
  const w = WBY[id];
  if (G.player.ammo > w.mag) G.player.ammo = w.mag;
  if (!G.player._ammoBy) G.player._ammoBy = {};
  // keep per-weapon ammo so switching isn't a free reload
  const store = G.player._ammoBy;
  if (store[id] === undefined) store[id] = { ammo: w.mag, reserve: w.reserve };
  G.player.ammo = store[id].ammo; G.player.reserve = store[id].reserve;
  G.player.reloadT = 0;
  vmSetWeapon(id);
  SFX.swap();
  updateHUD();
}
function syncPlayerAmmoStore() {
  const p = G.player;
  if (!p._ammoBy) p._ammoBy = {};
  p._ammoBy[p.weapon] = { ammo: p.ammo, reserve: p.reserve };
}

/* Kills refill the current weapon's reserve (capped at its base reserve). */
function awardKillAmmo(a) {
  const w = WBY[a.weapon];
  if (!w || !w.killAmmo) return;
  const before = a.reserve;
  a.reserve = Math.min(w.reserve, a.reserve + w.killAmmo);
  if (a.isPlayer && a.reserve !== before) syncPlayerAmmoStore();
}

/* Passive grenade refill: +1 grenade every GRENADE.regenEvery seconds, up to carry. */
function stepNadeRegen(a, dt) {
  if (!a.alive) return;
  if (a.nades >= GRENADE.carry) { a.nadeRegenT = 0; return; }
  a.nadeRegenT = (a.nadeRegenT || 0) + dt;
  while (a.nadeRegenT >= GRENADE.regenEvery) {
    a.nadeRegenT -= GRENADE.regenEvery;
    a.nades = Math.min(GRENADE.carry, a.nades + 1);
  }
}

/* Slow passive refill: one full magazine every ammoRegenEvery seconds, up to
   the base reserve. Each weapon keeps its own clock so holstered weapons keep
   regenerating too. */
function stepAmmoRegen(a, dt) {
  if (!a.alive) return;
  if (!a._ammoBy) a._ammoBy = {};
  if (!a._ammoRegenT) a._ammoRegenT = {};
  for (const w of WEAPONS) {
    const equipped = a.weapon === w.id;
    const entry = equipped ? null : a._ammoBy[w.id];
    let reserve = equipped ? a.reserve : (entry ? entry.reserve : w.reserve);
    if (reserve >= w.reserve) { a._ammoRegenT[w.id] = 0; continue; }
    let t = (a._ammoRegenT[w.id] || 0) + dt;
    while (t >= CFG.ammoRegenEvery) {
      t -= CFG.ammoRegenEvery;
      reserve = Math.min(w.reserve, reserve + w.mag);
    }
    a._ammoRegenT[w.id] = t;
    if (equipped) a.reserve = reserve;
    else if (entry) entry.reserve = reserve;
  }
}

/* =====================================================================
   SIMULATION STEP  (fixed 1/60)
   ===================================================================== */

/* Reads the live controls once per fixed tick. Local simulation, the host's
   copy of a guest and prediction replay all consume this same input shape. */
function samplePlayerInput() {
  const acceptsInput = !G.paused;
  const it = {
    fwd: acceptsInput ? (KEY.KeyW ? 1 : 0) - (KEY.KeyS ? 1 : 0) : 0,
    strafe: acceptsInput ? (KEY.KeyD ? 1 : 0) - (KEY.KeyA ? 1 : 0) : 0,
    jump: acceptsInput && !!KEY.Space,
    sprint: acceptsInput && (!!KEY.ShiftLeft || !!KEY.ShiftRight),
    crouch: acceptsInput && !!KEY.KeyC,
    fire: acceptsInput && !!IN.firing,
    aim: acceptsInput && !!IN.aiming,
    slide: acceptsInput && !!IN.slideReq,
    yaw: G.player ? G.player.yaw : 0,
    pitch: G.player ? G.player.pitch : 0,
    weapon: G.player ? G.player.weapon : 'smg',
    fireSeq: IN.fireSeq,
    reloadSeq: IN.reloadSeq,
    nadeSeq: IN.nadeSeq,
    slideSeq: IN.slideSeq
  };
  if (it.slide) IN.slideReq = false;
  return it;
}

/* Movement shared by local prediction, the host's remote actors and rollback
   replay. `kind` only gates presentation side effects. */
function applyMovement(a, it, dt, opts) {
  const kind = opts && opts.kind || 'replay';
  if (it.slide && a.onGround) {
    const sy0 = Math.sin(a.yaw), cy0 = Math.cos(a.yaw);
    let dx = sy0 * it.fwd - cy0 * it.strafe;
    let dz = cy0 * it.fwd + sy0 * it.strafe;
    const dl = Math.hypot(dx, dz);
    if (dl > 1e-4) { dx /= dl; dz /= dl; }
    else { dx = sy0; dz = cy0; }
    a.slideT = SLIDE.time;
    a.slideDirX = dx; a.slideDirZ = dz;
  }
  const holdSlide = !!(opts && opts.holdSlide);
  const wasSliding = !holdSlide && a.slideT > 0;
  const jumpNow = !!it.jump && a.onGround;
  const slideJump = wasSliding && jumpNow;
  if (slideJump) a.slideT = 0;
  if (!holdSlide && a.slideT > 0) a.slideT = Math.max(0, a.slideT - dt);
  const sliding = !holdSlide && a.slideT > 0;
  if (opts && opts.allowStance === false) {
    /* Paused local player keeps its current stance. */
  } else if (sliding || it.crouch) a.crouched = true;
  else if (a.crouched && !actorBlockedAt(a.pos.x, a.pos.y, a.pos.z, ACT.radius, ACT.height)) a.crouched = false;
  a.crouch = damp(a.crouch, a.crouched ? 1 : 0, CROUCH.blend, dt);
  const firing = !!it.fire;
  const wantAds = !!it.aim && a.reloadT <= 0;
  a.ads = wantAds;
  const sprintHeld = !!it.sprint && !wantAds && !a.crouched;
  const w = WBY[a.weapon];
  let speed = CFG.playerSpeed * w.speed;
  const sprinting = sprintHeld && it.fwd > 0 && !firing && a.reloadT <= 0;
  if (sprinting) speed *= CFG.sprintMul;
  if (a.crouched) speed *= CFG.crouchMul;
  if (wantAds) speed *= ADS_SPEED_MUL;

  /* forward = (sin y, cos y); right = cross(forward, up) = (-cos y, sin y).
     Getting this sign wrong makes D strafe left, which is subtle enough to
     ship: you still move sideways, just the wrong way. */
  const sy = Math.sin(a.yaw), cy = Math.cos(a.yaw);
  let mx = sy * it.fwd - cy * it.strafe;
  let mz = cy * it.fwd + sy * it.strafe;
  if (sliding) {
    const k = clamp(a.slideT / SLIDE.time, 0, 1);
    const slideSpeed = CFG.playerSpeed * w.speed * lerp(SLIDE.endMul, SLIDE.startMul, k);
    mx = a.slideDirX * slideSpeed;
    mz = a.slideDirZ * slideSpeed;
  } else {
    const ml = Math.hypot(mx, mz);
    if (ml > 1e-4) { mx = mx / ml * speed; mz = mz / ml * speed; }
  }

  const acc = a.onGround ? (sliding ? 24 : CFG.accelGround) : CFG.accelAir;
  a.vel.x = damp(a.vel.x, mx, acc, dt);
  a.vel.z = damp(a.vel.z, mz, acc, dt);
  if (jumpNow && (slideJump || !a.crouched)) { a.vel.y = JUMP_V; a.onGround = false; }

  const res = moveActor(a.pos, a.vel, dt, { height: ACT.height - CROUCH.drop * a.crouch });
  const wasGround = a.onGround;
  a.onGround = res.onGround;
  if (!wasGround && a.onGround && kind === 'local') { VM.landDip = 1; SFX.step(); fxShake(0.05); }

  // footsteps
  const spd = Math.hypot(a.vel.x, a.vel.z);
  if (a.onGround && spd > 1.2 && !sliding) {
    a.stepPhase += dt * (spd * 0.62);
    if (a.stepPhase > 1) {
      a.stepPhase -= 1;
      if (kind === 'local') SFX.step();
      else if (kind === 'remote') SFX.step(a.pos.x, a.pos.y, a.pos.z);
    }
  }
  return { sliding, sprinting, sprintHeld, spd };
}

function stepPlayer(a, dt, it) {
  a.aimYaw = a.yaw; a.aimPitch = a.pitch;
  if (!a.alive) {
    a.ads = false;
    a.slideT = 0;
    IN.slideReq = false;
    IN.nadeReq = false;
    if (typeof netIsGuest === 'function' && netIsGuest()) return;
    a.respawnT -= dt;
    if (a.respawnT <= 0) { respawnActor(a); hideDeadScreen(); }
    return;
  }
  const acceptsInput = !G.paused;
  const inp = it || samplePlayerInput();
  const moved = applyMovement(a, inp, dt, {
    kind: 'local', holdSlide: !acceptsInput, allowStance: acceptsInput
  });
  IN.sprinting = moved.sprintHeld;
  const firing = !!inp.fire;
  const sprinting = moved.sprinting;
  const spd = moved.spd;

  if (a.reloadT > 0) { a.reloadT -= dt; if (a.reloadT <= 0) finishReload(a); }
  if (a.fireCd > 0) a.fireCd -= dt;
  if (a.nadeCd > 0) a.nadeCd = Math.max(0, a.nadeCd - dt);
  a.aiming = firing || (!sprinting && spd < 4.5);

  if (firing && !sprinting) {
    const w2 = WBY[a.weapon];
    if (w2.auto) fireWeapon(a);
    else if (!IN._heldSemi) { if (fireWeapon(a)) IN._heldSemi = true; }
  }
  if (!firing) IN._heldSemi = false;
  if (acceptsInput && IN.nadeReq) {
    IN.nadeReq = false;
    /* Guests don't own the world: the host throws from the nadeSeq edge
       carried in our input packet and echoes a visual back. */
    if (!(typeof netIsGuest === 'function' && netIsGuest())) tryThrowGrenade(a);
  }
  syncPlayerAmmoStore();
}

function switchRemoteWeapon(a, id) {
  if (!WBY[id] || a.weapon === id) return;
  if (!a._ammoBy) a._ammoBy = {};
  a._ammoBy[a.weapon] = { ammo: a.ammo, reserve: a.reserve };
  a.weapon = id;
  const w = WBY[id];
  const saved = a._ammoBy[id] || { ammo: w.mag, reserve: w.reserve };
  a.ammo = clamp(saved.ammo, 0, w.mag);
  a.reserve = Math.max(0, saved.reserve);
  a.reloadT = 0;
}

/* The host simulates remote humans one queued guest input per fixed tick,
   using the exact same movement code the guest predicts with. Consuming the
   queue in order (instead of re-reading whichever packet arrived last) keeps
   the host's timeline a replay of the guest's own: repeated and skipped
   records were what made guests rubber-band when the host was remote. */
function stepRemotePlayer(a, dt) {
  const queued = a.inputQueue && a.inputQueue.length ? a.inputQueue.shift() : null;
  if (queued) {
    a.netInput = queued;
    a.ackedSeq = queued.seq;
  }
  if (!a.alive) {
    /* Ack any action that landed while dead so it can't fire off by itself
       the instant this player respawns. */
    if (a.netInput) {
      if (a.netInput.nadeSeq > a.lastNadeSeq) a.lastNadeSeq = a.netInput.nadeSeq;
      if ((a.netInput.slideSeq || 0) > (a.lastSlideSeq || 0)) a.lastSlideSeq = a.netInput.slideSeq;
      if (a.netInput.fireSeq > a.lastFireSeq) a.lastFireSeq = a.netInput.fireSeq;
      if (a.netInput.reloadSeq > a.lastReloadSeq) a.lastReloadSeq = a.netInput.reloadSeq;
    }
    a.respawnT -= dt;
    if (a.respawnT <= 0) {
      respawnActor(a);
      if (a.plate) a.plate.sprite.visible = true;
    }
    return;
  }

  const fresh = a.netInput && G.time - (a.netInputAt || 0) <= 0.45;
  const lastSlideSeq = a.lastSlideSeq || 0;
  const it = fresh ? a.netInput : {
    fwd: 0, strafe: 0, jump: false, sprint: false, fire: false, aim: false, crouch: false,
    fireSeq: a.lastFireSeq, reloadSeq: a.lastReloadSeq, nadeSeq: a.lastNadeSeq,
    slideSeq: lastSlideSeq, yaw: a.yaw, pitch: a.pitch, weapon: a.weapon
  };
  a.yaw = Number.isFinite(it.yaw) ? it.yaw : a.yaw;
  a.pitch = Number.isFinite(it.pitch) ? clamp(it.pitch, -1.45, 1.45) : a.pitch;
  a.aimYaw = a.yaw; a.aimPitch = a.pitch;
  switchRemoteWeapon(a, it.weapon);

  if (it.reloadSeq > a.lastReloadSeq) {
    a.lastReloadSeq = it.reloadSeq;
    tryReload(a);
  }
  if (it.nadeSeq > a.lastNadeSeq) {
    a.lastNadeSeq = it.nadeSeq;
    tryThrowGrenade(a);
  }
  let slideReq = false;
  if ((it.slideSeq || 0) > lastSlideSeq) {
    a.lastSlideSeq = it.slideSeq;
    slideReq = true;
  }

  const inp = {
    fwd: clamp(it.fwd || 0, -1, 1),
    strafe: clamp(it.strafe || 0, -1, 1),
    jump: !!it.jump,
    sprint: !!it.sprint,
    crouch: !!it.crouch,
    fire: !!it.fire,
    aim: !!it.aim,
    slide: slideReq
  };
  const moved = applyMovement(a, inp, dt, { kind: 'remote' });

  if (a.reloadT > 0) { a.reloadT -= dt; if (a.reloadT <= 0) finishReload(a); }
  if (a.fireCd > 0) a.fireCd -= dt;
  if (a.nadeCd > 0) a.nadeCd = Math.max(0, a.nadeCd - dt);

  a.aiming = inp.fire || (!moved.sprinting && moved.spd < 4.5);
  const w = WBY[a.weapon];
  /* Mirror stepPlayer's trigger handling tick for tick: the input queue
     replays the guest's own records one per tick, so both sides must agree
     on every shot (ammo, fireCd and semi-auto holds included). */
  if (inp.fire && !moved.sprinting) {
    const rewind = typeof netLagCompRewindTime === 'function' ? netLagCompRewindTime(a) : null;
    if (w.auto) fireWeapon(a, rewind);
    else if (!a.netHeldSemi) { if (fireWeapon(a, rewind)) a.netHeldSemi = true; }
  }
  if (!inp.fire) a.netHeldSemi = false;

  if (!a._ammoBy) a._ammoBy = {};
  a._ammoBy[a.weapon] = { ammo: a.ammo, reserve: a.reserve };
}

const _viewSelf = { id: 0, pos: null, vel: null, yaw: 0, pitch: 0, health: 0, maxHealth: 0,
                    ammo: 0, magSize: 0, reserve: 0, onGround: false, reloading: false };
const _viewOthers = [];
const _view = { time: 0, nav: null, rng: rng, self: _viewSelf, actors: _viewOthers, canSee: canSee };

/* Test-map dummy: stays on its pad, never shoots, turns to face the
   player so hitboxes and health bars are easy to read, and respawns on
   the same pad after it is killed. */
function stepStaticBot(a, dt) {
  if (!a.alive) {
    a.respawnT -= dt;
    if (a.respawnT <= 0) { respawnActor(a); if (a.plate) a.plate.sprite.visible = true; }
    return;
  }
  a.vel.x = 0; a.vel.y = 0; a.vel.z = 0;
  a.onGround = true;
  a.aiming = false;
  a.ads = false;
  const p = G.player;
  if (p && p.alive) {
    a.aimYaw = Math.atan2(p.pos.x - a.pos.x, p.pos.z - a.pos.z);
    a.aimPitch = 0;
  }
}

function stepBot(a, dt) {
  if (!a.alive) {
    a.respawnT -= dt;
    if (a.respawnT <= 0) { respawnActor(a); if (a.plate) a.plate.sprite.visible = true; }
    return;
  }
  const w = WBY[a.weapon];

  _viewOthers.length = 0;
  for (const o of G.actors) if (o !== a) _viewOthers.push(o);
  _viewSelf.id = a.id; _viewSelf.pos = a.pos; _viewSelf.vel = a.vel;
  _viewSelf.yaw = yawFlip(a.aimYaw); _viewSelf.pitch = a.aimPitch;   // -> contract yaw
  _viewSelf.health = a.health; _viewSelf.maxHealth = a.maxHealth;
  _viewSelf.ammo = a.ammo; _viewSelf.magSize = w.mag; _viewSelf.reserve = a.reserve;
  _viewSelf.onGround = a.onGround; _viewSelf.reloading = a.reloadT > 0;
  _view.time = G.time; _view.nav = G.nav;

  let it;
  if (a.brain && G.aiOK) {
    try { it = AI.think(a.brain, _view, dt); }
    catch (e) { G.aiErr = String(e && e.message || e); a.brain = null; it = fallbackThink(a, dt); }
  } else it = fallbackThink(a, dt);
  if (!it) it = fallbackThink(a, dt);

  // sanitise: a NaN here would silently teleport a bot out of the world
  let mvx = Number.isFinite(it.moveX) ? clamp(it.moveX, -1, 1) : 0;
  let mvz = Number.isFinite(it.moveZ) ? clamp(it.moveZ, -1, 1) : 0;
  a.aimYaw = Number.isFinite(it.aimYaw) ? yawFlip(it.aimYaw) : a.aimYaw;   // contract -> engine
  a.aimPitch = Number.isFinite(it.aimPitch) ? clamp(it.aimPitch, -1.5, 1.5) : 0;
  a.state = it.state || '';

  const ml = Math.hypot(mvx, mvz);
  const speed = CFG.botSpeed * w.speed;
  if (ml > 1e-4) { mvx = mvx / ml * speed; mvz = mvz / ml * speed; }
  const acc = a.onGround ? CFG.accelGround : CFG.accelAir;
  a.vel.x = damp(a.vel.x, mvx, acc, dt);
  a.vel.z = damp(a.vel.z, mvz, acc, dt);
  if (it.jump && a.onGround) { a.vel.y = JUMP_V; a.onGround = false; }

  const res = moveActor(a.pos, a.vel, dt, {});
  a.onGround = res.onGround;

  if (a.reloadT > 0) { a.reloadT -= dt; if (a.reloadT <= 0) finishReload(a); }
  if (a.fireCd > 0) a.fireCd -= dt;
  if (it.reload) tryReload(a);
  a.aiming = !!it.targetId;
  if (it.fire) fireWeapon(a);

  const spd = Math.hypot(a.vel.x, a.vel.z);
  if (a.onGround && spd > 1.2) {
    a.stepPhase += dt * (spd * 0.6);
    if (a.stepPhase > 1) { a.stepPhase -= 1; SFX.step(a.pos.x, a.pos.y, a.pos.z); }
  }
}

function simulate(dt) {
  G.time += dt;
  G.tick++;
  const guest = typeof netIsGuest === 'function' && netIsGuest();
  if (!guest && !G.over && G.time >= CFG.matchTime) {
    endMatch(matchLeader(), 'time');
    return;
  }
  for (const a of G.actors) {
    if (a.shield > 0) a.shield = Math.max(0, a.shield - dt);
    if (!guest) { stepAmmoRegen(a, dt); stepNadeRegen(a, dt); }
    /* Guests predict their own reserve refill; the host only confirms it. */
    else if (a.isPlayer) stepAmmoRegen(a, dt);
  }
  let localInput = samplePlayerInput();
  if (guest && typeof netGuestInputTick === 'function') localInput = netGuestInputTick(localInput);
  stepPlayer(G.player, dt, localInput);
  for (const a of G.actors) {
    if (a.isPlayer) continue;
    if (guest) continue;
    if (a.controller === 'remote') {
      stepRemotePlayer(a, dt);
    } else if (a.controller === 'bot') {
      if (a.static) stepStaticBot(a, dt);
      else stepBot(a, dt);
    }
  }
  stepGrenades(dt);
  stepRockets(dt);

  // mannequins settle back upright after being shot
  for (const m of WORLD.mannequins) {
    const u = m.userData;
    if (Math.abs(u.spin) > 0.001) {
      m.rotation.y += u.spin * dt;
      u.spin *= Math.exp(-2.6 * dt);
      if (Math.abs(u.spin) < 0.02) u.spin = 0;
    }
    if (u.lean > 0.001) {
      u.lean = Math.max(0, u.lean - dt * 0.9);
      m.rotation.z = Math.sin(u.lean * 9) * u.lean * 0.28;
    }
  }
  if (typeof netAfterSimulation === 'function') netAfterSimulation(dt);
}

/* =====================================================================
   MATCH / SCREEN FLOW
   ===================================================================== */
function startMatch() {
  SFX.init(); SFX.resume();
  setupMatch();
  G.started = true; G.over = false;
  G.paused = false; G.fixedAcc = 0;
  document.getElementById('title').classList.add('off');
  const dead = document.getElementById('dead');
  dead.classList.add('off');
  delete dead.dataset.wasUp;
  document.getElementById('over').classList.add('off');
  setDamageDirsCleared();
  restoreBoard();                       // put the scoreboard back on the HUD
  document.getElementById('hud').classList.remove('hide');
  IN.slideReq = false; IN.lastCPressAt = -Infinity;
  IN.nadeReq = false; IN.nadeSeq = 0; IN.slideSeq = 0;
  VM.throwT = 0;
  vmSetWeapon('smg', true);
  document.getElementById('play').textContent = 'Partida con bots';
  const again = document.getElementById('again');
  again.disabled = false;
  again.textContent = 'Jugar otra vez';
  showHint('Gana quien logre primero ' + CFG.killsToWin + ' bajas o lidere cuando se agoten ' + Math.round(CFG.matchTime / 60) + ' minutos');
  requestLock();
}
