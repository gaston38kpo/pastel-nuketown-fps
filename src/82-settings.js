/* =====================================================================
   SETTINGS + SELF-CONTAINED BACKGROUND MUSIC
   ===================================================================== */
const GAME_SETTINGS_KEY = 'pastel-nuketown-settings-v1';
const GAME_SETTINGS = {
  sensitivity: 40,
  musicEnabled: true,
  musicVolume: 28
};

function settingsClamp(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, min, max) : fallback;
}

function loadGameSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(GAME_SETTINGS_KEY) || '{}');
    GAME_SETTINGS.sensitivity = settingsClamp(saved.sensitivity, 10, 100, 40);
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

function initSettings() {
  loadGameSettings();
  applyMouseSensitivity();

  const panel = document.getElementById('settingsPanel');
  const open = document.getElementById('settingsOpen');
  const close = document.getElementById('settingsClose');
  const sensitivity = document.getElementById('settingSensitivity');
  const sensitivityValue = document.getElementById('settingSensitivityValue');
  const musicEnabled = document.getElementById('settingMusicEnabled');
  const musicVolume = document.getElementById('settingMusicVolume');
  const musicVolumeValue = document.getElementById('settingMusicVolumeValue');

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
