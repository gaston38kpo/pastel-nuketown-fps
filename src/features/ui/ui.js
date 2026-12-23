/* =====================================================================
   PASTEL ITO — HUD, killfeed, scoreboard, screens
   ===================================================================== */
const $ = id => document.getElementById(id);
const elHp = $('hpbar'), elHpN = $('hpnum'), elAmmo = $('acount'), elWName = $('wname');
const elReload = $('reloading'), elSlots = $('wslots').children;
const elNadeRow = $('nadeRow'), elNadeCount = $('nadeCount');
const elScore = $('tScore'), elLead = $('tLead'), elGoal = $('tGoal'), elTime = $('tTime');
const elFeed = $('feed'), elHint = $('hint'), elBoard = $('board'), elBoardBody = $('boardBody');
const elHitmark = $('hitmark'), elDmg = $('dmg'), elHeal = $('heal');
const elCross = { u: $('cU'), d: $('cD'), l: $('cL'), r: $('cR') };
const elCrossRoot = $('cross');
const elScope = $('scope');

let crossSpread = 8, crossPunch = 0, hitmarkT = 0, dmgFlash = 0, healFlash = 0;

/* Where the scoreboard lives when no full-screen card is up. */
const boardHome = elBoard.parentNode;
function restoreBoard() {
  if (elBoard.parentNode !== boardHome) boardHome.appendChild(elBoard);
  elBoard.classList.remove('on');
}
const damageDirs = [];

function updateHUD() {
  const p = G.player;
  if (!p) return;
  const f = clamp(p.health / p.maxHealth, 0, 1);
  elHp.style.width = (f * 100) + '%';
  elHp.classList.toggle('low', f <= 0.35);
  elHpN.textContent = String(Math.max(0, Math.ceil(p.health)));

  const w = WBY[p.weapon];
  elWName.textContent = w.name;
  elAmmo.innerHTML = p.ammo + '<small>/' + p.reserve + '</small>';
  elAmmo.classList.toggle('empty', p.ammo === 0);
  elReload.textContent = p.reloadT > 0 ? 'Recargando' : (p.ammo === 0 ? 'Pulsa R para recargar' : '');

  const order = ['smg', 'shotgun', 'rifle', 'bazooka'];
  for (let i = 0; i < elSlots.length; i++) elSlots[i].classList.toggle('on', order[i] === p.weapon);

  const nades = p.nades === undefined ? GRENADE.carry : p.nades;
  if (elNadeCount) elNadeCount.textContent = String(nades);
  if (elNadeRow) elNadeRow.classList.toggle('empty', nades <= 0);

  elScore.textContent = String(p.kills);
  elGoal.textContent = String(CFG.killsToWin);
  if (elTime) {
    const left = Math.max(0, Math.ceil(CFG.matchTime - G.time));
    elTime.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    elTime.classList.toggle('low', left <= 10);
  }
  let lead = G.actors[0];
  for (const a of G.actors) if (a.kills > lead.kills) lead = a;
  elLead.textContent = lead.kills > 0 ? (lead.isPlayer ? 'Tú' : lead.name) : '—';
}

function sniperScoped(p) {
  return !!(p && p.ads && p.alive && p.weapon === 'rifle' &&
    G.started && !G.paused && !G.over);
}
function setCrosshairPunch(px) { crossPunch = Math.max(crossPunch, px); }
function updateCrosshair(dt) {
  const p = G.player;
  const spd = p ? Math.hypot(p.vel.x, p.vel.z) : 0;
  const w = p ? WBY[p.weapon] : WEAPONS[0];
  const ads = !!(p && p.ads);
  const scoped = sniperScoped(p);
  const base = (7 + spd * 1.5 + (w.id === 'shotgun' ? 9 : (w.id === 'bazooka' ? 12 : 0)) + (p && !p.onGround ? 6 : 0)) * (ads ? 0.3 : 1);
  crossPunch = Math.max(0, crossPunch - dt * 60);
  crossSpread = damp(crossSpread, base + crossPunch * (ads ? 0.3 : 1), 16, dt);
  if (elScope) elScope.classList.toggle('on', scoped);
  if (elCrossRoot) {
    elCrossRoot.classList.toggle('ads', ads);
    elCrossRoot.classList.toggle('scoped', scoped);
  }
  const s = crossSpread;
  elCross.u.style.top = (-s - 11 + 22) + 'px'; elCross.u.style.transform = 'translateY(' + (-s) + 'px)';
  elCross.d.style.top = (22 + s) + 'px';
  elCross.l.style.left = 'calc(50% - ' + (s + 11) + 'px)';
  elCross.r.style.left = 'calc(50% + ' + s + 'px)';
  elCross.u.style.top = 'calc(50% - ' + (s + 11) + 'px)'; elCross.u.style.transform = '';
  elCross.d.style.top = 'calc(50% + ' + s + 'px)';

  if (hitmarkT > 0) {
    hitmarkT -= dt;
    elHitmark.style.opacity = String(clamp(hitmarkT / 0.22, 0, 1));
    elHitmark.style.transform = 'scale(' + (1.45 - clamp(hitmarkT / 0.22, 0, 1) * 0.45) + ')';
  } else elHitmark.style.opacity = '0';

  if (dmgFlash > 0) { dmgFlash -= dt; elDmg.style.opacity = String(clamp(dmgFlash / 0.45, 0, 1) * 0.9); }
  else elDmg.style.opacity = '0';
  if (healFlash > 0) { healFlash -= dt; elHeal.style.opacity = String(clamp(healFlash / 0.5, 0, 1) * 0.7); }
  else elHeal.style.opacity = '0';
}
function showHitmarker(head) {
  hitmarkT = 0.22;
  for (const s of elHitmark.children) s.style.background = head ? '#ffe27a' : '#ffffff';
}
function flashDamage() { dmgFlash = 0.45; }

/* ---- directional damage arrows ---- */
function addDamageDir(from) {
  const el = document.createElement('div');
  el.className = 'dind';
  $('hud').appendChild(el);
  damageDirs.push({ el, from, t: 1.1 });
  if (damageDirs.length > 5) { const d = damageDirs.shift(); d.el.remove(); }
}
function setDamageDirsCleared() { while (damageDirs.length) damageDirs.pop().el.remove(); }
function updateDamageDirs(dt) {
  const p = G.player;
  for (let i = damageDirs.length - 1; i >= 0; i--) {
    const d = damageDirs[i];
    d.t -= dt;
    if (d.t <= 0 || !p) { d.el.remove(); damageDirs.splice(i, 1); continue; }
    const ang = Math.atan2(d.from.pos.x - p.pos.x, d.from.pos.z - p.pos.z);
    const rel = angDelta(p.yaw, ang);
    d.el.style.transform = 'rotate(' + (-rel) + 'rad)';
    d.el.style.opacity = String(clamp(d.t / 1.1, 0, 1));
  }
}

/* ---- killfeed ---- */
const feedItems = [];
function addKillFeed(from, target) {
  const el = document.createElement('div');
  el.className = 'fitem';
  const w = from ? WBY[from.weapon] : null;
  const nm = (a) => {
    const s = document.createElement('b');
    s.textContent = a.isPlayer ? 'Tú' : a.name;
    s.style.color = a.isPlayer ? '#d4638f' : '#4a3f5c';
    return s;
  };
  if (from && from !== target) {
    el.appendChild(nm(from));
    const ic = document.createElement('span'); ic.className = 'ic'; ic.textContent = w ? w.icon : '💥';
    el.appendChild(ic);
  } else {
    const ic = document.createElement('span'); ic.className = 'ic'; ic.textContent = '💀';
    el.appendChild(ic);
  }
  el.appendChild(nm(target));
  elFeed.appendChild(el);
  feedItems.push({ el, t: 5.0 });
  if (feedItems.length > 5) { const f = feedItems.shift(); f.el.remove(); }
}
function updateFeed(dt) {
  for (let i = feedItems.length - 1; i >= 0; i--) {
    const f = feedItems[i];
    f.t -= dt;
    if (f.t <= 0) { f.el.remove(); feedItems.splice(i, 1); continue; }
    if (f.t < 0.6) f.el.style.opacity = String(f.t / 0.6);
  }
}

/* ---- hint toast ---- */
let hintT = 0;
function showHint(text) { elHint.textContent = text; hintT = 2.4; }
function updateHint(dt) {
  if (hintT > 0) {
    hintT -= dt;
    const u = clamp(hintT / 0.4, 0, 1) * clamp((2.4 - hintT) / 0.25, 0, 1);
    elHint.style.opacity = String(u);
  } else elHint.style.opacity = '0';
}

/* ---- scoreboard ---- */
/* The board centres itself on the viewport, so on its own it lands right on
   top of any full-screen card. Whenever one is up, park it inside that card
   instead — checking the scores while dead is a thing players actually do. */
function setBoard(on) {
  if (on) {
    refreshBoard();
    const dead = document.getElementById('dead');
    if (!G.over && !dead.classList.contains('off')) dead.appendChild(elBoard);
    else if (!G.over && elBoard.parentNode !== boardHome) boardHome.appendChild(elBoard);
  } else if (!G.over && elBoard.parentNode !== boardHome) {
    boardHome.appendChild(elBoard);
  }
  elBoard.classList.toggle('on', on);
}
function refreshBoard() {
  const rows = G.actors.slice().sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  elBoardBody.innerHTML = '';
  for (const a of rows) {
    const tr = document.createElement('tr');
    if (a.isPlayer) tr.className = 'me';
    const td0 = document.createElement('td');
    const sw = document.createElement('span');
    sw.className = 'sw';
    sw.style.background = '#' + a.colors.body.toString(16).padStart(6, '0');
    td0.appendChild(sw);
    td0.appendChild(document.createTextNode(a.isPlayer ? 'Tú' : a.name));
    tr.appendChild(td0);
    for (const v of [a.kills, a.deaths, a.bestStreak]) {
      const td = document.createElement('td'); td.textContent = String(v); tr.appendChild(td);
    }
    elBoardBody.appendChild(tr);
  }
}

/* ---- death + match-over screens ---- */
function showDeadScreen(from) {
  $('deadBy').textContent = from && from !== G.player ? (from.name + ' te eliminó') : 'Caíste en combate';
  $('dead').classList.remove('off');
}
function hideDeadScreen() { $('dead').classList.add('off'); if (!G.over) restoreBoard(); }
function updateDeadScreen() {
  if (G.player && !G.player.alive) $('deadCd').textContent = String(Math.max(1, Math.ceil(G.player.respawnT)));
}
function showOverScreen(winner) {
  const rows = G.actors.slice().sort((a, b) => b.kills - a.kills);
  const place = rows.indexOf(G.player) + 1;
  $('overBig').textContent = winner.isPlayer ? '¡Ganaste!' : (winner.name + ' gana');
  $('overRank').textContent = (G.endReason === 'time' ? '¡Se acabó el tiempo!  ·  ' : '') +
    'Tu puesto: ' + place + ' / ' + rows.length +
    '  ·  ' + G.player.kills + ' bajas / ' + G.player.deaths + ' muertes  ·  Mejor racha ' + G.player.bestStreak;
  refreshBoard();
  const over = $('over');
  over.insertBefore(elBoard, $('again'));
  elBoard.classList.add('on');
  const again = $('again');
  const lobbyButton = $('overLobby');
  if (lobbyButton) lobbyButton.hidden = !netIsMultiplayer();
  if (netIsGuest()) {
    again.textContent = 'Esperando al anfitrión';
    again.disabled = true;
  } else if (netIsHost()) {
    again.textContent = 'Iniciar siguiente ronda';
    again.disabled = false;
  } else {
    again.textContent = 'Jugar otra vez';
    again.disabled = false;
  }
  over.classList.remove('off');
}

/* ---- pause ---- */
function setPaused(p) {
  if (G.over) return;
  G.paused = p;
  const dead = $('dead');
  if (p && G.started) {
    netSetPauseMenu(true);
    $('title').classList.remove('off');
    $('play').textContent = 'Continuar';
    /* Pausing while dead used to soft-lock: #dead and #title share a z-index
       and #dead is later in the DOM, so the death card painted over the pause
       menu and swallowed the RESUME click. And because the sim is halted while
       paused, the respawn timer never ran either — stuck for good. Stash the
       death card for the duration; it comes back on resume if still dead. */
    if (!dead.classList.contains('off')) { dead.classList.add('off'); dead.dataset.wasUp = '1'; }
    restoreBoard();
  } else if (G.started) {
    netSetPauseMenu(false);
    $('title').classList.add('off');
    if (dead.dataset.wasUp === '1' && G.player && !G.player.alive) dead.classList.remove('off');
    delete dead.dataset.wasUp;
  }
}
