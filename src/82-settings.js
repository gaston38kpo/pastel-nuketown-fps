/* =====================================================================
   SETTINGS + SELF-CONTAINED BACKGROUND MUSIC
   ===================================================================== */
const GAME_SETTINGS_KEY = 'pastel-nuketown-settings-v1';
const GAME_SETTINGS = {
  sensitivity: 40,
  graphicsQuality: 'auto',
  musicEnabled: true,
  musicVolume: 28
};

const GRAPHICS_PROFILES = {
  high: {
    label: 'Alta', shadows: true, shadowMapSize: 2048,
    resMax: 1.75, resDprCap: true, resMin: 0.6, resStart: null,
    confetti: 900, spark: 520, emit: 1, motes: 360,
    magic: { firefly: 22, puff: 16, bubble: 14, petal: 18 }, clouds: 16
  },
  medium: {
    label: 'Media', shadows: true, shadowMapSize: 1024,
    resMax: 1.0, resDprCap: true, resMin: 0.5, resStart: null,
    confetti: 560, spark: 320, emit: 0.75, motes: 180,
    magic: { firefly: 14, puff: 10, bubble: 9, petal: 11 }, clouds: 11
  },
  low: {
    label: 'Baja', shadows: false, shadowMapSize: 1024,
    resMax: 0.65, resDprCap: false, resMin: 0.35, resStart: 0.5,
    confetti: 340, spark: 200, emit: 0.5, motes: 80,
    magic: { firefly: 10, puff: 8, bubble: 7, petal: 8 }, clouds: 8
  }
};
const GRAPHICS = { choice: 'auto', active: 'high', profile: null };

function settingsClamp(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, min, max) : fallback;
}

function settingsGraphicsQuality(value) {
  return value === 'high' || value === 'medium' || value === 'low' ? value : 'auto';
}

function resolveGraphicsProfile(choice, software) {
  const clean = settingsGraphicsQuality(choice);
  const active = clean === 'auto' ? (software ? 'low' : 'high') : clean;
  return Object.assign({ choice: clean, active: active }, GRAPHICS_PROFILES[active]);
}

function graphicsResolution(profile) {
  const dpr = devicePixelRatio || 1;
  let max = profile.resDprCap ? Math.min(dpr, profile.resMax) : profile.resMax;
  if (SOFTWARE_GPU) max = Math.min(max, 0.72);
  const min = Math.min(profile.resMin, max);
  const start = clamp(profile.resStart === null ? max : profile.resStart, min, max);
  return { max: max, min: min, start: start };
}

function loadGameSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(GAME_SETTINGS_KEY) || '{}');
    GAME_SETTINGS.sensitivity = settingsClamp(saved.sensitivity, 10, 100, 40);
    GAME_SETTINGS.graphicsQuality = settingsGraphicsQuality(saved.graphicsQuality);
    GAME_SETTINGS.musicEnabled = saved.musicEnabled !== false;
    GAME_SETTINGS.musicVolume = settingsClamp(saved.musicVolume, 0, 100, 28);
  } catch (e) {}
}

function saveGameSettings() {
  try { localStorage.setItem(GAME_SETTINGS_KEY, JSON.stringify(GAME_SETTINGS)); }
  catch (e) {}
}

function applyMouseSensitivity() {
  mouseSens = 0.0007 + GAME_SETTINGS.sensitivity * 0.000035;
}

const MUSIC = {
  gain: null,
  timer: 0,
  step: 0,
  melody: [261.63, 329.63, 392.00, 523.25, 392.00, 329.63, 293.66, 349.23,
           440.00, 523.25, 440.00, 349.23, 293.66, 329.63, 392.00, 329.63],
  ensure() {
    SFX.init();
    if (!SFX.ok || !SFX.ctx) return false;
    if (!this.gain) {
      this.gain = SFX.ctx.createGain();
      this.gain.gain.value = 0;
      this.gain.connect(SFX.ctx.destination);
    }
    return true;
  },
  setLevel(smooth) {
    if (!this.gain || !SFX.ctx) return;
    const level = GAME_SETTINGS.musicEnabled ? GAME_SETTINGS.musicVolume / 100 * 0.12 : 0;
    if (smooth) this.gain.gain.setTargetAtTime(level, SFX.ctx.currentTime, 0.08);
    else this.gain.gain.value = level;
  },
  note(freq, at, duration, volume, type) {
    const c = SFX.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type || 'triangle';
    o.frequency.setValueAtTime(freq, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(volume, at + 0.035);
    g.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    o.connect(g); g.connect(this.gain);
    o.start(at); o.stop(at + duration + 0.03);
  },
  tick() {
    if (!GAME_SETTINGS.musicEnabled || !SFX.ctx || SFX.ctx.state !== 'running') return;
    const at = SFX.ctx.currentTime + 0.02;
    const freq = this.melody[this.step % this.melody.length];
    this.note(freq, at, 0.42, 0.12, 'triangle');
    this.note(freq * 2, at, 0.25, 0.025, 'sine');
    if (this.step % 4 === 0) this.note(freq / 2, at, 1.15, 0.075, 'sine');
    this.step++;
  },
  start() {
    if (!GAME_SETTINGS.musicEnabled || !this.ensure()) return;
    SFX.resume();
    this.setLevel(true);
    if (this.timer) return;
    this.tick();
    this.timer = setInterval(() => this.tick(), 360);
  },
  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = 0;
    this.setLevel(true);
  },
  refresh() {
    if (GAME_SETTINGS.musicEnabled) this.start();
    else this.stop();
    this.setLevel(true);
  }
};

function graphicsQualityHint(choice) {
  if (choice === 'auto') return 'Se adapta a tu equipo: ahora usa ' + (SOFTWARE_GPU ? 'Baja' : 'Alta') + '.';
  if (choice === 'high') return 'Todas las partículas, sombras nítidas y máxima resolución.';
  if (choice === 'medium') return 'Menos partículas, sombras más ligeras y resolución limitada a 1×.';
  return 'Menos partículas, sin sombras dinámicas y resolución reducida.';
}

function refreshGraphicsSettingsUI() {
  const select = document.getElementById('settingGraphicsQuality');
  const hint = document.getElementById('settingGraphicsQualityHint');
  if (select) select.value = GAME_SETTINGS.graphicsQuality;
  if (hint) hint.textContent = graphicsQualityHint(GAME_SETTINGS.graphicsQuality);
}

function applyGraphicsQuality() {
  const profile = resolveGraphicsProfile(GAME_SETTINGS.graphicsQuality, SOFTWARE_GPU);
  GRAPHICS.choice = profile.choice;
  GRAPHICS.active = profile.active;
  GRAPHICS.profile = profile;
  applyGraphicsShadows(profile);
  applyAdaptiveResProfile(profile);
  applyCloudQuality(profile.clouds);
  rebuildFxParticles();
  buildDustMotes();
  buildMagic();
  refreshGraphicsSettingsUI();
}

function initSettings() {
  applyMouseSensitivity();

  const panel = document.getElementById('settingsPanel');
  const open = document.getElementById('settingsOpen');
  const close = document.getElementById('settingsClose');
  const graphicsQuality = document.getElementById('settingGraphicsQuality');
  const sensitivity = document.getElementById('settingSensitivity');
  const sensitivityValue = document.getElementById('settingSensitivityValue');
  const musicEnabled = document.getElementById('settingMusicEnabled');
  const musicVolume = document.getElementById('settingMusicVolume');
  const musicVolumeValue = document.getElementById('settingMusicVolumeValue');

  refreshGraphicsSettingsUI();
  sensitivity.value = String(GAME_SETTINGS.sensitivity);
  sensitivityValue.textContent = GAME_SETTINGS.sensitivity + '%';
  musicEnabled.checked = GAME_SETTINGS.musicEnabled;
  musicVolume.value = String(GAME_SETTINGS.musicVolume);
  musicVolumeValue.textContent = GAME_SETTINGS.musicVolume + '%';
  musicVolume.disabled = !GAME_SETTINGS.musicEnabled;

  open.addEventListener('click', () => {
    SFX.init(); SFX.resume(); SFX.ui();
    panel.hidden = false;
  });
  close.addEventListener('click', () => {
    SFX.ui();
    panel.hidden = true;
  });

  graphicsQuality.addEventListener('change', () => {
    GAME_SETTINGS.graphicsQuality = settingsGraphicsQuality(graphicsQuality.value);
    saveGameSettings();
    applyGraphicsQuality();
  });
  sensitivity.addEventListener('input', () => {
    GAME_SETTINGS.sensitivity = settingsClamp(sensitivity.value, 10, 100, 40);
    sensitivityValue.textContent = GAME_SETTINGS.sensitivity + '%';
    applyMouseSensitivity();
    saveGameSettings();
  });
  musicEnabled.addEventListener('change', () => {
    GAME_SETTINGS.musicEnabled = musicEnabled.checked;
    musicVolume.disabled = !GAME_SETTINGS.musicEnabled;
    saveGameSettings();
    MUSIC.refresh();
  });
  musicVolume.addEventListener('input', () => {
    GAME_SETTINGS.musicVolume = settingsClamp(musicVolume.value, 0, 100, 28);
    musicVolumeValue.textContent = GAME_SETTINGS.musicVolume + '%';
    saveGameSettings();
    MUSIC.refresh();
  });

  const beginMusic = () => MUSIC.start();
  document.addEventListener('pointerdown', beginMusic, { once: true });
  document.addEventListener('keydown', beginMusic, { once: true });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && GAME_SETTINGS.musicEnabled) MUSIC.start();
  });
}
