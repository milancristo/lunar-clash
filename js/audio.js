/* ============================================================================
   audio.js — lightweight synthesized sci-fi SFX using the Web Audio API.
   No audio files. Also listens to `sfx` bus events so logic modules can
   request sounds without importing this module.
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
      if (slide) o.frequency.exponentialRampToValueAtTime(slide, t0 + dur);
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(t0); o.stop(t0 + dur);
    } catch (e) { /* audio is best-effort */ }
  },

  /** Filtered white-noise burst (explosions, impacts, welding hiss). */
  noise(dur, vol = 0.1, freq = 800, delay = 0) {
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
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t0);
      f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.1), t0 + dur);
      const g = this.ctx.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(this.ctx.destination);
      src.start(t0); src.stop(t0 + dur);
    } catch (e) { /* best-effort */ }
  },

  // --- UI & city ---
  click()   { this.tone(520, 'sine', 0.05, 0.04, 680); },
  coin()    { this.tone(720, 'sine', 0.1, 0.07, 1180); this.tone(1180, 'sine', 0.12, 0.04, 1500, 0.07); },
  build()   { this.tone(260, 'square', 0.09, 0.05, 440); this.noise(0.12, 0.04, 2400); },
  weld()    { this.noise(0.08, 0.025, 5000); },
  error()   { this.tone(160, 'square', 0.14, 0.05, 110); },
  blip()    { this.tone(900 + Math.random() * 300, 'square', 0.03, 0.018); },       // dialogue typewriter
  hail()    { this.tone(660, 'sine', 0.12, 0.05); this.tone(880, 'sine', 0.16, 0.05, null, 0.12); }, // ARIA comm ping
  relic()   { this.tone(300, 'sine', 0.5, 0.06, 900); this.tone(450, 'triangle', 0.6, 0.04, 1350, 0.1); },
  // --- combat ---
  laser()   { this.tone(920, 'sawtooth', 0.08, 0.04, 240); },
  mortar()  { this.tone(180, 'triangle', 0.2, 0.08, 60); },
  boom()    { this.tone(100, 'sawtooth', 0.24, 0.09, 28); this.noise(0.3, 0.08, 1200); },
  // --- story ---
  emp()     { this.tone(1400, 'sawtooth', 1.4, 0.07, 60); this.noise(1.2, 0.05, 6000); },
  alarm()   { for (let i = 0; i < 4; i++) this.tone(780, 'square', 0.18, 0.035, 520, i * 0.3); },
  crash()   { this.noise(1.6, 0.22, 900); this.tone(70, 'sawtooth', 1.4, 0.14, 22); },
  fanfare() {
    this.tone(523, 'triangle', 0.14, 0.08);
    this.tone(659, 'triangle', 0.14, 0.08, null, 0.12);
    this.tone(784, 'triangle', 0.24, 0.09, null, 0.24);
  }
};

// Any module can request a sound through the bus: emit('sfx', 'coin')
on('sfx', name => { if (typeof SFX[name] === 'function') SFX[name](); });
