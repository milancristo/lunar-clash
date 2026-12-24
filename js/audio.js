/* ============================================================================
   audio.js — lightweight synthesized sci-fi SFX using the Web Audio API.
   No audio files. Listens to `sfx` bus events so logic modules can trigger
   sounds without importing this module directly.
   ============================================================================ */
import { on } from './state.js';

export const SFX = {
  ctx: null,
  muted: false,
  noiseBuf: null,

  /** Must be called from a user gesture at least once (browser autoplay policy). */
  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  },
  setMuted(m) { this.muted = !!m; },

  /** Oscillator blip with optional exponential pitch slide. */
  tone(freq, type, dur, vol = 0.07, slide = null, delay = 0) {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + delay;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t0);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.012, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(t0); o.stop(t0 + dur + 0.01);
    } catch (e) { /* audio is best-effort */ }
  },

  /** Filtered white-noise burst (explosions, impacts, welding hiss, railgun crack). */
  noise(dur, vol = 0.1, freq = 800, delay = 0, filterType = 'lowpass') {
    if (this.muted) return;
    this.init();
    if (!this.ctx) return;
    try {
      if (!this.noiseBuf) {
        const len = this.ctx.sampleRate;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      const t0 = this.ctx.currentTime + delay;
      const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter(); f.type = filterType; f.frequency.setValueAtTime(freq, t0);
      f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.12), t0 + dur);
      const g = this.ctx.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(this.ctx.destination);
      src.start(t0); src.stop(t0 + dur + 0.01);
    } catch (e) { /* best-effort */ }
  },

  // --- UI & city ---
  click()   { this.tone(540, 'sine', 0.045, 0.045, 760); },
  uiOpen()  { this.tone(420, 'triangle', 0.06, 0.04, 680); this.tone(680, 'sine', 0.07, 0.03, 940, 0.04); },
  coin()    { this.tone(760, 'sine', 0.09, 0.07, 1220); this.tone(1220, 'triangle', 0.13, 0.05, 1620, 0.06); },
  build()   { this.tone(240, 'square', 0.08, 0.045, 420); this.tone(480, 'triangle', 0.09, 0.04, 620, 0.05); this.noise(0.11, 0.04, 2400); },
  weld()    { this.noise(0.07, 0.024, 5200, 0, 'bandpass'); },
  error()   { this.tone(190, 'sawtooth', 0.12, 0.045, 115); this.tone(140, 'square', 0.12, 0.035, 95, 0.07); },
  blip()    { this.tone(900 + Math.random() * 280, 'square', 0.028, 0.016); },
  hail()    { this.tone(660, 'sine', 0.1, 0.05); this.tone(990, 'sine', 0.15, 0.045, null, 0.1); },
  eclipse() { this.tone(320, 'sine', 0.28, 0.055, 220); this.tone(480, 'triangle', 0.32, 0.04, 640, 0.06); },

  // --- Relic excavation crystalline chime ---
  relic() {
    this.tone(440, 'sine', 0.35, 0.06, 880);
    this.tone(659, 'triangle', 0.4, 0.05, 1318, 0.08);
    this.tone(988, 'sine', 0.45, 0.05, 1480, 0.16);
    this.tone(1318, 'sine', 0.5, 0.04, 1760, 0.24);
  },

  // --- Combat weapons & hero ability ---
  laser()   { this.tone(1040, 'sawtooth', 0.075, 0.04, 260); this.tone(520, 'triangle', 0.05, 0.025, 180); },
  mortar()  { this.tone(210, 'triangle', 0.22, 0.085, 58); this.noise(0.16, 0.055, 520); },
  railgun() { this.noise(0.12, 0.085, 3800, 0, 'bandpass'); this.tone(1650, 'sawtooth', 0.16, 0.06, 180); this.tone(110, 'sine', 0.18, 0.07, 42); },
  boom()    { this.tone(105, 'sawtooth', 0.25, 0.095, 26); this.noise(0.32, 0.09, 1100); },
  overdrive() {
    // Dramatic Orbital Overdrive activation: sub-bass thump + rising harmonic lock
    this.tone(130, 'sawtooth', 0.45, 0.09, 55);
    this.tone(330, 'triangle', 0.35, 0.07, 660, 0.04);
    this.tone(523, 'sine', 0.38, 0.065, 1046, 0.12);
    this.tone(784, 'triangle', 0.48, 0.065, 1568, 0.22);
    this.noise(0.35, 0.06, 2600, 0.05, 'bandpass');
  },
  warp() {
    this.tone(180, 'sine', 0.22, 0.055, 620);
    this.tone(420, 'triangle', 0.18, 0.04, 190, 0.07);
  },

  // --- Upgrade & victory fanfares ---
  upgrade() {
    this.tone(440, 'triangle', 0.12, 0.07);
    this.tone(554, 'triangle', 0.12, 0.07, null, 0.09);
    this.tone(659, 'triangle', 0.14, 0.075, null, 0.18);
    this.tone(880, 'sine', 0.3, 0.085, null, 0.27);
  },
  fanfare() {
    this.tone(523, 'triangle', 0.14, 0.08);
    this.tone(659, 'triangle', 0.14, 0.08, null, 0.11);
    this.tone(784, 'triangle', 0.18, 0.085, null, 0.22);
    this.tone(1046, 'sine', 0.32, 0.08, null, 0.34);
  },
  starSlam(idx = 0) {
    const base = [523, 659, 880][Math.min(2, Math.max(0, idx))];
    this.tone(110, 'sine', 0.14, 0.08, 45);
    this.tone(base, 'triangle', 0.22, 0.085, base * 1.25);
    this.tone(base * 2, 'sine', 0.28, 0.055, null, 0.05);
  },

  // --- Story cutscene ---
  emp()   { this.tone(1400, 'sawtooth', 1.4, 0.07, 60); this.noise(1.2, 0.05, 6000); },
  alarm() { for (let i = 0; i < 4; i++) this.tone(780, 'square', 0.18, 0.035, 520, i * 0.3); },
  crash() { this.noise(1.6, 0.22, 900); this.tone(70, 'sawtooth', 1.4, 0.14, 22); }
};

// Any module can request a sound through the bus: emit('sfx', 'coin')
on('sfx', name => { if (typeof SFX[name] === 'function') SFX[name](); });
