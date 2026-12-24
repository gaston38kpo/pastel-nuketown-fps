/* =====================================================================
   PASTEL ITO — host-authoritative browser multiplayer

   The WebSocket server is deliberately only a room relay. The host browser
   runs the existing simulation and publishes snapshots; guests predict their
   own movement, send input, and interpolate everybody else.
   ===================================================================== */

const NETP = globalThis.PASTEL_ITO_PROTOCOL;
const NET_MAP_REDIRECT_KEY = 'pastel-ito-map-redirect';
const NET_INTERP_DELAY = (NETP && NETP.INTERP_DELAY) || 0.1;
const NET_SNAPSHOT_INTERVAL = 1 / 30;
const NET_PING_INTERVAL = 1000;
const NET_HISTORY_TICKS = 72;
/* Max guest inputs the host may hold before applying them. Arrival jitter
   makes the FIFO grow on every hiccup; since one input is consumed per tick
   it never drains by itself, so the backlog is capped to a few ticks. */
const NET_INPUT_BACKLOG = 3;

/* Multiplayer always uses the same application origin. The HTTP page,
   room list and WebSocket relay are served by this one deployment. */
const NET = {
  mode: 'solo',                 // solo | connecting | host | guest
  phase: 'idle',                // idle | connecting | lobby | playing
  socket: null,
  room: '',
  config: { name: '', locked: false, bots: 0, max: NETP ? NETP.MAX_PLAYERS : 10,
    map: MAP ? (MAP.id === 'test' ? 'classic' : MAP.id) : (NETP ? NETP.DEFAULT_MAP_ID : 'classic') },
  id: '',
  members: [],
  round: 0,
  wanted: null,
  manualClose: false,
  starting: false,
  inputSeq: 0,
  snapshotAcc: 0,
  lastSnapshotTick: -1,
  lastInputSentAt: 0,
  eventSeq: 0,
  eventQueue: [],
  lastEventSeq: 0,
  actorManifest: null,
  lastKillerId: null,
  scoreSignature: '',
  snaps: [],
  interpOffset: null,
  pending: [],
  rttMs: 0,
  pingSeq: 0,
  lastPingAt: 0,
  history: [],
  connectTimer: 0,
  roomsBusy: false,
  roomsTimer: 0
};

function netIsHost() { return NET.mode === 'host'; }
function netIsGuest() { return NET.mode === 'guest'; }
function netIsMultiplayer() { return netIsHost() || netIsGuest(); }
function netHasTransport() { return NET.mode !== 'solo'; }
function netSocketOpen() { return NET.socket && NET.socket.readyState === WebSocket.OPEN; }

function netMapLabel(id) {
  if (id === 'classic') return 'Ito clásico';
  if (id === 'grande') return 'Avenida grande';
  if (id === 'dust2') return 'El arenero';
  if (id === 'test') return 'Mapa de pruebas';
  return id;
}

function netColorForIndex(i) {
  const c = BOT_COLORS[(i + 7) % BOT_COLORS.length];
  return { body: c.body, trim: c.trim, name: c.name };
}

function netMemberWithColor(member, i) {
  return {
    id: member.id,
    name: member.name,
    role: member.role,
    colors: netColorForIndex(i)
  };
}

function netLocalPlayerInfo() {
  if (!netIsMultiplayer()) return { id: null, name: 'Tú', colors: PLAYER_COLOR };
  const i = Math.max(0, NET.members.findIndex(m => m.id === NET.id));
  const m = NET.members[i] || { id: NET.id, name: 'Jugador' };
  return { id: NET.id, name: m.name, colors: netColorForIndex(i) };
}

function netAuthorityRoster() {
  if (!netIsHost()) return [];
  const out = [];
  for (let i = 0; i < NET.members.length; i++) {
    const m = NET.members[i];
    if (m.id !== NET.id) out.push(netMemberWithColor(m, i));
  }
  return out;
}

function netBotCount(humanCount) {
  if (netIsGuest()) return 0;
  if (netIsHost()) return Math.max(0, Math.min(NET.config.bots, NET.config.max - humanCount));
  return CFG.bots;
}

function netSameOriginURL() {
  return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
}

function netWsURL() {
  if (location.protocol === 'file:') return 'ws://localhost:8080/ws';
  return netSameOriginURL();
}

/* Same server, plain HTTP. The room list is a poll rather than a socket
   message on purpose: browsing happens before you have joined anything, and
   the relay drops sockets that sit around without entering a room. */
function netRoomsURL() {
  const socketURL = netWsURL();
  if (!socketURL) return null;
  try {
    const u = new URL(socketURL);
    u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
    u.pathname = '/rooms';
    u.search = '';
    return u.toString();
  } catch (e) {
    return null;
  }
}


function netRoomsPanelOpen() {
  if (TEST_MODE) return false;
  const title = document.getElementById('title');
  const menu = document.getElementById('menu');
  return !!title && !title.classList.contains('off') &&
         !!menu && !menu.hidden && !menu.classList.contains('pause');
}

function netOpenJoinPanel(roomCode) {
  const menu = document.getElementById('menu');
  const settings = document.getElementById('settingsPanel');
  const createPanel = document.getElementById('createRoomPanel');
  const joinPanel = document.getElementById('joinRoomPanel');
  const input = document.getElementById('roomCode');
  if (settings) settings.hidden = true;
  if (createPanel) createPanel.hidden = true;
  if (menu) menu.hidden = true;
  if (input && roomCode) input.value = NETP.normalizeRoomCode(roomCode);
  if (joinPanel) joinPanel.hidden = false;
  if (input) input.focus();
}
function netRenderRooms(rooms, message) {
  const list = document.getElementById('roomList');
  if (!list) return;
  list.innerHTML = '';

  if (!rooms || !rooms.length) {
    const empty = document.createElement('li');
    empty.className = 'rooms-empty';
    empty.textContent = message || 'No hay salas disponibles por ahora. ¡Crea una!';
    list.appendChild(empty);
    return;
  }

  for (const room of rooms) {
    const li = document.createElement('li');

    const code = document.createElement('strong');
    code.textContent = room.code;
    li.appendChild(code);

    const summary = document.createElement('div');
    summary.className = 'room-summary';
    const roomName = document.createElement('span');
    roomName.textContent = (room.locked ? '🔒 ' : '') + room.name;
    const host = document.createElement('small');
    host.textContent = 'Anfitrión: ' + room.host + ' · Mapa: ' + netMapLabel(room.map);
    summary.append(roomName, host);
    li.appendChild(summary);

    const seats = document.createElement('b');
    seats.textContent = room.players + '/' + room.max + ' humanos · ' + room.bots + ' bots';
    li.appendChild(seats);

    const join = document.createElement('button');
    join.className = 'mini-btn';
    join.type = 'button';
    join.textContent = 'Unirse';
    join.addEventListener('click', () => {
      const password = document.getElementById('joinPassword');
      if (room.locked && password && !password.value) {
        netStatus('Esta sala requiere contraseña. Ingrésala para unirte.', 'error');
        netOpenJoinPanel(room.code);
        password.focus();
        return;
      }
      netConnect('join', room.code);
    });
    li.appendChild(join);

    list.appendChild(li);
  }
}

function netRefreshRooms(manual) {
  if (TEST_MODE) return;
  if (NET.roomsBusy || typeof fetch !== 'function') return;
  if (!manual && !netRoomsPanelOpen()) return;

  const url = netRoomsURL();
  if (!url) {
    netRenderRooms(null, 'La dirección del servidor multijugador no es válida.');
    return;
  }

  NET.roomsBusy = true;
  const control = typeof AbortController === 'function' ? new AbortController() : null;
  const bail = control ? setTimeout(() => control.abort(), 4000) : 0;

  fetch(url, { cache: 'no-store', signal: control ? control.signal : undefined })
    .then(response => (response.ok ? response.json() : Promise.reject(response.status)))
    .then(body => {
      const rooms = NETP.cleanRoomSummaries(body && body.rooms, NETP.MAX_ROOM_LIST);
      /* A refresh that lands after the player has already left the menu must
         not repaint a list they can no longer act on. */
      if (netRoomsPanelOpen()) netRenderRooms(rooms);
    })
    .catch(() => {
      if (netRoomsPanelOpen())
        netRenderRooms(null, 'No se puede conectar al servidor de salas por ahora.');
    })
    .then(() => {
      if (bail) clearTimeout(bail);
      NET.roomsBusy = false;
    });
}

function netSend(msg, lossy) {
  if (!netSocketOpen()) return false;
  if (NET.socket.bufferedAmount > 1024 * 1024) {
    netStatus('La latencia de red es demasiado alta; desconectando.', 'error');
    try { NET.socket.close(1013, 'client backpressure'); } catch (e) {}
    return false;
  }
  if (lossy && NET.socket.bufferedAmount > 128 * 1024) return false;
  try {
    const encoded = JSON.stringify(msg);
    if (!encoded || (NETP && encoded.length > NETP.MAX_MESSAGE_BYTES)) return false;
    NET.socket.send(encoded);
    return true;
  } catch (e) {
    return false;
  }
}

function netCleanMembers(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > NETP.MAX_PLAYERS) return null;
  const ids = new Set();
  const members = [];
  let hosts = 0;
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
        typeof raw.id !== 'string' || !raw.id || raw.id.length > 80 ||
        typeof raw.name !== 'string' || (raw.role !== 'host' && raw.role !== 'guest') ||
        ids.has(raw.id)) return null;
    const name = NETP.cleanPlayerName(raw.name);
    if (!name) return null;
    ids.add(raw.id);
    if (raw.role === 'host') hosts++;
    members.push({ id: raw.id, name: name, role: raw.role });
  }
  return hosts === 1 ? members : null;
}

function netCleanRoomConfig(value, humanCount) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const map = NETP.sanitizeMapId(value.map);
  if (!map.ok) return null;
  const config = NETP.cleanPublicRoomConfig(value, humanCount);
  if (!config) return null;
  config.map = map.value;
  return config;
}

function netStatus(text, kind) {
  const el = document.getElementById('netStatus');
  if (!el) return;
  el.textContent = text || '';
  el.dataset.kind = kind || '';
}

function netErrorText(code) {
  const messages = {
    'invalid-name': 'Ingresa un nombre de jugador válido.',
    'server-full': 'El servidor de salas está lleno. Inténtalo más tarde.',
    'room-code-exhausted': 'No se puede crear una sala en este momento. Inténtalo de nuevo.',
    'room-not-found': 'No se encontró esa sala. Revisa el código.',
    'match-started': 'La partida de esa sala ya comenzó.',
    'room-full': 'La sala está llena.',
    'invalid-input': 'Datos de acción no válidos. Vuelve a conectar.',
    'already-in-room': 'Sal de la sala actual antes de unirte a otra.',
    'guest-only': 'Solo los jugadores unidos a la sala pueden enviar acciones.',
    'host-only': 'Solo el anfitrión puede hacer esto.',
    'already-started': 'La partida ya comenzó.',
    'invalid-snapshot': 'Datos de sincronización de la partida no válidos.',
    'invalid-event': 'Datos de eventos de la partida no válidos.',
    'unknown-type': 'Se recibió un mensaje multijugador desconocido.',
    'rate-limit': 'Demasiadas acciones seguidas; conexión cerrada.',
    'invalid-message': 'Mensaje multijugador no válido.',
    'invalid-shape': 'Formato de datos multijugador no válido.',
    'version': 'La versión del juego no coincide. Recarga la página e inténtalo de nuevo.',
    'not-in-room': 'Primero crea o únete a una sala.',
    'invalid-room-config': 'El nombre, la contraseña o los bots de la sala no son válidos.',
    'wrong-password': 'Contraseña de sala incorrecta.',
    'wrong-map': 'La sala usa otro mapa. Recargando el mapa correcto…',
    'invalid-bot-count': 'La cantidad de bots está fuera del rango permitido para la sala.',
    'bots-restricted': 'Solo usertesting puede crear o configurar salas con bots.',
    'config-locked': 'No puedes cambiar la configuración durante la partida.',
    'not-enough-players': 'Se necesitan al menos dos participantes; invita a otro jugador.'
  };
  return messages[code] || 'Ocurrió un error en el servicio multijugador. Inténtalo más tarde.';
}

function netRecoverVersionMismatch(message) {
  const key = 'pastel-ito-version-reload';
  const now = Date.now();
  let lastReload = 0;
  try { lastReload = Number(sessionStorage.getItem(key)) || 0; } catch (e) {}
  if (now - lastReload < 15000) {
    const expected = Number.isSafeInteger(message && message.expected)
      ? ' (protocolo del servidor ' + message.expected + ', protocolo de esta página ' + NETP.VERSION + ')'
      : '';
    netStatus('La página y el servicio multijugador siguen desincronizados' + expected + '. Inténtalo más tarde.', 'error');
    return;
  }
  try { sessionStorage.setItem(key, String(now)); } catch (e) {}
  netStatus('Se detectó una actualización del modo multijugador. Recargando la página…');
  setTimeout(() => location.reload(), 600);
}

function netRedirectToRoomMap(roomCode, mapId) {
  const checked = NETP.sanitizeMapId(mapId);
  const room = NETP.normalizeRoomCode(roomCode);
  if (!checked.ok || room.length !== NETP.ROOM_CODE_LENGTH || checked.value === MAP.id) return false;

  try {
    const raw = sessionStorage.getItem(NET_MAP_REDIRECT_KEY);
    let pending = null;
    if (raw) {
      try { pending = JSON.parse(raw); } catch (e) {}
    }
    if (pending && pending.room === room && pending.map === checked.value) return false;
    sessionStorage.setItem(NET_MAP_REDIRECT_KEY, JSON.stringify({ room: room, map: checked.value }));
  } catch (e) {
    return false;
  }

  const url = new URL(location.href);
  if (checked.value === 'classic') url.searchParams.delete('map');
  else url.searchParams.set('map', checked.value);
  url.searchParams.set('room', room);
  url.searchParams.delete('autostart');
  netResetTransport();
  netShowMainMenu();
  netStatus(netErrorText('wrong-map'));
  location.href = url.toString();
  return true;
}

function netRenderRoomConfig() {
  const name = document.getElementById('lobbyName');
  if (name) name.textContent = NET.config.name || 'Sala multijugador';
  const lock = document.getElementById('lobbyLock');
  if (lock) lock.textContent = NET.config.locked ? '🔒 Con contraseña' : 'Abierta a todos';
  const map = document.getElementById('lobbyMap');
  if (map) map.textContent = netMapLabel(NET.config.map);
  const bots = document.getElementById('lobbyBotCount');
  const botsField = document.getElementById('lobbyBotField');
  if (bots) {
    const maxBots = Math.max(0, NET.config.max - NET.members.length);
    for (const option of bots.options) option.disabled = Number(option.value) > maxBots;
    bots.value = String(Math.min(NET.config.bots, maxBots));
    bots.disabled = !netIsHost() || NET.phase !== 'lobby' || !TEST_USER;
    // Bot setup is a testing tool: hide it entirely for everyone else.
    bots.hidden = !TEST_USER;
  }
  if (botsField) botsField.hidden = !TEST_USER;
  const hint = document.getElementById('lobbyBotHint');
  if (hint) hint.textContent = netIsHost()
    ? 'El anfitrión puede ajustarlo antes de iniciar'
    : 'Solo el anfitrión puede ajustarlo';
  const total = document.getElementById('lobbyCombatants');
  if (total) total.textContent = (NET.members.length + NET.config.bots) + ' participantes en total';
}

function netShowLobby() {
  const menu = document.getElementById('menu');
  const lobby = document.getElementById('lobby');
  if (menu) menu.hidden = true;
  if (lobby) lobby.hidden = false;
  const code = document.getElementById('lobbyCode');
  if (code) code.textContent = NET.room || '······';
  const start = document.getElementById('netStart');
  const play = document.getElementById('play');
  if (play) play.disabled = false;
  if (start) {
    start.hidden = !netIsHost();
    start.disabled = NET.phase !== 'lobby';
  }
  netRenderMembers();
  netRenderRoomConfig();
}

function netShowMainMenu(message) {
  const menu = document.getElementById('menu');
  const lobby = document.getElementById('lobby');
  if (menu) { menu.hidden = false; menu.classList.remove('pause'); }
  if (lobby) lobby.hidden = true;
  const settings = document.getElementById('settingsPanel');
  if (settings) settings.hidden = true;
  const createPanel = document.getElementById('createRoomPanel');
  const createConfirm = document.getElementById('createRoomConfirm');
  if (createPanel) createPanel.hidden = true;
  if (createConfirm) createConfirm.disabled = false;
  const joinPanel = document.getElementById('joinRoomPanel');
  const joinConfirm = document.getElementById('joinRoomConfirm');
  if (joinPanel) joinPanel.hidden = true;
  if (joinConfirm) joinConfirm.disabled = false;
  const joinPassword = document.getElementById('joinPassword');
  const createPassword = document.getElementById('createRoomPassword');
  if (joinPassword) joinPassword.value = '';
  if (createPassword) createPassword.value = '';
  const overLobby = document.getElementById('overLobby');
  if (overLobby) overLobby.hidden = true;
  const play = document.getElementById('play');
  if (play) { play.textContent = 'Partida con bots'; play.disabled = false; }
  const host = document.getElementById('hostGame');
  const join = document.getElementById('joinGame');
  if (host) host.disabled = false;
  if (join) join.disabled = false;
  const note = document.getElementById('menuNote');
  if (note) note.textContent = message || (TEST_MODE
    ? 'El mapa de pruebas es solo para partidas locales de usertesting.'
    : 'Elige un modo o únete rápido desde la lista de salas públicas.');
  netRefreshRooms(true);
}

function netSetPauseMenu(paused) {
  const menu = document.getElementById('menu');
  const lobby = document.getElementById('lobby');
  if (menu) {
    menu.hidden = false;
    menu.classList.toggle('pause', !!paused);
  }
  if (lobby) lobby.hidden = true;
  const note = document.getElementById('menuNote');
  if (note && paused)
    note.textContent = netIsMultiplayer() ? 'La sala multijugador sigue activa mientras el menú está abierto.' : 'El juego está en pausa.';
}

function netRenderMembers() {
  const list = document.getElementById('roster');
  if (!list) return;
  list.innerHTML = '';
  for (const member of NET.members) {
    const li = document.createElement('li');
    const sw = document.createElement('i');
    const i = NET.members.indexOf(member);
    sw.style.background = '#' + netColorForIndex(i).body.toString(16).padStart(6, '0');
    li.appendChild(sw);
    const name = document.createElement('span');
    name.textContent = member.name + (member.id === NET.id ? ' (tú)' : '');
    li.appendChild(name);
    const role = document.createElement('b');
    role.textContent = member.role === 'host' ? 'Anfitrión' : 'Listo';
    li.appendChild(role);
    list.appendChild(li);
  }
  const count = document.getElementById('rosterCount');
  if (count) count.textContent = NET.members.length + ' / ' + (NETP ? NETP.MAX_PLAYERS : 10);
  netRenderRoomConfig();
}

function netResetTransport() {
  if (NET.connectTimer) clearTimeout(NET.connectTimer);
  NET.connectTimer = 0;
  if (NET.socket) {
    NET.manualClose = true;
    try { NET.socket.close(1000, 'leaving'); } catch (e) {}
  }
  NET.socket = null;
  NET.mode = 'solo';
  NET.phase = 'idle';
  NET.room = '';
  NET.config = { name: '', locked: false, bots: 0, max: NETP ? NETP.MAX_PLAYERS : 10,
    map: MAP ? (MAP.id === 'test' ? 'classic' : MAP.id) : (NETP ? NETP.DEFAULT_MAP_ID : 'classic') };
  NET.id = '';
  NET.members = [];
  NET.round = 0;
  NET.wanted = null;
  NET.starting = false;
  NET.inputSeq = 0;
  NET.snapshotAcc = 0;
  NET.lastSnapshotTick = -1;
  NET.lastInputSentAt = 0;
  NET.eventSeq = 0;
  NET.eventQueue = [];
  NET.lastEventSeq = 0;
  NET.actorManifest = null;
  NET.lastKillerId = null;
  NET.scoreSignature = '';
  NET.snaps = [];
  NET.interpOffset = null;
  NET.pending = [];
  NET.rttMs = 0;
  NET.pingSeq = 0;
  NET.lastPingAt = 0;
  NET.history = [];
  NET.manualClose = false;
}

function netConnect(kind, requestedRoom) {
  if (TEST_MODE) {
    netStatus('El mapa de pruebas solo funciona en partida local.', 'error');
    return;
  }
  if (!NETP || typeof WebSocket !== 'function') {
    netStatus('Este navegador no admite multijugador.', 'error');
    return;
  }
  const nameEl = document.getElementById('playerName');
  const name = NETP.cleanPlayerName(nameEl && nameEl.value);
  if (nameEl) nameEl.value = name;
  try { localStorage.setItem('pastel-ito-name', name); } catch (e) {}
  const room = NETP.normalizeRoomCode(requestedRoom || '');
  if (kind === 'join' && room.length !== 6) {
    netStatus('Ingresa el código de sala de 6 caracteres.', 'error');
    return;
  }

  const createOptions = kind === 'create' ? NETP.sanitizeRoomOptions({
    name: document.getElementById('createRoomName').value,
    password: document.getElementById('createRoomPassword').value,
    bots: isTestUserName(name) ? Number(document.getElementById('createBotCount').value) : 0,
    listed: !!document.getElementById('roomPublic').checked,
    map: MAP.id === 'test' ? NETP.DEFAULT_MAP_ID : MAP.id
  }) : null;
  if (createOptions && !createOptions.ok) {
    netStatus('Revisa el nombre, la contraseña y los bots de la sala.', 'error');
    return;
  }
  const joinPassword = NETP.sanitizeRoomPassword(
    (document.getElementById('joinPassword') || {}).value || ''
  );
  if (!joinPassword.ok) {
    netStatus('La contraseña de la sala es demasiado larga o no es válida.', 'error');
    return;
  }

  const listedEl = document.getElementById('roomPublic');
  const listed = !listedEl || !!listedEl.checked;

  netResetTransport();
  NET.mode = 'connecting';
  NET.phase = 'connecting';
  NET.wanted = {
    kind, name, room, listed,
    roomName: createOptions ? createOptions.value.name : '',
    password: createOptions ? createOptions.value.password : joinPassword.value,
    bots: createOptions ? createOptions.value.bots : 0
  };
  netStatus(kind === 'create' ? 'Creando sala…' : 'Buscando sala ' + room + '…');
  const hostBtn = document.getElementById('hostGame');
  const joinBtn = document.getElementById('joinGame');
  const playBtn = document.getElementById('play');
  const createConfirm = document.getElementById('createRoomConfirm');
  const joinConfirm = document.getElementById('joinRoomConfirm');
  if (hostBtn) hostBtn.disabled = true;
  if (joinBtn) joinBtn.disabled = true;
  if (playBtn) playBtn.disabled = true;
  if (createConfirm) createConfirm.disabled = kind === 'create';
  if (joinConfirm) joinConfirm.disabled = kind === 'join';

  const socketURL = netWsURL();
  if (!socketURL) {
    netResetTransport();
    netShowMainMenu();
    netStatus('La dirección del servidor multijugador no es válida.', 'error');
    return;
  }

  let ws;
  try { ws = new WebSocket(socketURL); }
  catch (e) {
    netResetTransport();
    netShowMainMenu();
    netStatus('No se pudo conectar al servidor multijugador.', 'error');
    return;
  }
  NET.socket = ws;
  ws.addEventListener('open', () => {
    if (NET.socket !== ws || !NET.wanted) return;
    const w = NET.wanted;
    if (w.kind === 'create') {
      netSend({
        t: 'create', v: NETP.VERSION, name: w.name,
        roomName: w.roomName, password: w.password,
        bots: w.bots, listed: w.listed,
        map: MAP.id === 'test' ? NETP.DEFAULT_MAP_ID : MAP.id
      });
    } else {
      netSend({
        t: 'join', v: NETP.VERSION, room: w.room, name: w.name, password: w.password,
        map: MAP.id === 'test' ? NETP.DEFAULT_MAP_ID : MAP.id
      });
    }
  });
  ws.addEventListener('message', e => netHandleWire(e.data));
  ws.addEventListener('error', () => {
    if (NET.socket === ws && NET.phase === 'connecting') {
      netStatus('No se puede acceder al servidor multijugador.', 'error');
      try { ws.close(); } catch (e) {}
    }
  });
  ws.addEventListener('close', () => {
    if (NET.socket !== ws) return;
    const wasPlaying = NET.phase === 'playing';
    const manual = NET.manualClose;
    NET.socket = null;
    if (!manual) {
      if (wasPlaying) {
        netEndSession('Se perdió la conexión. Vuelve al menú y reconéctate.');
      } else {
        NET.mode = 'solo'; NET.phase = 'idle';
        netShowMainMenu('La conexión se cerró. Verifica que el servidor del juego esté funcionando.');
        netStatus('La conexión está cerrada.', 'error');
      }
    }
    if (hostBtn) hostBtn.disabled = false;
    if (joinBtn) joinBtn.disabled = false;
    if (playBtn) playBtn.disabled = false;
    if (createConfirm) createConfirm.disabled = false;
    if (joinConfirm) joinConfirm.disabled = false;
  });
  NET.connectTimer = setTimeout(() => {
    if (NET.phase !== 'connecting') return;
    netStatus('El servidor multijugador no respondió a tiempo.', 'error');
    try { ws.close(); } catch (e) {}
  }, 9000);
}

function netHandleWire(raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch (e) { return; }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

  if (msg.t === 'room') {
    const members = netCleanMembers(msg.members);
    const config = netCleanRoomConfig(msg.config, members && members.length);
    const room = NETP.normalizeRoomCode(msg.room);
    if (NET.phase !== 'connecting' || typeof msg.id !== 'string' || !msg.id ||
        msg.id.length > 80 || room.length !== 6 ||
        (msg.role !== 'host' && msg.role !== 'guest') || !members || !config ||
        typeof msg.started !== 'boolean' ||
        !members.some(member => member.id === msg.id && member.role === msg.role)) {
      if (NET.socket) try { NET.socket.close(1008, 'invalid room handshake'); } catch (e) {}
      return;
    }
    if (msg.role === 'guest' && MAP.id !== 'test' && config.map !== MAP.id) {
      if (!netRedirectToRoomMap(room, config.map) && NET.socket) {
        try { NET.socket.close(1008, 'room map mismatch'); } catch (e) {}
      }
      return;
    }
    if (NET.connectTimer) clearTimeout(NET.connectTimer);
    NET.connectTimer = 0;
    NET.id = msg.id;
    NET.room = room;
    NET.mode = msg.role === 'host' ? 'host' : 'guest';
    NET.phase = 'lobby';
    NET.members = members;
    NET.config = config;
    const createPanel = document.getElementById('createRoomPanel');
    const createConfirm = document.getElementById('createRoomConfirm');
    if (createPanel) createPanel.hidden = true;
    if (createConfirm) createConfirm.disabled = false;
    const joinPanel = document.getElementById('joinRoomPanel');
    const joinConfirm = document.getElementById('joinRoomConfirm');
    if (joinPanel) joinPanel.hidden = true;
    if (joinConfirm) joinConfirm.disabled = false;
    const joinPassword = document.getElementById('joinPassword');
    const createPassword = document.getElementById('createRoomPassword');
    if (joinPassword) joinPassword.value = '';
    if (createPassword) createPassword.value = '';
    /* Adopt the room's round at the handshake. Joining a room that has
       already played a round leaves NET.round behind otherwise, and every
       subsequent `start` looks like it skipped ahead and gets ignored. */
    NET.round = Number.isSafeInteger(msg.round) && msg.round >= 0 ? msg.round : 0;
    /* Joining a room whose match is already running drops straight into the
       round: the handshake carries the current round, and the next snapshot
       spawns the player and every other combatant. */
    if (msg.started && netIsGuest()) {
      netBeginMatch();
      netStatus('Te uniste a una partida en curso.');
      return;
    }
    netShowLobby();
    netStatus(netIsHost() ? 'Sala creada. Comparte el código para iniciar la partida.'
      : 'Te uniste a la sala. Esperando a que el anfitrión inicie la partida.');
    return;
  }
  if (msg.t === 'members') {
    const members = netCleanMembers(msg.members);
    const config = netCleanRoomConfig(msg.config, members && members.length);
    if (!netIsMultiplayer() || !members || !config || !members.some(member => member.id === NET.id)) return;
    NET.members = members;
    NET.config = config;
    netRenderMembers();
    if (netIsHost() && NET.phase === 'playing' &&
        netSyncRemotePlayers()) netAfterSimulation(0, true);
    return;
  }
  if (msg.t === 'config') {
    const config = netCleanRoomConfig(msg.config, NET.members.length);
    if (!netIsMultiplayer() || NET.phase !== 'lobby' || !config) return;
    NET.config = config;
    netRenderRoomConfig();
    return;
  }
  if (msg.t === 'start') {
    const members = netCleanMembers(msg.members);
    const config = netCleanRoomConfig(msg.config, members && members.length);
    /* Rounds only ever move forward. Requiring exactly +1 breaks any client
       whose baseline came from the handshake rather than from round 1. */
    if (!netIsMultiplayer() || !Number.isSafeInteger(msg.round) ||
        msg.round <= NET.round || !members || !config ||
        !members.some(member => member.id === NET.id)) return;
    NET.round = msg.round;
    NET.members = members;
    NET.config = config;
    NET.starting = false;
    netBeginMatch();
    return;
  }
  if (msg.t === 'lobby' && netIsGuest() && NET.phase === 'playing' &&
      msg.round === NET.round) {
    const config = netCleanRoomConfig(msg.config, NET.members.length);
    if (!config) return;
    NET.config = config;
    NET.phase = 'lobby';
    netShowRemoteMatchOver(typeof msg.winner === 'string' ? msg.winner : null);
    return;
  }
  if (msg.t === 'input' && netIsHost() && NET.phase === 'playing' &&
      msg.round === NET.round && typeof msg.from === 'string') {
    const a = G.actors.find(x => x.controller === 'remote' && x.netId === msg.from);
    if (!a) return;
    const checked = NETP.sanitizeInput(msg, a.lastInputSeq);
    if (!checked.ok) return;
    a.inputQueue.push(checked.value);
    if (a.inputQueue.length > NET_INPUT_BACKLOG)
      a.inputQueue.splice(0, a.inputQueue.length - NET_INPUT_BACKLOG);
    a.lastInputSeq = checked.value.seq;
    a.netInputAt = G.time;
    a.netRtt = checked.value.rtt;
    return;
  }
  if (msg.t === 'ping' && netIsHost() && NET.phase === 'playing' &&
      msg.round === NET.round && typeof msg.from === 'string') {
    if (!Number.isSafeInteger(msg.id) || msg.id < 1 || !Number.isFinite(msg.at)) return;
    netSend({
      t: 'pong', v: NETP.VERSION, round: NET.round,
      id: msg.id, at: msg.at, to: msg.from
    });
    return;
  }
  if (msg.t === 'pong' && netIsGuest() && NET.phase === 'playing' &&
      msg.round === NET.round) {
    if (!Number.isSafeInteger(msg.id) || msg.id < 1 || !Number.isFinite(msg.at)) return;
    const rtt = performance.now() - msg.at;
    if (rtt >= 0 && rtt < 5000) {
      NET.rttMs = NET.rttMs > 0 ? lerp(NET.rttMs, rtt, 0.35) : rtt;
    }
    return;
  }
  if (msg.t === 'snapshot' && netIsGuest() && NET.phase === 'playing' &&
      msg.round === NET.round) {
    netApplySnapshot(msg);
    return;
  }
  if (msg.t === 'event' && netIsGuest() && NET.phase === 'playing' &&
      msg.round === NET.round && Array.isArray(msg.events) && msg.events.length <= 256) {
    for (const event of msg.events) netApplyEvent(event);
    return;
  }
  if (msg.t === 'room-closed') {
    netEndSession('El anfitrión cerró la sala.');
    return;
  }
  if (msg.t === 'error') {
    if (msg.code === 'wrong-map' && NETP.sanitizeMapId(msg.map).ok && msg.map !== MAP.id) {
      const room = NET.wanted && NET.wanted.room;
      if (netRedirectToRoomMap(room, msg.map)) return;
    }
    if (msg.code === 'version') {
      NET.starting = false;
      netResetTransport();
      netShowMainMenu();
      netRecoverVersionMismatch(msg);
      return;
    }
    const errorText = netErrorText(msg.code);
    NET.starting = false;
    if (NET.phase === 'connecting') {
      netResetTransport();
      netShowMainMenu();
      netStatus(errorText, 'error');
    } else {
      const start = document.getElementById('netStart');
      const again = document.getElementById('again');
      if (start) start.disabled = NET.phase !== 'lobby';
      if (again && G.over && netIsHost()) {
        again.disabled = false;
        again.textContent = 'Iniciar siguiente ronda';
      }
      netRenderRoomConfig();
      netStatus(errorText, 'error');
    }
  }
}

function netHostStart() {
  if (!netIsHost() || NET.starting ||
      (NET.phase !== 'lobby' && NET.phase !== 'playing')) return;
  NET.starting = true;
  const start = document.getElementById('netStart');
  const again = document.getElementById('again');
  if (start) start.disabled = true;
  if (again && G.over) {
    again.disabled = true;
    again.textContent = 'Iniciando…';
  }
  netStatus('Iniciando partida…');
  if (!netSend({ t: 'start', v: NETP.VERSION })) {
    NET.starting = false;
    if (start) start.disabled = false;
    if (again && G.over) {
      again.disabled = false;
      again.textContent = 'Iniciar siguiente ronda';
    }
    netStatus('No se pudo iniciar la partida. Inténtalo de nuevo.', 'error');
  }
}

function netBeginMatch() {
  NET.phase = 'playing';
  NET.starting = false;
  NET.inputSeq = 0;
  NET.snapshotAcc = 0;
  NET.lastSnapshotTick = -1;
  NET.lastInputSentAt = 0;
  NET.eventSeq = 0;
  NET.eventQueue = [];
  NET.lastEventSeq = 0;
  NET.actorManifest = null;
  NET.lastKillerId = null;
  NET.scoreSignature = '';
  NET.snaps = [];
  NET.interpOffset = null;
  NET.pending = [];
  NET.rttMs = 0;
  NET.pingSeq = 0;
  NET.lastPingAt = 0;
  NET.history = [];
  IN.firing = false;
  IN.aiming = false;
  IN._heldSemi = false;
  IN.fireSeq = 0;
  IN.reloadSeq = 0;
  startMatch();
  if (netIsHost()) {
    /* Establish the actor manifest before the first combat event can race
       ahead of it on a guest connection. */
    NET.snapshotAcc = NET_SNAPSHOT_INTERVAL;
    netAfterSimulation(0);
  }
  if (netIsMultiplayer()) {
    /* A message from the host is not a browser user gesture, so Pointer Lock
       cannot reliably start here. Leave a one-click deploy card. The host
       keeps simulating with neutral input while its card is open. */
    setPaused(true);
    const playBtn = document.getElementById('play');
    if (playBtn) { playBtn.disabled = false; playBtn.textContent = 'Entrar en combate'; }
    const note = document.getElementById('menuNote');
    if (note) note.textContent = 'La partida comenzó. Haz clic para entrar en combate.';
  }
  netStatus('');
  showHint(netIsHost() ? 'Eres el anfitrión de esta sala' : 'Conectado a la sala ' + NET.room);
}

function netLeaveLobby() {
  netResetTransport();
  netShowMainMenu();
  netStatus('');
}

function netReturnToLobby() {
  if (!netIsMultiplayer() || NET.phase !== 'lobby') return;
  IN.firing = false;
  IN.aiming = false;
  exitPointerLock();
  document.getElementById('hud').classList.add('hide');
  document.getElementById('dead').classList.add('off');
  document.getElementById('over').classList.add('off');
  restoreBoard();
  document.getElementById('title').classList.remove('off');
  G.started = false;
  G.over = false;
  G.paused = false;
  G.winner = null;
  netShowLobby();
  netStatus(netIsHost() ? 'Puedes ajustar los bots; inicia la siguiente ronda cuando estés listo.' : 'Esperando a que el anfitrión inicie la siguiente ronda.');
}

function netEndSession(message) {
  exitPointerLock();
  IN.firing = false;
  IN.aiming = false;
  IN.sprinting = false;
  document.getElementById('hud').classList.add('hide');
  document.getElementById('dead').classList.add('off');
  document.getElementById('over').classList.add('off');
  restoreBoard();
  document.getElementById('title').classList.remove('off');
  G.started = false;
  G.over = false;
  G.paused = false;
  G.winner = null;
  netResetTransport();
  netShowMainMenu(message);
  netStatus('');
}

function netSyncRemotePlayers() {
  const live = new Set(NET.members.map(m => m.id));
  let changed = false;
  for (const a of G.actors.slice()) {
    if (a.controller === 'remote' && !live.has(a.netId)) {
      detachActor(a);
      changed = true;
    }
  }
  for (let i = 0; i < NET.members.length; i++) {
    const m = NET.members[i];
    if (m.id === NET.id || G.actors.some(a => a.netId === m.id)) continue;
    const h = makeActor({
      name: m.name,
      netId: m.id,
      isHuman: true,
      controller: 'remote',
      colors: netColorForIndex(i),
      weapon: 'smg'
    });
    attachCharacter(h);
    G.actors.push(h);
    respawnActor(h, true);
    changed = true;
  }
  refreshBoard();
  return changed;
}

function netActorId(a) {
  return a && (a.netId || ('actor-' + a.id));
}

function netRound(v) { return Math.round(v * 1000) / 1000; }
function netPackActor(a) {
  return {
    id: a.id,
    netId: netActorId(a),
    name: a.name,
    human: !!a.isHuman,
    colors: { body: a.colors.body, trim: a.colors.trim, name: a.colors.name || '' },
    pos: [netRound(a.pos.x), netRound(a.pos.y), netRound(a.pos.z)],
    vel: [netRound(a.vel.x), netRound(a.vel.y), netRound(a.vel.z)],
    yaw: netRound(a.yaw),
    pitch: netRound(a.pitch),
    aimYaw: netRound(a.aimYaw),
    aimPitch: netRound(a.aimPitch),
    bodyYaw: netRound(a.bodyYaw),
    onGround: !!a.onGround,
    aiming: !!a.aiming,
    crouch: netRound(a.crouch || 0),
    health: netRound(a.health),
    maxHealth: a.maxHealth,
    alive: !!a.alive,
    deathT: netRound(a.deathT),
    respawnT: netRound(a.respawnT),
    shield: netRound(a.shield),
    weapon: a.weapon,
    ammo: a.ammo,
    reserve: a.reserve,
    nades: Math.max(0, Math.floor(a.nades || 0)),
    reloadT: netRound(a.reloadT),
    kills: a.kills,
    deaths: a.deaths,
    streak: a.streak,
    bestStreak: a.bestStreak,
    slideT: netRound(a.slideT || 0),
    slideX: netRound(a.slideDirX || 0),
    slideZ: netRound(a.slideDirZ || 0),
    /* Last input the host has simulated; the guest replays everything with
       a higher seq on top of this authoritative state. */
    ackSeq: a.isPlayer ? 0 : (a.ackedSeq || 0)
  };
}

function netFlushEvents() {
  if (!NET.eventQueue.length) return;
  const events = NET.eventQueue.splice(0, NET.eventQueue.length);
  netSend({
    t: 'event',
    v: NETP.VERSION,
    round: NET.round,
    events: events
  });
}

/* Called from the guest's fixed tick so prediction and the packet share the
   exact input that was simulated. Records stay queued until the host acks. */
function netGuestInputTick(base) {
  const p = G.player;
  const active = G.started && !G.paused && !G.over && p && p.alive;
  const rec = {
    seq: ++NET.inputSeq,
    fwd: active ? base.fwd : 0,
    strafe: active ? base.strafe : 0,
    jump: active && !!base.jump,
    sprint: active && !!base.sprint,
    crouch: active && !!base.crouch,
    fire: active && !!base.fire,
    aim: active && !!base.aim,
    slide: active && !!base.slide,
    yaw: p ? p.yaw : 0,
    pitch: p ? p.pitch : 0,
    weapon: p ? p.weapon : 'smg',
    fireSeq: IN.fireSeq,
    reloadSeq: IN.reloadSeq,
    nadeSeq: IN.nadeSeq,
    slideSeq: IN.slideSeq,
    rtt: Math.max(0, Math.min(NETP.MAX_INPUT_RTT_MS, Math.round(NET.rttMs || 0)))
  };
  const pending = NET.pending;
  pending.push(rec);
  if (pending.length > 240) pending.splice(0, pending.length - 240);
  return rec;
}

function netSendLatestInput() {
  const pending = NET.pending;
  const rec = pending[pending.length - 1];
  if (!rec) return false;
  const ok = netSend({
    t: 'input',
    v: NETP.VERSION,
    round: NET.round,
    seq: rec.seq,
    fwd: rec.fwd,
    strafe: rec.strafe,
    jump: rec.jump,
    sprint: rec.sprint,
    crouch: rec.crouch,
    fire: rec.fire,
    aim: rec.aim,
    fireSeq: rec.fireSeq,
    reloadSeq: rec.reloadSeq,
    nadeSeq: rec.nadeSeq,
    slideSeq: rec.slideSeq,
    rtt: rec.rtt,
    yaw: rec.yaw,
    pitch: rec.pitch,
    weapon: rec.weapon
  });
  NET.lastInputSentAt = performance.now();
  return ok;
}

/* Host-side snapshot history for lag compensation: one entry per fixed tick,
   covering the maximum rewind plus interpolation delay. */
function netRecordHistory() {
  if (!netIsHost()) return;
  const byId = Object.create(null);
  for (const a of G.actors) {
    if (!a.alive) continue;
    byId[a.id] = { x: a.pos.x, y: a.pos.y, z: a.pos.z, crouch: a.crouch || 0 };
  }
  const history = NET.history;
  history.push({ time: G.time, byId: byId });
  if (history.length > NET_HISTORY_TICKS) history.splice(0, history.length - NET_HISTORY_TICKS);
}

/* Time a guest's shot is resolved against. The guest renders the host's
   snapshot timeline INTERP_DELAY behind the arrival, so at fire time its view
   is (snapshot travel + INTERP_DELAY) old; by the time the input has travelled
   the full round trip back, the host rewinds by RTT + INTERP_DELAY. */
function netLagCompRewindTime(a) {
  if (!netIsHost() || !a) return null;
  const rtt = clamp(Number.isFinite(a.netRtt) ? a.netRtt : 0, 0, NETP.MAX_INPUT_RTT_MS);
  /* Records waiting in the input FIFO reach the host later than their send
     time implies, so subtract that backlog from the rewind target too. */
  const tick = typeof FIXED === 'number' ? FIXED : 1 / 60;
  const backlog = (a.inputQueue ? a.inputQueue.length : 0) * tick;
  return G.time - rtt / 1000 - NET_INTERP_DELAY - backlog;
}

function netRewindActors(time, ignoreId) {
  if (!netIsHost() || !NET.history.length) return null;
  const history = NET.history;
  const t = clamp(time, history[0].time, history[history.length - 1].time);
  let i = history.length - 1;
  while (i > 0 && history[i].time > t) i--;
  const a = history[i];
  const b = history[Math.min(i + 1, history.length - 1)];
  const span = b.time - a.time;
  const k = span > 1e-6 ? clamp((t - a.time) / span, 0, 1) : 1;
  const saved = [];
  for (const actor of G.actors) {
    if (actor.id === ignoreId) continue;
    const sa = a.byId[actor.id];
    if (!sa) continue;
    const sb = b.byId[actor.id] || sa;
    saved.push({
      actor: actor, x: actor.pos.x, y: actor.pos.y, z: actor.pos.z, crouch: actor.crouch
    });
    actor.pos.x = sa.x + (sb.x - sa.x) * k;
    actor.pos.y = sa.y + (sb.y - sa.y) * k;
    actor.pos.z = sa.z + (sb.z - sa.z) * k;
    actor.crouch = sa.crouch + ((sb.crouch || 0) - sa.crouch) * k;
  }
  return saved;
}

function netRestoreActors(saved) {
  if (!saved) return;
  for (const s of saved) {
    s.actor.pos.x = s.x;
    s.actor.pos.y = s.y;
    s.actor.pos.z = s.z;
    s.actor.crouch = s.crouch;
  }
}

function netAfterSimulation(dt, force) {
  if (netIsGuest()) {
    if (NET.phase !== 'playing' || !netSocketOpen()) return;
    netSendLatestInput();
    return;
  }
  if (!netIsHost() || NET.phase !== 'playing' || !netSocketOpen()) return;
  netRecordHistory();
  NET.snapshotAcc += dt;
  if (!force && NET.snapshotAcc < NET_SNAPSHOT_INTERVAL) return;
  NET.snapshotAcc = force ? 0 : NET.snapshotAcc % NET_SNAPSHOT_INTERVAL;
  netSend({
    t: 'snapshot',
    v: NETP.VERSION,
    round: NET.round,
    tick: G.tick,
    time: netRound(G.time),
    actors: G.actors.map(netPackActor),
    over: !!G.over,
    winner: G.winner ? netActorId(G.winner) : null
  }, !force);
  netFlushEvents();
}

/* Guest inputs are sent from the fixed simulation tick (60 Hz) in
   netAfterSimulation. This per-frame hook only runs the RTT probe and keeps a
   zeroed input flowing while the guest's fixed tick is paused or finished. */
function netFrame(now) {
  if (!netIsGuest() || NET.phase !== 'playing' || !G.player || !netSocketOpen()) return;
  if (now - NET.lastPingAt >= NET_PING_INTERVAL) {
    NET.lastPingAt = now;
    NET.pingSeq++;
    netSend({
      t: 'ping', v: NETP.VERSION, round: NET.round, id: NET.pingSeq,
      at: performance.now()
    });
  }
  if ((G.paused || G.over || !G.started) && now - NET.lastInputSentAt >= 100) {
    netGuestInputTick(samplePlayerInput());
    netSendLatestInput();
  }
}

function netFiniteIn(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function netSafeCount(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000;
}

function netValidActorState(s) {
  const b = MAP.bounds;
  return !!(s && typeof s === 'object' && !Array.isArray(s) &&
    Number.isSafeInteger(s.id) && s.id > 0 && s.id <= 100_000 &&
    typeof s.netId === 'string' && s.netId.length > 0 && s.netId.length <= 80 &&
    typeof s.name === 'string' && !!NETP.cleanPlayerName(s.name) &&
    typeof s.human === 'boolean' &&
    s.colors && typeof s.colors === 'object' && !Array.isArray(s.colors) &&
    Number.isSafeInteger(s.colors.body) && s.colors.body >= 0 && s.colors.body <= 0xffffff &&
    Number.isSafeInteger(s.colors.trim) && s.colors.trim >= 0 && s.colors.trim <= 0xffffff &&
    typeof s.colors.name === 'string' && s.colors.name.length <= 40 &&
    Array.isArray(s.pos) && s.pos.length === 3 &&
    netFiniteIn(s.pos[0], b.minX - 3, b.maxX + 3) &&
    netFiniteIn(s.pos[1], -2, 20) &&
    netFiniteIn(s.pos[2], b.minZ - 3, b.maxZ + 3) &&
    Array.isArray(s.vel) && s.vel.length === 3 &&
    s.vel.every(value => netFiniteIn(value, -80, 80)) &&
    netFiniteIn(s.yaw, -100, 100) && netFiniteIn(s.pitch, -2, 2) &&
    netFiniteIn(s.aimYaw, -100, 100) && netFiniteIn(s.aimPitch, -2, 2) &&
    netFiniteIn(s.bodyYaw, -100, 100) &&
    typeof s.onGround === 'boolean' && typeof s.aiming === 'boolean' &&
    (s.crouch === undefined || netFiniteIn(s.crouch, 0, 1)) &&
    netFiniteIn(s.health, 0, 500) && netFiniteIn(s.maxHealth, 1, 500) &&
    typeof s.alive === 'boolean' &&
    netFiniteIn(s.deathT, 0, 60) && netFiniteIn(s.respawnT, 0, 60) &&
    netFiniteIn(s.shield, 0, 60) && !!WBY[s.weapon] &&
    netSafeCount(s.ammo) && netSafeCount(s.reserve) &&
    netSafeCount(s.nades) &&
    netFiniteIn(s.reloadT, 0, 60) &&
    netSafeCount(s.kills) && netSafeCount(s.deaths) &&
    netSafeCount(s.streak) && netSafeCount(s.bestStreak) &&
    netFiniteIn(s.slideT, 0, 5) &&
    netFiniteIn(s.slideX, -1, 1) && netFiniteIn(s.slideZ, -1, 1) &&
    netSafeCount(s.ackSeq));
}

function netCreateReplica(s) {
  const colors = { body: s.colors.body, trim: s.colors.trim, name: s.colors.name };
  const a = makeActor({
    id: Number.isInteger(s.id) ? s.id : undefined,
    netId: s.netId,
    name: NETP.cleanPlayerName(s.name),
    controller: 'replica',
    isHuman: !!s.human,
    colors: colors,
    weapon: s.weapon
  });
  a.pos.x = s.pos[0]; a.pos.y = s.pos[1]; a.pos.z = s.pos[2];
  a.vel.x = s.vel[0]; a.vel.y = s.vel[1]; a.vel.z = s.vel[2];
  a.yaw = s.yaw; a.aimYaw = s.aimYaw; a.aimPitch = s.aimPitch; a.bodyYaw = s.bodyYaw;
  a.crouched = (s.crouch || 0) > 0.5;
  a.crouch = clamp(s.crouch || 0, 0, 1);
  a.slideT = s.slideT || 0;
  a.slideDirX = s.slideX || 0;
  a.slideDirZ = s.slideZ || 0;
  attachCharacter(a);
  G.actors.push(a);
  return a;
}

/* Applies the non-spatial part of an actor state immediately. Position and
   view angles travel through the interpolation buffer (remotes) or the
   rollback replay (local player). */
function netApplyActorState(a, s, local) {
  const wasAlive = a.alive;
  const oldHp = a.health;
  const oldWeapon = a.weapon;
  /* A living guest predicts its own gun, magazine and reload: copying the
     host's echoed values would undo every shot, switch and reload for a full
     round trip as each snapshot lands. Host state takes over on (re)spawn. */
  const predicted = local && wasAlive && !!s.alive;
  const hostWeapon = WBY[s.weapon] ? s.weapon : a.weapon;
  /* While a local weapon switch is still travelling to the host its echo
     still carries the old gun's magazine, which must not replace the new one. */
  const switchInFlight = predicted && hostWeapon !== a.weapon;
  a.name = NETP.cleanPlayerName(s.name);
  a.maxHealth = clamp(s.maxHealth, 1, 500);
  a.health = clamp(s.health, 0, a.maxHealth);
  a.alive = !!s.alive;
  a.respawnT = Math.max(0, s.respawnT || 0);
  a.shield = predicted
    ? Math.min(Math.max(0, a.shield || 0), Math.max(0, s.shield || 0))
    : Math.max(0, s.shield || 0);
  a.onGround = !!s.onGround;
  a.aiming = !!s.aiming;
  if (!predicted) {
    a.weapon = hostWeapon;
    a.ammo = Math.max(0, Math.floor(s.ammo || 0));
    a.reserve = Math.max(0, Math.floor(s.reserve || 0));
    a.reloadT = Math.max(0, s.reloadT || 0);
  } else if (!switchInFlight) {
    a.weapon = hostWeapon;
    /* A local reload may have started before the host heard about it; keep
       the longer timer so snapshots can neither cancel nor restart it. */
    a.reloadT = Math.max(a.reloadT || 0, Math.max(0, s.reloadT || 0));
  }
  a.nades = Math.max(0, Math.floor(s.nades || 0));
  a.kills = Math.max(0, Math.floor(s.kills || 0));
  a.deaths = Math.max(0, Math.floor(s.deaths || 0));
  a.streak = Math.max(0, Math.floor(s.streak || 0));
  a.bestStreak = Math.max(0, Math.floor(s.bestStreak || 0));

  if (local) {
    if (Number.isInteger(s.id)) a.id = s.id;
    if (oldWeapon !== a.weapon) vmSetWeapon(a.weapon);
    if (wasAlive && !a.alive) {
      const killer = G.actors.find(x => x.netId === NET.lastKillerId);
      showDeadScreen(killer || null);
    } else if (!wasAlive && a.alive) {
      hideDeadScreen();
      SFX.spawn();
      setDamageDirsCleared();
      a.fireCd = 0; a.nadeCd = 0;
      a._ammoBy = {};
      a._ammoBy[a.weapon] = { ammo: a.ammo, reserve: a.reserve };
      a._ammoRegenT = {};
    }
    if (a.alive) netReconcileLocal(a, s);
  } else {
    a.slideT = s.slideT || 0;
    a.slideDirX = s.slideX || 0;
    a.slideDirZ = s.slideZ || 0;
    if (wasAlive && !a.alive) {
      a.deathT = 0; a.deathDir = rng() < 0.5 ? -1 : 1;
      if (a.plate) a.plate.sprite.visible = false;
    } else if (!wasAlive && a.alive) {
      a.deathT = 0; a.spawnT = 0.45;
      if (a.plate) a.plate.sprite.visible = true;
      if (a.char) { a.char.root.visible = true; a.char.root.scale.setScalar(0.001); }
    }
  }
  if (a.plate && (oldHp !== a.health || wasAlive !== a.alive))
    drawPlate(a.plate, a.name, a.health, a.maxHealth, a.colors.body);
}

function netApplySnapshot(msg) {
  if (!Number.isSafeInteger(msg.tick) || msg.tick < 0 || msg.tick <= NET.lastSnapshotTick ||
      !netFiniteIn(msg.time, 0, 100_000_000) || typeof msg.over !== 'boolean' ||
      !Array.isArray(msg.actors) || msg.actors.length < 1 || msg.actors.length > 16) return;

  const seen = new Set();
  for (const state of msg.actors) {
    if (!netValidActorState(state) || seen.has(state.netId)) return;
    seen.add(state.netId);
  }
  if (!seen.has(NET.id)) return;
  /* Actors can join mid-round, so the manifest grows with every snapshot;
     events may only reference actors already seen in one. */
  if (!NET.actorManifest) NET.actorManifest = new Set();
  for (const id of seen) NET.actorManifest.add(id);
  if (msg.over &&
      (typeof msg.winner !== 'string' || !NET.actorManifest.has(msg.winner))) return;

  NET.lastSnapshotTick = msg.tick;

  /* Map the host clock onto our monotonic clock so remotes are rendered on a
     steady timeline instead of jumping with each packet's arrival. A clearly
     earlier sample (route or host clock improved) resyncs at once; ordinary
     arrival jitter is eased, and a host clock that falls behind is followed
     faster so the render clock never runs far past the newest snapshot. */
  const localNow = performance.now() / 1000;
  const sampleOffset = msg.time - localNow;
  if (NET.interpOffset === null) NET.interpOffset = sampleOffset;
  else {
    const drift = sampleOffset - NET.interpOffset;
    if (drift > 0.04) NET.interpOffset = sampleOffset;
    else NET.interpOffset += drift * (drift < -0.08 ? 0.15 : 0.02);
  }
  const byId = Object.create(null);
  for (const s of msg.actors) byId[s.netId] = s;
  const snaps = NET.snaps;
  snaps.push({ tick: msg.tick, time: msg.time, byId: byId });
  if (snaps.length > 48) snaps.splice(0, snaps.length - 48);
  const keepFrom = msg.time - 1.5;
  while (snaps.length > 2 && snaps[0].time < keepFrom) snaps.shift();
  G.time = lerp(G.time, msg.time, 0.16);

  for (const s of msg.actors) {
    let a;
    if (s.netId === NET.id) {
      a = G.player;
      a.netId = NET.id;
    } else {
      a = G.actors.find(x => x.netId === s.netId);
      if (!a) a = netCreateReplica(s);
    }
    netApplyActorState(a, s, a === G.player);
  }
  for (const a of G.actors.slice()) {
    if (!a.isPlayer && !seen.has(a.netId)) detachActor(a);
  }

  const sig = G.actors.map(a => a.netId + ':' + a.kills + ':' + a.deaths + ':' + a.bestStreak).join('|');
  if (sig !== NET.scoreSignature) {
    NET.scoreSignature = sig;
    refreshBoard();
  }
  if (msg.over) netShowRemoteMatchOver(msg.winner);
}

function netSetReplicaState(a, from, to, k, extrapolate) {
  let px = from.pos[0] + (to.pos[0] - from.pos[0]) * k;
  let py = from.pos[1] + (to.pos[1] - from.pos[1]) * k;
  let pz = from.pos[2] + (to.pos[2] - from.pos[2]) * k;
  const vx = from.vel[0] + (to.vel[0] - from.vel[0]) * k;
  const vy = from.vel[1] + (to.vel[1] - from.vel[1]) * k;
  const vz = from.vel[2] + (to.vel[2] - from.vel[2]) * k;
  if (extrapolate > 0) { px += vx * extrapolate; py += vy * extrapolate; pz += vz * extrapolate; }
  a.pos.x = px; a.pos.y = py; a.pos.z = pz;
  a.vel.x = vx; a.vel.y = vy; a.vel.z = vz;
  a.yaw = NETP.lerpAngle(from.yaw, to.yaw, k);
  a.pitch = from.pitch + (to.pitch - from.pitch) * k;
  a.aimYaw = NETP.lerpAngle(from.aimYaw, to.aimYaw, k);
  a.aimPitch = from.aimPitch + (to.aimPitch - from.aimPitch) * k;
  a.bodyYaw = NETP.lerpAngle(from.bodyYaw, to.bodyYaw, k);
  a.crouch = (from.crouch || 0) + ((to.crouch || 0) - (from.crouch || 0)) * k;
  a.crouched = a.crouch > 0.5;
}

/* Remote actors render INTERP_DELAY behind the newest snapshot so arrivals
   can be interpolated between two samples on a continuous timeline. */
function netStepReplica(a) {
  const snaps = NET.snaps;
  if (!snaps.length || !a.netId) return;
  const localNow = performance.now() / 1000;
  const renderTime = localNow + (NET.interpOffset || 0) - NET_INTERP_DELAY;
  let before = null, after = null;
  for (let i = 0; i < snaps.length; i++) {
    const st = snaps[i].byId[a.netId];
    if (!st) continue;
    if (snaps[i].time <= renderTime) before = { time: snaps[i].time, st: st };
    else if (!after) after = { time: snaps[i].time, st: st };
  }
  if (!before && !after) return;
  if (!before) { netSetReplicaState(a, after.st, after.st, 0); return; }
  if (!after) {
    /* Packet late: coast on the newest velocity for a short grace window. */
    const over = Math.max(0, Math.min(renderTime - before.time, 0.15));
    netSetReplicaState(a, before.st, before.st, 0, over);
    return;
  }
  const span = after.time - before.time;
  const k = span > 1e-6 ? clamp((renderTime - before.time) / span, 0, 1) : 1;
  netSetReplicaState(a, before.st, after.st, k);
}

/* Runs once per rendered frame (from animateAll) so remote motion advances
   at display refresh rate instead of stepping on the 60 Hz fixed tick. */
function netUpdateReplicas() {
  if (!netIsGuest() || NET.phase !== 'playing') return;
  for (const a of G.actors) {
    if (a.isPlayer) continue;
    netStepReplica(a);
  }
}

/* Rollback for the guest's own player: reset to the host's authoritative state
   and replay every input the host has not acknowledged yet, each with its own
   recorded yaw and weapon, using the same movement code the host runs. */
function netReconcileLocal(a, s) {
  const ack = Number.isSafeInteger(s.ackSeq) ? s.ackSeq : 0;
  const pending = NET.pending;
  while (pending.length && pending[0].seq <= ack) pending.shift();
  const prevX = a.pos.x, prevY = a.pos.y, prevZ = a.pos.z;
  a.pos.x = s.pos[0]; a.pos.y = s.pos[1]; a.pos.z = s.pos[2];
  a.vel.x = s.vel[0]; a.vel.y = s.vel[1]; a.vel.z = s.vel[2];
  a.onGround = !!s.onGround;
  a.crouched = (s.crouch || 0) > 0.5;
  a.crouch = clamp(s.crouch || 0, 0, 1);
  a.slideT = s.slideT || 0;
  a.slideDirX = s.slideX || 0;
  a.slideDirZ = s.slideZ || 0;
  if (G.paused || !a.alive) return;
  const dt = typeof FIXED === 'number' ? FIXED : 1 / 60;
  const curYaw = a.yaw, curWeapon = a.weapon, curReloadT = a.reloadT;
  a.weapon = WBY[s.weapon] ? s.weapon : a.weapon;
  a.reloadT = Math.max(0, s.reloadT || 0);
  for (let i = 0; i < pending.length; i++) {
    const rec = pending[i];
    a.yaw = Number.isFinite(rec.yaw) ? rec.yaw : curYaw;
    if (WBY[rec.weapon] && rec.weapon !== a.weapon) {
      a.weapon = rec.weapon;
      a.reloadT = 0;
    }
    applyMovement(a, {
      fwd: rec.fwd, strafe: rec.strafe, jump: rec.jump, sprint: rec.sprint,
      crouch: rec.crouch, fire: rec.fire, aim: rec.aim, slide: rec.slide
    }, dt, { kind: 'replay' });
    if (a.reloadT > 0) a.reloadT = Math.max(0, a.reloadT - dt);
  }
  a.yaw = curYaw; a.weapon = curWeapon; a.reloadT = curReloadT;
  /* Ease small prediction errors in over the next snapshots instead of
     snapping the camera each packet; a big jump (respawn, teleport) keeps
     the authoritative position at once. */
  const ex = a.pos.x - prevX, ey = a.pos.y - prevY, ez = a.pos.z - prevZ;
  const err = Math.hypot(ex, ey, ez);
  if (err > 1e-5 && err <= 2.5) {
    const step = Math.min(err, Math.max(0.012, err * 0.35), 0.12);
    const keep = 1 - step / err;
    a.pos.x -= ex * keep; a.pos.y -= ey * keep; a.pos.z -= ez * keep;
  }
}

function netSendEvent(kind, data) {
  if (!netIsHost() || NET.phase !== 'playing') return;
  if (NET.eventQueue.length >= 128) {
    const expendable = NET.eventQueue.findIndex(event =>
      event.kind === 'shot' || event.kind === 'shield');
    NET.eventQueue.splice(expendable >= 0 ? expendable : 0, 1);
  }
  NET.eventQueue.push(Object.assign({ id: ++NET.eventSeq, kind: kind }, data || {}));
}

function netOnAuthoritativeShot(a, w, lines) {
  netSendEvent('shot', { from: netActorId(a), weapon: w.id, lines: lines });
}
function netOnAuthoritativeShieldHit(target, from, x, y, z) {
  netSendEvent('shield', {
    target: netActorId(target), from: from ? netActorId(from) : null,
    at: [x, y, z]
  });
}
function netOnAuthoritativeDamage(target, from, damage, head, x, y, z) {
  netSendEvent('damage', {
    target: netActorId(target), from: from ? netActorId(from) : null,
    damage: netRound(damage), head: !!head, at: [x, y, z]
  });
}
function netOnAuthoritativeKill(target, from) {
  netSendEvent('kill', {
    target: netActorId(target), from: from ? netActorId(from) : null,
    streak: from ? from.streak : 0
  });
}
function netOnAuthoritativeRespawn(a) {
  netSendEvent('respawn', {
    actor: netActorId(a), at: [a.pos.x, a.pos.y, a.pos.z],
    color: a.colors.body
  });
}
function netOnAuthoritativeNadeThrow(n) {
  netSendEvent('nade', {
    from: netActorId(n.owner), nid: n.nid,
    at: [netRound(n.pos.x), netRound(n.pos.y), netRound(n.pos.z)],
    vel: [netRound(n.vel.x), netRound(n.vel.y), netRound(n.vel.z)]
  });
}
function netOnAuthoritativeNadeBoom(n) {
  netSendEvent('boom', {
    nid: n.nid,
    at: [netRound(n.pos.x), netRound(n.pos.y), netRound(n.pos.z)]
  });
}
function netOnAuthoritativeRocket(r) {
  netSendEvent('rocket', {
    from: netActorId(r.owner), rid: r.rid,
    at: [netRound(r.pos.x), netRound(r.pos.y), netRound(r.pos.z)],
    vel: [netRound(r.vel.x), netRound(r.vel.y), netRound(r.vel.z)]
  });
}
function netOnAuthoritativeRocketBoom(r, x, y, z) {
  netSendEvent('rocket-boom', {
    rid: r.rid,
    at: [netRound(x), netRound(y), netRound(z)]
  });
}
function netOnAuthoritativeMatchOver(winner) {
  if (!netIsHost() || NET.phase !== 'playing') return;
  netSendEvent('match-over', { winner: netActorId(winner), reason: G.endReason || 'kills' });
  /* The winning simulation tick may be the last tick of the round. Send its
     state and queued events immediately, before telling the relay the room is
     back between rounds. WebSocket ordering makes this terminal update exact. */
  netAfterSimulation(0, true);
  const returned = netSend({
    t: 'lobby',
    v: NETP.VERSION,
    round: NET.round,
    winner: netActorId(winner)
  });
  if (returned) {
    NET.phase = 'lobby';
    netRenderRoomConfig();
  }
}

function netKnownActor(value) {
  return typeof value === 'string' && NET.actorManifest && NET.actorManifest.has(value);
}

function netEventPoint(value) {
  return Array.isArray(value) && value.length === 3 &&
    value.every(component => netFiniteIn(component, -200, 200));
}

function netValidEvent(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e) ||
      !Number.isSafeInteger(e.id) || e.id < 1 ||
      typeof e.kind !== 'string') return false;
  if (e.kind === 'shot') {
    return netKnownActor(e.from) && !!WBY[e.weapon] &&
      Array.isArray(e.lines) && e.lines.length <= 16 &&
      e.lines.every(line => Array.isArray(line) && line.length === 6 &&
        line.every(component => netFiniteIn(component, -200, 200)));
  }
  if (e.kind === 'shield') {
    return netKnownActor(e.target) &&
      (e.from === null || netKnownActor(e.from)) && netEventPoint(e.at);
  }
  if (e.kind === 'damage') {
    return netKnownActor(e.target) &&
      (e.from === null || netKnownActor(e.from)) &&
      netFiniteIn(e.damage, 0, 500) && typeof e.head === 'boolean' &&
      netEventPoint(e.at);
  }
  if (e.kind === 'kill') {
    return netKnownActor(e.target) &&
      (e.from === null || netKnownActor(e.from)) && netSafeCount(e.streak);
  }
  if (e.kind === 'respawn') {
    return netKnownActor(e.actor) && netEventPoint(e.at) &&
      Number.isSafeInteger(e.color) && e.color >= 0 && e.color <= 0xffffff;
  }
  if (e.kind === 'nade') {
    return netKnownActor(e.from) && Number.isSafeInteger(e.nid) &&
      e.nid >= 1 && e.nid <= 1000000000 && netEventPoint(e.at) &&
      Array.isArray(e.vel) && e.vel.length === 3 &&
      e.vel.every(component => netFiniteIn(component, -80, 80));
  }
  if (e.kind === 'boom') {
    return Number.isSafeInteger(e.nid) && e.nid >= 1 && e.nid <= 1000000000 &&
      netEventPoint(e.at);
  }
  if (e.kind === 'rocket') {
    return netKnownActor(e.from) && Number.isSafeInteger(e.rid) &&
      e.rid >= 1 && e.rid <= 1000000000 && netEventPoint(e.at) &&
      Array.isArray(e.vel) && e.vel.length === 3 &&
      e.vel.every(component => netFiniteIn(component, -80, 80));
  }
  if (e.kind === 'rocket-boom') {
    return Number.isSafeInteger(e.rid) && e.rid >= 1 && e.rid <= 1000000000 &&
      netEventPoint(e.at);
  }
  return e.kind === 'match-over' && netKnownActor(e.winner) &&
    (e.reason === undefined || e.reason === null ||
      e.reason === 'kills' || e.reason === 'time');
}

function netShowRemoteMatchOver(winnerId, reason) {
  if (!G.started) return;
  const winner = G.actors.find(actor => actor.netId === winnerId);
  if (!winner) return;
  const first = !G.over;
  G.over = true;
  G.winner = winner;
  G.endReason = reason || G.endReason || 'kills';
  if (G.endReason === 'time') G.time = Math.max(G.time, CFG.matchTime);
  G.paused = false;
  document.getElementById('title').classList.add('off');
  const dead = document.getElementById('dead');
  dead.classList.add('off');
  delete dead.dataset.wasUp;
  showOverScreen(winner);
  if (first && winner === G.player) SFX.win();
  exitPointerLock();
}

function netApplyEvent(e) {
  if (!netValidEvent(e) || e.id <= NET.lastEventSeq) return;
  NET.lastEventSeq = e.id;
  const from = e.from ? G.actors.find(a => a.netId === e.from) : null;
  const target = e.target ? G.actors.find(a => a.netId === e.target) : null;

  if (e.kind === 'shot') {
    if (e.from === NET.id) return;
    if (from) { from.recoil = 1; from.aiming = true; }
    const w = WBY[e.weapon] || WBY.smg;
    if (Array.isArray(e.lines)) {
      for (let i = 0; i < e.lines.length; i++) {
        const l = e.lines[i];
        if (!Array.isArray(l) || l.length !== 6 || !l.every(Number.isFinite)) continue;
        if (i === 0 || e.lines.length <= 3 || i % 3 === 0)
          fxTracer(l[0], l[1], l[2], l[3], l[4], l[5], C(from ? from.colors.trim : w.tracer));
      }
    }
    if (from) SFX.shoot(w.id, from.pos.x, from.pos.y + 1.3, from.pos.z);
  } else if (e.kind === 'shield') {
    if (target && Array.isArray(e.at)) fxShieldHit(target, e.at[0], e.at[1], e.at[2]);
  } else if (e.kind === 'damage') {
    if (e.from === NET.id && e.target !== NET.id && Array.isArray(e.at)) {
      SFX.hit(!!e.head);
      showHitmarker(!!e.head);
      addFloater(e.head ? Math.round(e.damage) + '!' : String(Math.round(e.damage)),
        e.at[0], e.at[1], e.at[2], e.head ? '#fff0a8' : '#ffffff', !!e.head);
    }
    if (e.target === NET.id) {
      SFX.hurt(); flashDamage(); fxShake(0.18);
      if (from && e.from !== NET.id) addDamageDir(from);
    }
  } else if (e.kind === 'kill') {
    if (target) addKillFeed(from, target);
    if (e.from === NET.id && e.target !== NET.id && target) {
      SFX.kill();
      addFloater('+1', target.pos.x, target.pos.y + 1.6, target.pos.z, '#b8f2d8', true);
      if (e.streak >= 3) showHint('¡Racha de ' + e.streak + ' bajas!');
      /* Guests predict their own reserve; the host's kill reward is mirrored
         when the confirmed kill arrives so the two stays in sync. */
      if (typeof awardKillAmmo === 'function') awardKillAmmo(G.player);
    }
    if (e.target === NET.id) NET.lastKillerId = e.from;
  } else if (e.kind === 'respawn') {
    if (e.actor === NET.id) return;
    fxSpawnPuff(e.at[0], e.at[1], e.at[2], C(e.color));
  } else if (e.kind === 'nade') {
    spawnGhostGrenade(e.nid, e.at, e.vel);
    if (e.from === NET.id) { VM.throwT = VM.throwDur; SFX.nadeThrow(); }
    else SFX.nadeThrow(e.at[0], e.at[1], e.at[2]);
  } else if (e.kind === 'boom') {
    detonateGhostGrenade(e.nid, e.at);
  } else if (e.kind === 'rocket') {
    spawnGhostRocket(e.rid, e.at, e.vel);
  } else if (e.kind === 'rocket-boom') {
    detonateGhostRocket(e.rid, e.at);
  } else if (e.kind === 'match-over') {
    netShowRemoteMatchOver(e.winner, e.reason || null);
  }
}

/* Testing tools: shown only while the player name is "usertesting"
   (case-insensitive). The bot settings apply to solo matches on any map;
   the selected map itself is chosen from the normal map list. */
function initTestTools() {
  const name = document.getElementById('playerName');
  const tools = document.getElementById('testTools');
  if (!name || !tools) return;
  const staticBox = document.getElementById('testStaticBots');
  const countSel = document.getElementById('testCount');
  const createBots = document.getElementById('createBotCount');
  const play = document.getElementById('play');
  const mapSelect = document.getElementById('mapSelect');
  const testMapOption = mapSelect ? mapSelect.querySelector('option[value="test"]') : null;
  if (staticBox) staticBox.checked = TEST_CFG.staticBots;
  if (countSel) countSel.value = String(TEST_CFG.botCount);

  const saveName = () => {
    try { localStorage.setItem('pastel-ito-name', name.value); } catch (e) {}
  };
  const saveParams = () => {
    try {
      const url = new URL(location.href);
      url.searchParams.set('testBots', TEST_CFG.staticBots ? 'static' : 'active');
      url.searchParams.set('testCount', String(TEST_CFG.botCount));
      history.replaceState(null, '', url.toString());
    } catch (e) {}
  };
  const sync = () => {
    const active = isTestUserName(name.value);
    TEST_USER = active;
    tools.hidden = !active;
    if (testMapOption) {
      testMapOption.hidden = !active;
      testMapOption.disabled = !active;
    }
    if (play) play.classList.toggle('bot-match-locked', !active);
    if (createBots) {
      const field = createBots.closest('.room-field');
      if (field) field.hidden = !active;
      if (!active) createBots.value = '0';
    }
    if (netIsMultiplayer()) netRenderRoomConfig();
    if (TEST_MODE) {
      const note = document.getElementById('menuNote');
      if (note) note.textContent = active
        ? 'Mapa de pruebas: bots configurables desde el modo pruebas.'
        : 'El mapa de pruebas es solo para partidas locales de usertesting.';
    }
  };
  name.addEventListener('input', () => { sync(); saveName(); });
  name.addEventListener('change', () => { sync(); saveName(); });
  sync();

  if (staticBox) staticBox.addEventListener('change', () => {
    TEST_CFG.staticBots = !!staticBox.checked;
    saveParams();
  });
  if (countSel) countSel.addEventListener('change', () => {
    TEST_CFG.botCount = parseTestBotCount(countSel.value);
    countSel.value = String(TEST_CFG.botCount);
    saveParams();
  });
}

function initNetworkUI() {
  const name = document.getElementById('playerName');
  if (name) {
    let saved = '';
    try { saved = localStorage.getItem('pastel-ito-name') || ''; } catch (e) {}
    name.value = NETP.cleanPlayerName(saved || ('Jugador' + randi(10, 99)));
    name.addEventListener('change', () => { name.value = NETP.cleanPlayerName(name.value); });
  }
  const mapSelect = document.getElementById('mapSelect');
  if (mapSelect) {
    mapSelect.value = MAP.id;
    mapSelect.addEventListener('change', () => {
      const value = mapSelect.value;
      if (value !== 'test') {
        const selected = NETP.sanitizeMapId(value);
        if (!selected.ok) return;
      }
      const url = new URL(location.href);
      url.searchParams.delete('room');
      url.searchParams.delete('autostart');
      if (!TEST_USER) {
        url.searchParams.delete('testBots');
        url.searchParams.delete('testCount');
      }
      if (value === 'classic') url.searchParams.delete('map');
      else url.searchParams.set('map', value);
      location.href = url.toString();
    });
  }
  if (TEST_MODE) {
    const menu = document.getElementById('menu');
    if (menu) menu.classList.add('local-only-map');
  }
  const createRoomMap = document.getElementById('createRoomMap');
  if (createRoomMap) createRoomMap.textContent = MAP.name || netMapLabel(MAP.id);
  initTestTools();
  let redirectedRoom = '';
  try {
    const raw = sessionStorage.getItem(NET_MAP_REDIRECT_KEY);
    sessionStorage.removeItem(NET_MAP_REDIRECT_KEY);
    if (raw) {
      const pending = JSON.parse(raw);
      if (pending && typeof pending.room === 'string') {
        const room = NETP.normalizeRoomCode(pending.room);
        if (room.length === NETP.ROOM_CODE_LENGTH) redirectedRoom = room;
      }
    }
  } catch (e) {
    try { sessionStorage.removeItem(NET_MAP_REDIRECT_KEY); } catch (ignored) {}
  }
  const roomInput = document.getElementById('roomCode');
  const invited = NETP.normalizeRoomCode(QS.get('room') || '');
  const initialRoom = redirectedRoom || invited;
  if (roomInput && initialRoom) roomInput.value = initialRoom;
  const note = document.getElementById('menuNote');
  if (redirectedRoom) {
    netOpenJoinPanel(redirectedRoom);
    if (note) note.textContent = 'Esta sala usa otro mapa; ya cargamos el mapa correcto. Escribe tu nombre y únete de nuevo.';
  } else if (note && invited) {
    note.textContent = 'Enlace de invitación detectado. Escribe tu nombre para unirte a la sala ' + invited + '.';
  }

  const createPanel = document.getElementById('createRoomPanel');
  const createConfirm = document.getElementById('createRoomConfirm');
  const createCancel = document.getElementById('createRoomCancel');
  document.getElementById('hostGame').addEventListener('click', () => {
    const settings = document.getElementById('settingsPanel');
    if (settings) settings.hidden = true;
    const menu = document.getElementById('menu');
    if (menu) menu.hidden = true;
    createPanel.hidden = false;
    const roomName = document.getElementById('createRoomName');
    if (roomName) { roomName.focus(); roomName.select(); }
  });
  createCancel.addEventListener('click', () => {
    createPanel.hidden = true;
    const menu = document.getElementById('menu');
    if (menu) menu.hidden = false;
    document.getElementById('createRoomPassword').value = '';
    netStatus('');
    netRefreshRooms(true);
  });
  createConfirm.addEventListener('click', () => netConnect('create'));
  const joinPanel = document.getElementById('joinRoomPanel');
  const joinConfirm = document.getElementById('joinRoomConfirm');
  const joinCancel = document.getElementById('joinRoomCancel');
  document.getElementById('joinGame').addEventListener('click', () => netOpenJoinPanel(roomInput.value));
  joinCancel.addEventListener('click', () => {
    joinPanel.hidden = true;
    const menu = document.getElementById('menu');
    if (menu) menu.hidden = false;
    document.getElementById('joinPassword').value = '';
    netStatus('');
    netRefreshRooms(true);
  });
  joinConfirm.addEventListener('click', () => netConnect('join', roomInput.value));

  const refresh = document.getElementById('refreshRooms');
  if (refresh) refresh.addEventListener('click', () => netRefreshRooms(true));
  netRefreshRooms(true);
  /* Poll only while the setup menu is actually on screen — netRefreshRooms
     bails out on its own once the match starts or the pause card is up. */
  NET.roomsTimer = setInterval(() => netRefreshRooms(false), 5000);

  roomInput.addEventListener('input', () => {
    roomInput.value = NETP.normalizeRoomCode(roomInput.value);
  });
  roomInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') joinConfirm.click();
  });
  const joinPassword = document.getElementById('joinPassword');
  if (joinPassword) joinPassword.addEventListener('keydown', e => {
    if (e.key === 'Enter') joinConfirm.click();
  });
  for (const id of ['createRoomName', 'createRoomPassword', 'createBotCount']) {
    const control = document.getElementById(id);
    if (control) control.addEventListener('keydown', e => {
      if (e.key === 'Enter') createConfirm.click();
    });
  }
  document.getElementById('netStart').addEventListener('click', netHostStart);
  document.getElementById('netLeave').addEventListener('click', netLeaveLobby);
  const botSelect = document.getElementById('lobbyBotCount');
  if (botSelect) botSelect.addEventListener('change', () => {
    const bots = Number(botSelect.value);
    const maxBots = NET.config.max - NET.members.length;
    if (!netIsHost() || NET.phase !== 'lobby' || !Number.isSafeInteger(bots) ||
        bots < 0 || bots > maxBots) {
      botSelect.value = String(NET.config.bots);
      return;
    }
    botSelect.disabled = true;
    if (!netSend({ t: 'configure', v: NETP.VERSION, bots })) {
      botSelect.disabled = false;
      botSelect.value = String(NET.config.bots);
      netStatus('No se pudo enviar la configuración de bots. Inténtalo de nuevo.', 'error');
    }
  });
  document.getElementById('copyRoom').addEventListener('click', async () => {
    const u = new URL(location.href);
    u.searchParams.set('room', NET.room);
    if (NET.config.map && NET.config.map !== 'classic') u.searchParams.set('map', NET.config.map);
    else u.searchParams.delete('map');
    u.searchParams.delete('autostart');
    try {
      await navigator.clipboard.writeText(u.toString());
      netStatus('¡Enlace de invitación copiado!');
    } catch (e) {
      netStatus('Código de sala: ' + NET.room);
    }
  });
}
