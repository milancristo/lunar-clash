/* ============================================================================
   renderer.js — layered 2.5D isometric Canvas renderer.
   Layers (back to front):
     0. Parallax starfield + nebula / eclipsed crescent Earth
     1. Terrain (Lunar Day vs Earthshine Eclipse) + decals + range rings
     2. Depth-sorted world (Lv 1-5 evolving buildings, Hero Pad, obstacles,
        citizens, engineers, troops, Exo-Suit Commander Vance & ARIA-7)
     3. Expanding VFX rings (Orbital Overdrive shockwaves) + projectiles
     4. Smoke + sparks/particles
     5. Floating text + screen-space drifting lunar dust motes
   ============================================================================ */
import { GRID, TILE_W, TILE_H, BDEF, HERO_SUIT, tierForLevel } from './config.js';
import { state, session, hasHeroPad } from './state.js';
import { cam, view, gridToIso } from './isoMath.js';
import { getBuildingSprite, getTerrainSprite, getUnitSprite } from './assets.js';

let canvas, ctx, dpr = 1;

// ---------------------------------------------------------------------------
// Setup & deterministic ambient seeding
// ---------------------------------------------------------------------------
export function initRenderer(c) {
  canvas = c; ctx = c.getContext('2d');
  resize();
  window.addEventListener('resize', resize);
  seedAmbient();
}
export function resize() {
  dpr = window.devicePixelRatio || 1;
  view.w = window.innerWidth; view.h = window.innerHeight;
  canvas.width = Math.floor(view.w * dpr); canvas.height = Math.floor(view.h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function rng(seed) { // mulberry32 — deterministic terrain decals & parallax stars
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const stars = [], dust = [], decals = [];
function seedAmbient() {
  const r = rng(1234);
  for (let i = 0; i < 165; i++) {
    stars.push({
      x: r(), y: r(),
      r: 0.45 + r() * 1.65,
      tw: r() * 6.28,
      depth: 0.18 + r() * 0.85,
      tint: r() < 0.16 ? '#bae6fd' : r() < 0.28 ? '#ddd6fe' : '#e2e8f0'
    });
  }
  for (let i = 0; i < 55; i++) dust.push({ x: r(), y: r(), s: 0.25 + r() * 0.85, r: 0.6 + r() * 1.5, ph: r() * 6.28 });
  for (let i = 0; i < 70; i++) decals.push({ gx: r() * GRID, gy: r() * GRID, r: 0.25 + r() * 0.7, kind: r() < 0.35 ? 'crater' : 'rock' });
}

// ---------------------------------------------------------------------------
// FX: particles, smoke, pooled floating numbers, projectiles, rings, shake, bounce
// ---------------------------------------------------------------------------
const MAX_PARTICLES = 700;
const MAX_FLOATERS = 80;
const floaterPool = Array.from({ length: MAX_FLOATERS }, () => ({
  active: false, x: 0, y: 0, vx: 0, vy: 0, text: '', col: '#fff', life: 0, max: 1, crit: false
}));
let floaterCursor = 0;

export const shake = { intensity: 0, ox: 0, oy: 0 };
const bounces = new Map(); // buildingId -> { t, dur, amp }

export const fx = { particles: [], smoke: [], floaters: floaterPool, projectiles: [], rings: [], shake, bounces };

function reducedMotion() { return !!(state.settings && state.settings.reducedMotion); }

/** Add subtle damped camera shake (respects Reduced Motion setting). */
export function addShake(amount = 3.5) {
  if (reducedMotion()) return;
  shake.intensity = Math.min(12, Math.max(shake.intensity, amount) + amount * 0.25);
}

/** Trigger an elastic squash-and-stretch bounce on a building (placement, collect, upgrade). */
export function popBuilding(id, amp = 1.0) {
  if (reducedMotion() || id == null) return;
  bounces.set(id, { t: 0, dur: 0.42, amp });
}

export function burst(gx, gy, col = '#fbbf24', n = 14) {
  const p = gridToIso(gx, gy);
  for (let i = 0; i < n && fx.particles.length < MAX_PARTICLES; i++) {
    const a = Math.random() * Math.PI * 2, sp = 25 + Math.random() * 75;
    fx.particles.push({ x: p.x, y: p.y - 10, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 20, r: 2 + Math.random() * 3.5, col, life: 0.4 + Math.random() * 0.4, max: 0.8, g: 90 });
  }
}
/** Welding / electrical sparks that fall with gravity. */
export function sparks(gx, gy, z = 14, n = 4, col = '#fde68a') {
  const p = gridToIso(gx, gy);
  for (let i = 0; i < n && fx.particles.length < MAX_PARTICLES; i++) {
    const a = -Math.PI * (0.15 + Math.random() * 0.7), sp = 40 + Math.random() * 70;
    fx.particles.push({ x: p.x, y: p.y - z, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: 1 + Math.random() * 1.4, col, life: 0.3 + Math.random() * 0.3, max: 0.6, g: 260 });
  }
}
export function smokePuff(gx, gy, z = 20, scale = 1, col = '90,98,110') {
  const p = gridToIso(gx, gy);
  if (fx.smoke.length > 260) return;
  fx.smoke.push({ x: p.x + (Math.random() - 0.5) * 8, y: p.y - z, vx: (Math.random() - 0.3) * 8, vy: -14 - Math.random() * 12, r: (4 + Math.random() * 4) * scale, life: 2.2 + Math.random() * 1.2, max: 3.2, col });
}
/** Spawn a pooled floating damage or loot number (zero per-hit GC). */
export function floater(gx, gy, text, col = '#fff', opts = null) {
  const p = gridToIso(gx, gy);
  const slot = floaterPool[floaterCursor];
  floaterCursor = (floaterCursor + 1) % MAX_FLOATERS;
  const crit = !!(opts && opts.crit);
  const dur = (opts && opts.dur) || (crit ? 1.35 : 1.15);
  slot.active = true;
  slot.x = p.x + (Math.random() - 0.5) * 14;
  slot.y = p.y - (opts && opts.z ? opts.z : 26);
  slot.vx = (Math.random() - 0.5) * 14;
  slot.vy = crit ? -42 : -30;
  slot.text = text;
  slot.col = col;
  slot.life = dur;
  slot.max = dur;
  slot.crit = crit;
}
export function addProjectile(pr) { fx.projectiles.push(pr); }
/** Isometric radial shockwave ring (used for Orbital Overdrive & major upgrades). */
export function addRing(gx, gy, maxRadiusTiles = 5.5, col = '#2dd4bf', dur = 0.85) {
  fx.rings.push({ gx, gy, r: 0.3, maxR: maxRadiusTiles, col, life: dur, max: dur });
}

let wreckT = 0, dmgT = 0;
export function updateFx(dt) {
  // Damped micro screen shake
  if (shake.intensity > 0.05 && !reducedMotion()) {
    shake.intensity *= Math.exp(-14 * dt);
    const a = Math.random() * Math.PI * 2;
    shake.ox = Math.cos(a) * shake.intensity;
    shake.oy = Math.sin(a) * shake.intensity;
  } else {
    shake.intensity = 0; shake.ox = 0; shake.oy = 0;
  }

  // Advance elastic building bounce timers
  if (bounces.size > 0) {
    bounces.forEach((b, id) => {
      b.t += dt;
      if (b.t >= b.dur) bounces.delete(id);
    });
  }

  for (let i = fx.projectiles.length - 1; i >= 0; i--) {
    const p = fx.projectiles[i]; p.t += dt / p.dur;
    if (p.t >= 1) { if (p.onHit) p.onHit(); fx.projectiles.splice(i, 1); }
  }
  for (let i = fx.rings.length - 1; i >= 0; i--) {
    const r = fx.rings[i]; r.life -= dt;
    const prog = 1 - Math.max(0, r.life / r.max);
    r.r = 0.4 + (r.maxR - 0.4) * (1 - Math.pow(1 - prog, 2));
    if (r.life <= 0) fx.rings.splice(i, 1);
  }
  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const p = fx.particles[i]; p.vy += (p.g || 0) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.life <= 0) fx.particles.splice(i, 1);
  }
  for (let i = fx.smoke.length - 1; i >= 0; i--) {
    const p = fx.smoke[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.r += dt * 4.2; p.life -= dt;
    if (p.life <= 0) fx.smoke.splice(i, 1);
  }
  for (let i = 0; i < MAX_FLOATERS; i++) {
    const f = floaterPool[i];
    if (!f.active) continue;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    f.vy *= Math.exp(-1.8 * dt);
    f.life -= dt;
    if (f.life <= 0) f.active = false;
  }

  // Emitters: the smoking Lv.1 crashed ship and badly damaged buildings.
  if (session.mode === 'city' || session.mode === 'defense') {
    const hq = state.buildings.find(b => b.type === 'hq');
    wreckT -= dt;
    if (hq && hq.level === 1 && wreckT <= 0) {
      wreckT = 0.08;
      smokePuff(hq.gx + 1.2, hq.gy + 1.4, 30, 1.3);
      if (Math.random() < 0.5) smokePuff(hq.gx + 2.3, hq.gy + 1.1, 18, 1.0, '60,60,66');
      if (Math.random() < 0.18) sparks(hq.gx + 1.8, hq.gy + 1.6, 24, 3, '#fdba74');
    }
  }
  dmgT -= dt;
  if (dmgT <= 0) {
    dmgT = 0.18;
    const list = session.raid ? session.raid.buildings : (session.defense ? session.defense.buildings : []);
    list.forEach(b => {
      if (b.maxHp && b.hp > 0 && b.hp / b.maxHp < 0.5 && Math.random() < 0.5) {
        const s = BDEF[b.type].size / 2; smokePuff(b.gx + s, b.gy + s, 22, 0.8, '50,50,56');
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Palettes by visual tier & orbital lighting mode
// ---------------------------------------------------------------------------
const PAL_DAY = {
  1: { top: '#9e8d7a', left: '#6d6052', right: '#4c4137', dark: '#2b241f', accent: '#f59e0b', glow: '#fb923c', trim: '#b45309', xeno: '#2dd4bf' },
  2: { top: '#f8fafc', left: '#cbd5e1', right: '#94a3b8', dark: '#475569', accent: '#38bdf8', glow: '#7dd3fc', trim: '#e2e8f0', xeno: '#2dd4bf' },
  3: { top: '#2b3952', left: '#162036', right: '#0b1020', dark: '#05070f', accent: '#2dd4bf', glow: '#5eead4', trim: '#818cf8', xeno: '#2dd4bf' }
};
const PAL_ECLIPSE = {
  1: { top: '#6d635c', left: '#47403c', right: '#2d2827', dark: '#181518', accent: '#fb923c', glow: '#fdba74', trim: '#92400e', xeno: '#2dd4bf' },
  2: { top: '#b8c7dc', left: '#7d92b0', right: '#516480', dark: '#243146', accent: '#38bdf8', glow: '#bae6fd', trim: '#93c5fd', xeno: '#2dd4bf' },
  3: { top: '#1c2840', left: '#0f172b', right: '#070b18', dark: '#03050c', accent: '#2dd4bf', glow: '#99f6e4', trim: '#a78bfa', xeno: '#5eead4' }
};

function isEclipseMode() { return state.settings && state.settings.lighting === 'eclipse'; }

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------
function isoPoly(gx, gy, sx, sy, fill, stroke = null, lw = 1) {
  const p1 = gridToIso(gx, gy), p2 = gridToIso(gx + sx, gy), p3 = gridToIso(gx + sx, gy + sy), p4 = gridToIso(gx, gy + sy);
  ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

/** Cast isometric drop shadow (deepens & lengthens during Earthshine Eclipse). */
function drawIsoShadow(gx, gy, s, eclipse) {
  const shiftX = eclipse ? 0.42 : 0.2;
  const shiftY = eclipse ? 0.34 : 0.16;
  isoPoly(gx + shiftX, gy + shiftY, s * 0.96, s * 0.96, eclipse ? 'rgba(2,4,12,0.62)' : 'rgba(0,0,0,0.28)');
}

/** Iso box. (gx,gy) = back corner, sx/sy = footprint, h = height px, z = elevation px. */
function box(gx, gy, sx, sy, h, top, left, right, z = 0) {
  const p1 = gridToIso(gx, gy), p2 = gridToIso(gx + sx, gy), p3 = gridToIso(gx + sx, gy + sy), p4 = gridToIso(gx, gy + sy);
  const y0 = -z, y1 = -z - h;
  ctx.fillStyle = left; ctx.beginPath();
  ctx.moveTo(p4.x, p4.y + y0); ctx.lineTo(p3.x, p3.y + y0); ctx.lineTo(p3.x, p3.y + y1); ctx.lineTo(p4.x, p4.y + y1); ctx.closePath(); ctx.fill();
  ctx.fillStyle = right; ctx.beginPath();
  ctx.moveTo(p3.x, p3.y + y0); ctx.lineTo(p2.x, p2.y + y0); ctx.lineTo(p2.x, p2.y + y1); ctx.lineTo(p3.x, p3.y + y1); ctx.closePath(); ctx.fill();
  ctx.fillStyle = top; ctx.beginPath();
  ctx.moveTo(p1.x, p1.y + y1); ctx.lineTo(p2.x, p2.y + y1); ctx.lineTo(p3.x, p3.y + y1); ctx.lineTo(p4.x, p4.y + y1); ctx.closePath(); ctx.fill();
}
const boxP = (gx, gy, sx, sy, h, pal, z = 0) => box(gx, gy, sx, sy, h, pal.top, pal.left, pal.right, z);

/** Glowing window grid painted on both visible faces of a box (brighter in Eclipse). */
function windows(gx, gy, sx, sy, h, z, rows, cols, col, t, flicker = 0, eclipse = false) {
  const p2 = gridToIso(gx + sx, gy), p3 = gridToIso(gx + sx, gy + sy), p4 = gridToIso(gx, gy + sy);
  const faces = [[p4, p3], [p3, p2]];
  ctx.save();
  if (eclipse) { ctx.shadowColor = col; ctx.shadowBlur = 8; }
  faces.forEach(([a, b], fi) => {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const u0 = (c + 0.24) / cols, u1 = (c + 0.76) / cols, v0 = (r + 0.28) / rows, v1 = (r + 0.72) / rows;
      const on = flicker ? (Math.sin(t * 1.3 + r * 3.1 + c * 1.7 + fi * 2) > -flicker) : true;
      if (!on) continue;
      const P = (u, v) => [a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u - z - h * v];
      const q = [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]);
      q.slice(1).forEach(pt => ctx.lineTo(pt[0], pt[1])); ctx.closePath(); ctx.fill();
    }
  });
  ctx.restore();
}

/** Teal Xeno-Core vertical conduits along visible box corners (Lv 4-5 Alien-Hybrid signature). */
function xenoConduits(gx, gy, sx, sy, h, z, t, eclipse) {
  const p2 = gridToIso(gx + sx, gy), p3 = gridToIso(gx + sx, gy + sy), p4 = gridToIso(gx, gy + sy);
  const pulse = 0.65 + 0.35 * Math.sin(t * 3.2);
  const col = `rgba(45,212,191,${Math.min(1, pulse * (eclipse ? 1.2 : 0.9))})`;
  [p4, p3, p2].forEach(p => {
    line(p.x, p.y - z, p.x, p.y - z - h, col, eclipse ? 2.4 : 1.8);
    glowDot(p.x, p.y - z - h, eclipse ? 7 : 4.5, 'rgba(45,212,191,0.85)', pulse);
  });
}

/** Floating alien-hybrid energy ring hovering around a building. */
function energyRing(cx, cy, rx, ry, t, col = 'rgba(45,212,191,0.8)', eclipse = false) {
  const bob = Math.sin(t * 2.5) * 2.5;
  ctx.save();
  ctx.strokeStyle = col;
  ctx.lineWidth = eclipse ? 2.6 : 1.9;
  if (eclipse) { ctx.shadowColor = '#2dd4bf'; ctx.shadowBlur = 10; }
  ctx.beginPath(); ctx.ellipse(cx, cy + bob, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

/** Solar fin pair attached to Lv 2-3 pressurized lunar modules. */
function solarFins(cx, cy, span, eclipse) {
  const fill = eclipse ? '#0c4a6e' : '#0284c7';
  const stroke = eclipse ? '#7dd3fc' : '#bae6fd';
  [-1, 1].forEach(dir => {
    ctx.fillStyle = fill; ctx.strokeStyle = stroke; ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + dir * 12, cy);
    ctx.lineTo(cx + dir * (12 + span), cy - 5);
    ctx.lineTo(cx + dir * (12 + span), cy + 4);
    ctx.lineTo(cx + dir * 12, cy + 7);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  });
}

function cyl(cx, cy, rx, ry, h, body, topCol) {
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI); ctx.lineTo(cx - rx, cy - h); ctx.ellipse(cx, cy - h, rx, ry, 0, Math.PI, 0, true); ctx.closePath(); ctx.fill();
  ctx.fillStyle = topCol; ctx.beginPath(); ctx.ellipse(cx, cy - h, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
}
function glowDot(x, y, r, col, a = 1) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = Math.min(1, a); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
}
function line(x1, y1, x2, y2, col, w = 1) { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

// ---------------------------------------------------------------------------
// Building art (Lv 1-5 visual evolution per building type)
// c = { b, pal, tier, lvl, t, cx, cy, s, eclipse, glowBoost }
// ---------------------------------------------------------------------------
const ART = {};

// --- Command HQ (Lv 1 crashed hull -> Lv 2-3 pressurized citadel -> Lv 4-5 alien-hybrid spire) ---
ART.hq = c => {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  if (b.level === 1) { drawCrashedShip(c); return; }
  if (tier === 2) {
    boxP(gx + 0.1, gy + 0.1, 2.8, 2.8, 15, pal);
    if (b.level >= 3) {
      // Lv 3 pressurized side command wings + solar fins
      boxP(gx + 0.05, gy + 0.85, 0.55, 1.3, 24, pal, 12);
      boxP(gx + 2.4, gy + 0.85, 0.55, 1.3, 24, pal, 12);
      solarFins(cx, cy - 30, 18, eclipse);
    } else {
      solarFins(cx, cy - 26, 13, eclipse);
    }
    boxP(gx + 0.5, gy + 0.5, 2.0, 2.0, 25, pal, 15);
    boxP(gx + 0.92, gy + 0.92, 1.16, 1.16, 18 + (b.level - 2) * 8, pal, 40);
    windows(gx + 0.5, gy + 0.5, 2.0, 2.0, 25, 15, 2, 4, 'rgba(125,211,252,0.95)', t, 0.6, eclipse);
    windows(gx + 0.92, gy + 0.92, 1.16, 1.16, 18 + (b.level - 2) * 8, 40, 1, 3, 'rgba(253,224,71,0.9)', t, 0, eclipse);
    const top = 58 + (b.level - 2) * 8, a = t * 2;
    line(cx, cy - top, cx, cy - top - 12, '#94a3b8', 2.2);
    line(cx - Math.cos(a) * 15, cy - top - 12 - Math.sin(a) * 5, cx + Math.cos(a) * 15, cy - top - 12 + Math.sin(a) * 5, '#38bdf8', 3);
    glowDot(cx, cy - top - 12, 8 * glowBoost, 'rgba(56,189,248,0.85)');
  } else {
    // Lv 4-5 Alien-Hybrid Megastructure Spire
    boxP(gx + 0.05, gy + 0.05, 2.9, 2.9, 13, pal);
    boxP(gx + 0.4, gy + 0.4, 2.2, 2.2, 20, pal, 13);
    boxP(gx + 0.8, gy + 0.8, 1.4, 1.4, 28, pal, 33);
    boxP(gx + 1.18, gy + 1.18, 0.64, 0.64, 32 + (b.level - 4) * 15, pal, 61);
    xenoConduits(gx + 0.4, gy + 0.4, 2.2, 2.2, 20, 13, t, eclipse);
    xenoConduits(gx + 0.8, gy + 0.8, 1.4, 1.4, 28, 33, t, eclipse);
    windows(gx + 0.8, gy + 0.8, 1.4, 1.4, 28, 33, 2, 3, `rgba(94,234,212,${0.75 + 0.25 * Math.sin(t * 3)})`, t, 0, eclipse);
    const top = 93 + (b.level - 4) * 15;
    const pul = 0.5 + 0.5 * Math.sin(t * 2.4);
    energyRing(cx, cy - 46, 40 + pul * 3, 18 + pul, t, 'rgba(45,212,191,0.85)', eclipse);
    energyRing(cx, cy - top + 10, 17, 7, -t * 1.4, 'rgba(167,139,250,0.85)', eclipse);
    glowDot(cx, cy - top, (15 + pul * 4) * glowBoost, 'rgba(45,212,191,0.95)');
    if (b.level >= 5) {
      energyRing(cx, cy - 68, 28, 12, t * 1.6, 'rgba(167,139,250,0.9)', eclipse);
      for (let i = 0; i < 3; i++) {
        const a = t * 1.5 + i * 2.094;
        glowDot(cx + Math.cos(a) * 34, cy - top + 20 + Math.sin(a) * 13, 6.5 * glowBoost, 'rgba(45,212,191,0.95)');
      }
      line(cx, cy - top, cx, cy - top - 64, `rgba(94,234,212,${0.45 + 0.4 * pul})`, 3.5);
    }
  }
};

/** The Aegis-9 wreck: tilted, scorched hull with exposed trusses & flickering beacon. */
function drawCrashedShip(c) {
  const { b, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  const hull = eclipse ? { top: '#78746d', left: '#524e49', right: '#373431' } : { top: '#b8b2a6', left: '#7c766b', right: '#57524a' };
  const burnt = { top: '#4a413a', left: '#2f2924', right: '#1f1b18' };
  box(gx + 0.0, gy + 0.7, 0.5, 0.45, 18, '#2b2b2b', '#1a1a1a', '#101010');
  box(gx + 0.0, gy + 1.9, 0.5, 0.45, 18, '#2b2b2b', '#1a1a1a', '#101010');
  box(gx + 0.4, gy + 0.5, 1.1, 2.0, 34, hull.top, hull.left, hull.right);
  box(gx + 1.5, gy + 0.6, 1.0, 1.8, 26, hull.top, hull.left, hull.right);
  box(gx + 2.5, gy + 0.85, 0.55, 1.3, 13, burnt.top, burnt.left, burnt.right);
  windows(gx + 0.4, gy + 0.5, 1.1, 2.0, 34, 0, 3, 3, 'rgba(250,204,21,0.75)', t, 0.2, eclipse);
  const gp = gridToIso(gx + 2.5, gy + 0.6);
  ctx.fillStyle = '#120d0a'; ctx.beginPath();
  ctx.moveTo(gp.x - 26, gp.y - 8); ctx.lineTo(gp.x - 10, gp.y - 30); ctx.lineTo(gp.x - 2, gp.y - 14); ctx.lineTo(gp.x + 8, gp.y - 22); ctx.lineTo(gp.x + 2, gp.y + 2); ctx.closePath(); ctx.fill();
  glowDot(gp.x - 10, gp.y - 12, (10 + 2 * Math.sin(t * 9)) * glowBoost, 'rgba(251,146,60,0.95)');
  box(gx + 0.9, gy + 2.5, 1.5, 0.55, 5, hull.top, hull.left, hull.right, 6);
  line(cx - 30, cy - 40, cx - 44, cy - 62, '#6b665d', 2);
  line(cx - 44, cy - 62, cx - 36, cy - 70, '#6b665d', 2);
  const on = Math.sin(t * 5) > 0.2;
  glowDot(cx - 20, cy - 52, (on ? 11 : 4) * glowBoost, on ? 'rgba(239,68,68,0.95)' : 'rgba(127,29,29,0.5)');
  const f = 6 + Math.sin(t * 17) * 2.5;
  glowDot(cx - 34, cy - 36, (12 + f) * glowBoost, 'rgba(249,115,22,0.85)');
}

// --- Bio-Dome Housing (Lv 1 scrap -> Lv 2-3 pressurized glass + solar fins -> Lv 4-5 alien sanctuary) ---
ART.biodome = c => {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 8, pal);
  const R = 29 + (b.level - 1) * 1.8, H = 29 + (b.level - 1) * 1.4;
  if (tier === 2 && b.level >= 3) solarFins(cx, cy - 12, 12, eclipse);
  // interior foliage (glows warmly in eclipse)
  ctx.fillStyle = tier === 3 ? '#14b8a6' : '#10b981';
  ctx.beginPath(); ctx.arc(cx - 9, cy - 16, 8, 0, 7); ctx.arc(cx + 10, cy - 14, 7, 0, 7); ctx.arc(cx, cy - 23, 6.5, 0, 7); ctx.fill();
  if (eclipse) glowDot(cx, cy - 18, 22, tier === 3 ? 'rgba(45,212,191,0.5)' : 'rgba(250,240,180,0.35)');

  const g = ctx.createRadialGradient(cx - 8, cy - 32, 4, cx, cy - 12, R);
  if (tier === 1) { g.addColorStop(0, 'rgba(128,106,84,0.82)'); g.addColorStop(1, 'rgba(72,58,46,0.78)'); }
  else if (tier === 2) { g.addColorStop(0, 'rgba(224,242,254,0.78)'); g.addColorStop(1, 'rgba(56,189,248,0.32)'); }
  else { g.addColorStop(0, 'rgba(94,234,212,0.62)'); g.addColorStop(1, 'rgba(79,70,229,0.42)'); }
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, cy - 8, R, H, 0, Math.PI, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = tier === 1 ? '#a1887f' : tier === 2 ? '#f8fafc' : pal.accent;
  ctx.lineWidth = tier === 1 ? 2.2 : 1.5;
  ctx.beginPath(); ctx.ellipse(cx, cy - 8, R, H, 0, Math.PI, 0); ctx.stroke();
  for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.ellipse(cx, cy - 8, R * Math.abs(i) / 3 + 0.01, H, 0, Math.PI, 0); ctx.stroke(); }

  if (tier === 1) {
    // patched scrap panels + exposed truss strut
    ctx.fillStyle = '#8d6e63'; ctx.fillRect(cx + 6, cy - 30, 12, 9);
    ctx.fillStyle = '#6d4c41'; ctx.fillRect(cx - 18, cy - 22, 9, 7);
    line(cx - R, cy - 8, cx - R - 4, cy - 18, '#78716c', 2);
  }
  if (tier >= 2) windows(gx + 0.15, gy + 0.15, 1.7, 1.7, 8, 0, 1, 4, tier === 3 ? 'rgba(94,234,212,0.95)' : 'rgba(253,224,71,0.92)', t, 0.25, eclipse);
  if (tier === 3) {
    xenoConduits(gx + 0.15, gy + 0.15, 1.7, 1.7, 8, 0, t, eclipse);
    energyRing(cx, cy - H - 2, 16 + (b.level - 4) * 5, 6.5, t, 'rgba(45,212,191,0.9)', eclipse);
    glowDot(cx, cy - 22, 20 * glowBoost, 'rgba(45,212,191,0.45)');
  }
};

// --- Engineering Bay ---
ART.engbay = c => {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 16 + b.level, pal);
  boxP(gx + 0.3, gy + 0.3, 0.85, 0.85, 8, pal, 16 + b.level);
  const a = Math.sin(t * 1.5) * 0.6;
  line(cx + 4, cy - 28, cx + 4 + 22 * Math.cos(a), cy - 44 + 6 * Math.sin(a), tier === 1 ? '#d97706' : pal.accent, 3);
  glowDot(cx + 4 + 22 * Math.cos(a), cy - 44 + 6 * Math.sin(a), 6 * glowBoost, pal.glow, 0.9);
  windows(gx + 0.15, gy + 0.15, 1.7, 1.7, 16 + b.level, 0, 1, 3, tier === 3 ? 'rgba(45,212,191,0.95)' : 'rgba(253,224,71,0.9)', t, 0, eclipse);
  if (tier === 3) xenoConduits(gx + 0.15, gy + 0.15, 1.7, 1.7, 16 + b.level, 0, t, eclipse);
};

// --- Plaza ---
ART.plaza = c => {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.08, gy + 0.08, 1.84, 1.84, 5, pal);
  isoPoly(gx + 0.4, gy + 0.4, 1.2, 1.2, tier === 1 ? '#3b2f25' : 'rgba(14,116,144,0.52)', pal.accent, 1.4);
  const bob = Math.sin(t * 2.5) * 3;
  ctx.fillStyle = `rgba(${tier === 3 ? '45,212,191' : '56,189,248'},${0.65 + 0.25 * Math.sin(t * 3)})`;
  ctx.beginPath(); ctx.arc(cx, cy - 20 + bob, 8 + b.level, 0, 7); ctx.fill();
  glowDot(cx, cy - 20 + bob, 20 * glowBoost, tier === 3 ? 'rgba(45,212,191,0.65)' : 'rgba(56,189,248,0.5)');
  if (tier === 3) energyRing(cx, cy - 20 + bob, 16, 6, t * 1.4, 'rgba(167,139,250,0.85)', eclipse);
  if (tier === 1) { line(cx - 8, cy - 8, cx - 8, cy - 18, '#78716c', 2); line(cx + 8, cy - 8, cx + 8, cy - 18, '#78716c', 2); }
};

// --- Regolith Extractor (Lv 1 scrap derrick -> Lv 2-3 white drill + solar fins -> Lv 4-5 Xeno plasma drill) ---
ART.extractor = c => {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.2, gy + 0.2, 1.6, 1.6, 12, pal);
  const pump = Math.sin(t * 5) * 5;
  if (tier === 1) {
    // rusty scrap derrick + exposed cross-trusses
    line(cx - 15, cy - 8, cx, cy - 48, '#92400e', 3); line(cx + 15, cy - 8, cx, cy - 48, '#92400e', 3);
    line(cx - 10, cy - 24, cx + 10, cy - 24, '#78350f', 2);
    line(cx - 12, cy - 14, cx + 8, cy - 34, '#a16207', 1.4);
    box(gx + 0.75, gy + 0.75, 0.5, 0.5, 14 + pump, '#fbbf24', '#d97706', '#b45309', 12);
  } else if (tier === 2) {
    box(gx + 0.6, gy + 0.6, 0.8, 0.8, 28 + (b.level - 2) * 5, pal.top, pal.left, pal.right, 12);
    box(gx + 0.78, gy + 0.78, 0.44, 0.44, 12 + pump, '#fbbf24', '#d97706', '#b45309', 40 + (b.level - 2) * 5);
    windows(gx + 0.6, gy + 0.6, 0.8, 0.8, 28, 12, 2, 1, 'rgba(251,191,36,0.95)', t, 0, eclipse);
    if (b.level >= 3) solarFins(cx, cy - 34, 11, eclipse);
  } else {
    box(gx + 0.55, gy + 0.55, 0.9, 0.9, 36 + (b.level - 4) * 6, pal.top, pal.left, pal.right, 12);
    xenoConduits(gx + 0.55, gy + 0.55, 0.9, 0.9, 36 + (b.level - 4) * 6, 12, t, eclipse);
    box(gx + 0.8, gy + 0.8, 0.4, 0.4, 14 + pump, pal.accent, '#0d9488', '#115e59', 48 + (b.level - 4) * 6);
    energyRing(cx, cy - 42, 22, 9, t * 1.5, 'rgba(45,212,191,0.9)', eclipse);
    glowDot(cx, cy - 58 - pump, 13 * glowBoost, 'rgba(251,191,36,0.95)');
    // active downward plasma drill beam
    line(cx, cy - 2, cx, cy - 14, 'rgba(251,191,36,0.95)', 4);
    glowDot(cx, cy - 4, 10 * glowBoost, 'rgba(251,191,36,0.85)');
  }
  if (b.level >= 3) boxP(gx + 1.35, gy + 0.2, 0.36, 0.36, 8 + b.level * 2, pal, 12);
};

// --- Helium-3 Refinery (Lv 1 rusted barrels -> Lv 2-3 white pressurized spheres -> Lv 4-5 floating Xeno spire) ---
ART.refinery = c => {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 10, pal);
  const pulse = 0.72 + 0.25 * Math.sin(t * 4);
  if (tier === 1) {
    cyl(cx - 10, cy - 10, 9, 4.5, 22, '#7c2d12', '#9a3412');
    cyl(cx + 12, cy - 6, 8, 4, 18, '#78350f', '#92400e');
    line(cx - 2, cy - 20, cx + 6, cy - 16, '#a8a29e', 2.5);
    ctx.fillStyle = `rgba(192,132,252,${pulse * 0.75})`; ctx.beginPath(); ctx.ellipse(cx - 10, cy - 32, 6, 3, 0, 0, 7); ctx.fill();
  } else if (tier === 2) {
    if (b.level >= 3) solarFins(cx, cy - 22, 10, eclipse);
    ctx.fillStyle = pal.top; ctx.beginPath(); ctx.ellipse(cx - 8, cy - 24, 14, 16, 0, 0, 7); ctx.fill();
    ctx.fillStyle = `rgba(192,132,252,${pulse})`; ctx.beginPath(); ctx.ellipse(cx - 8, cy - 24, 10, 12, 0, 0, 7); ctx.fill();
    glowDot(cx - 8, cy - 24, 16 * glowBoost, 'rgba(192,132,252,0.55)');
    cyl(cx + 14, cy - 8, 7.5, 3.8, 20 + (b.level - 2) * 5, pal.left, pal.top);
    windows(gx + 0.15, gy + 0.15, 1.7, 1.7, 10, 0, 1, 3, 'rgba(192,132,252,0.9)', t, 0, eclipse);
  } else {
    xenoConduits(gx + 0.15, gy + 0.15, 1.7, 1.7, 10, 0, t, eclipse);
    const lev = Math.sin(t * 2.2) * 3.5;
    glowDot(cx, cy - 40 + lev, 28 * glowBoost, `rgba(192,132,252,${pulse})`);
    energyRing(cx, cy - 36, 20, 8.5, t * 1.4, 'rgba(45,212,191,0.9)', eclipse);
    ctx.fillStyle = '#ddd6fe'; ctx.beginPath();
    ctx.moveTo(cx, cy - 66 + lev); ctx.lineTo(cx + 12, cy - 40 + lev); ctx.lineTo(cx, cy - 18 + lev); ctx.lineTo(cx - 12, cy - 40 + lev);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.8; ctx.stroke();
    if (b.level >= 5) energyRing(cx, cy - 52 + lev, 12, 5, -t * 2, 'rgba(192,132,252,0.95)', eclipse);
  }
};

// --- Vault ---
ART.vault = c => {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 20 + b.level * 2, pal);
  const p3 = gridToIso(gx + 1.85, gy + 1.85), vx = p3.x - 22, vy = p3.y - 14 - b.level;
  ctx.strokeStyle = tier === 3 ? pal.accent : '#334155'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.ellipse(vx, vy, 9, 8, 0, 0, 7); ctx.stroke();
  line(vx - 8, vy, vx + 8, vy, ctx.strokeStyle, 2); line(vx, vy - 7, vx, vy + 7, ctx.strokeStyle, 2);
  if (tier === 1) { ctx.fillStyle = '#44403c'; ctx.fillRect(cx - 4, cy - 30, 14, 6); }
  if (tier === 3) { xenoConduits(gx + 0.15, gy + 0.15, 1.7, 1.7, 20 + b.level * 2, 0, t, eclipse); glowDot(vx, vy, 15 * glowBoost, 'rgba(45,212,191,0.65)'); }
};

// --- Solar Array ---
ART.solar = c => {
  const { b, pal, tier, t, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 6, pal);
  const panel = tier === 1 ? '#334155' : tier === 2 ? (eclipse ? '#075985' : '#0284c7') : '#1e1b4b';
  const edge = tier === 1 ? '#a8a29e' : tier === 2 ? '#e0f2fe' : pal.accent;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const px = gx + 0.25 + i * 0.75, py = gy + 0.25 + j * 0.75, z = 10 + (tier === 1 && (i + j) % 2 ? -3 : 0);
    const a = gridToIso(px, py), bq = gridToIso(px + 0.7, py), cc = gridToIso(px + 0.7, py + 0.7), d = gridToIso(px, py + 0.7);
    ctx.fillStyle = panel; ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(a.x, a.y - z - 6); ctx.lineTo(bq.x, bq.y - z); ctx.lineTo(cc.x, cc.y - z + 4); ctx.lineTo(d.x, d.y - z - 2); ctx.closePath(); ctx.fill(); ctx.stroke();
    if (tier === 3) glowDot((a.x + cc.x) / 2, (a.y + cc.y) / 2 - z, 9 * glowBoost, `rgba(45,212,191,${0.4 + 0.25 * Math.sin(t * 2 + i + j)})`);
  }
};

// --- Barracks ---
ART.barracks = c => {
  const { b, pal, tier, t, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 20, pal);
  boxP(gx + 0.15, gy + 0.15, 0.5, 1.7, 7, pal, 20);
  const p = gridToIso(gx + 1.0, gy + 1.9);
  ctx.fillStyle = pal.dark; ctx.beginPath(); ctx.moveTo(p.x - 12, p.y - 2); ctx.lineTo(p.x + 12, p.y - 12); ctx.lineTo(p.x + 12, p.y - 26); ctx.lineTo(p.x - 12, p.y - 16); ctx.closePath(); ctx.fill();
  ctx.fillStyle = pal.accent; ctx.fillRect(p.x - 12, p.y - 17, 24, 2.5);
  windows(gx + 0.15, gy + 0.15, 1.7, 1.7, 20, 0, 1, 2, tier === 3 ? 'rgba(45,212,191,0.9)' : 'rgba(125,211,252,0.85)', t, 0, eclipse);
  if (tier === 3) { xenoConduits(gx + 0.15, gy + 0.15, 1.7, 1.7, 20, 0, t, eclipse); glowDot(p.x, p.y - 14, 15 * glowBoost, 'rgba(45,212,191,0.55)'); }
};

// --- Army Camp ---
ART.camp = c => {
  const { b, pal, tier, t, cx, cy, eclipse } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.08, gy + 0.08, 1.84, 1.84, 4, pal);
  isoPoly(gx + 0.22, gy + 0.22, 1.56, 1.56, eclipse ? 'rgba(168,85,247,0.25)' : 'rgba(168,85,247,0.16)', pal.accent, 1.4);
  line(cx + 24, cy - 2, cx + 24, cy - 34 - b.level * 2, '#cbd5e1', 2);
  ctx.fillStyle = tier === 3 ? '#2dd4bf' : '#ef4444';
  const w = Math.sin(t * 4) * 2;
  ctx.beginPath(); ctx.moveTo(cx + 24, cy - 34 - b.level * 2); ctx.lineTo(cx + 38, cy - 30 + w - b.level * 2); ctx.lineTo(cx + 24, cy - 26 - b.level * 2); ctx.fill();
  if (tier === 1) { ctx.fillStyle = '#a16207'; ctx.beginPath(); ctx.moveTo(cx - 20, cy - 4); ctx.lineTo(cx - 6, cy - 24); ctx.lineTo(cx + 8, cy - 4); ctx.fill(); }
};

// --- Hero Pad (Commander Vance Exo-Suit Command Pad) ---
ART.heropad = c => {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  const suitLvl = (state.hero && state.hero.suitLvl) || 1;
  const suit = HERO_SUIT[suitLvl] || HERO_SUIT[1];
  boxP(gx + 0.08, gy + 0.08, 1.84, 1.84, 7, pal);
  isoPoly(gx + 0.25, gy + 0.25, 1.5, 1.5, eclipse ? 'rgba(14,116,144,0.34)' : 'rgba(14,116,144,0.22)', suit.color, 1.8);
  // 4 corner Exo-Suit gantry pylons
  const corners = [[0.2, 0.2], [1.8, 0.2], [1.8, 1.8], [0.2, 1.8]];
  corners.forEach(([ox, oy]) => {
    const p = gridToIso(gx + ox, gy + oy);
    line(p.x, p.y - 6, p.x, p.y - 24 - tier * 3, pal.left, 3);
    glowDot(p.x, p.y - 24 - tier * 3, 5.5 * glowBoost, suit.color, 0.9);
  });
  // holographic emblem ring hovering over pad
  energyRing(cx, cy - 20, 17, 7.5, t * 1.6, suit.color, eclipse);
  glowDot(cx, cy - 16, 18 * glowBoost, suit.aura, 0.75 + 0.2 * Math.sin(t * 3));
  if (tier === 3 || suitLvl >= 4) energyRing(cx, cy - 32, 11, 4.8, -t * 2.2, 'rgba(45,212,191,0.9)', eclipse);
};

// --- Turrets (Laser / Mortar / Railgun — clear Lv 1-5 visual evolution) ---
function turret(c, kind) {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  const col = kind === 'laser' ? '#f43f5e' : kind === 'mortar' ? '#fb923c' : '#38bdf8';
  boxP(gx + 0.2, gy + 0.2, 1.6, 1.6, 8 + (tier === 3 ? 2 : 0), pal);
  if (tier === 1) {
    // exposed scrap corner struts
    const p = gridToIso(gx + 0.2, gy + 1.8); line(p.x, p.y - 8, cx, cy - 20, '#78716c', 2);
  }
  boxP(gx + 0.55, gy + 0.55, 0.9, 0.9, 12 + b.level * 1.8, pal, 8 + (tier === 3 ? 2 : 0));
  if (tier === 3) {
    xenoConduits(gx + 0.55, gy + 0.55, 0.9, 0.9, 12 + b.level * 1.8, 10, t, eclipse);
    energyRing(cx, cy - 22 - b.level, 18, 7.5, t * 1.7, 'rgba(45,212,191,0.85)', eclipse);
  }
  const aim = b.aim !== undefined ? b.aim : Math.sin(t * 0.7 + b.id) * 1.2;
  const len = kind === 'railgun' ? 30 : kind === 'mortar' ? 15 : 21;
  const kick = (b.recoil || 0) * (kind === 'railgun' ? 8.5 : kind === 'mortar' ? 6.5 : 4.5);
  const bx = cx - Math.cos(aim) * kick;
  const hy = cy - 25 - b.level * 1.4 - Math.sin(aim) * kick * 0.5;
  const ex = bx + Math.cos(aim) * len, ey = hy + Math.sin(aim) * len * 0.5 - (kind === 'mortar' ? 10 : 0);
  ctx.lineCap = 'round';
  if (b.level >= 3 && kind === 'laser') {
    // Twin barrels at Lv 3+
    line(bx - 2.5, hy - 2, ex - 2.5, ey - 2, pal.dark, 4); line(bx + 2.5, hy + 2, ex + 2.5, ey + 2, pal.dark, 4);
    line(bx - 2.5, hy - 2, ex - 2.5, ey - 2, tier === 3 ? pal.accent : '#e2e8f0', 2);
    line(bx + 2.5, hy + 2, ex + 2.5, ey + 2, tier === 3 ? pal.accent : '#e2e8f0', 2);
  } else {
    line(bx, hy, ex, ey, pal.dark, kind === 'mortar' ? 9.5 : 5.5);
    line(bx, hy, ex, ey, tier === 1 ? '#78716c' : tier === 2 ? '#e2e8f0' : pal.accent, kind === 'mortar' ? 5.5 : 2.8);
    if (kind === 'railgun') line(bx, hy - 4, ex, ey - 4, col, 2.2);
  }
  ctx.lineCap = 'butt';
  glowDot(ex, ey, (5.5 + (b.flash > 0 ? 7 : 0)) * glowBoost, col, tier === 3 || eclipse ? 1 : 0.75);
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(bx, hy, 4.2, 0, 7); ctx.fill();
  if (b.level >= 5) glowDot(bx, hy, 11 * glowBoost, col, 0.55);
}
ART.laser = c => turret(c, 'laser');
ART.mortar = c => turret(c, 'mortar');
ART.railgun = c => turret(c, 'railgun');

// --- Wall (auto-connecting across Lv 1-5) ---
ART.wall = (c, all) => {
  const { b, pal, tier, t, eclipse, glowBoost } = c;
  const h = 14 + b.level * 2.2;
  boxP(b.gx + 0.15, b.gy + 0.15, 0.7, 0.7, h, pal);
  const hasW = (x, y) => all.some(o => o.type === 'wall' && o.gx === x && o.gy === y && (o.hp === undefined || o.hp > 0));
  const linkX = hasW(b.gx + 1, b.gy), linkY = hasW(b.gx, b.gy + 1);
  if (linkX) boxP(b.gx + 0.8, b.gy + 0.3, 0.4, 0.4, h - 3, pal);
  if (linkY) boxP(b.gx + 0.3, b.gy + 0.8, 0.4, 0.4, h - 3, pal);
  const p = gridToIso(b.gx + 0.5, b.gy + 0.5);
  if (tier === 1) {
    line(p.x - 6, p.y - h + 2, p.x + 6, p.y - h + 6, '#57534e', 1.6);
  } else if (tier === 2 && b.level >= 3) {
    glowDot(p.x, p.y - h - 1, 4.5 * glowBoost, 'rgba(56,189,248,0.85)');
  } else if (tier === 3) {
    const a = 0.55 + 0.35 * Math.sin(t * 3 + b.gx);
    glowDot(p.x, p.y - h - 2, 7.5 * glowBoost, `rgba(45,212,191,${a})`);
    // glowing energy link beams between Lv 4-5 connected walls
    if (linkX) { const q = gridToIso(b.gx + 1.5, b.gy + 0.5); line(p.x, p.y - h - 1, q.x, q.y - h - 1, `rgba(45,212,191,${a})`, eclipse ? 2.4 : 1.7); }
    if (linkY) { const q = gridToIso(b.gx + 0.5, b.gy + 1.5); line(p.x, p.y - h - 1, q.x, q.y - h - 1, `rgba(45,212,191,${a})`, eclipse ? 2.4 : 1.7); }
  }
};

// --- Research Lab ---
ART.lab = c => {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 22 + b.level, pal);
  windows(gx + 0.15, gy + 0.15, 1.7, 1.7, 22 + b.level, 0, 2, 3, tier === 3 ? 'rgba(45,212,191,0.95)' : 'rgba(125,211,252,0.9)', t, 0.5, eclipse);
  if (tier === 3) xenoConduits(gx + 0.15, gy + 0.15, 1.7, 1.7, 22 + b.level, 0, t, eclipse);
  line(cx, cy - 22 - b.level, cx, cy - 35 - b.level, pal.dark, 2);
  ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.ellipse(cx, cy - 37 - b.level, 12, 5, t * 0.2, 0, 7); ctx.fill();
  glowDot(cx, cy - 41 - b.level, 12 * glowBoost, pal.glow, 0.65 + 0.3 * Math.sin(t * 3));
};

// --- Starport Launchpad (Lv 1 scrap gantry -> Lv 2-3 pressurized cruiser -> Lv 4-5 Xeno-ring star-dock) ---
ART.starport = c => {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.1, gy + 0.1, 2.8, 2.8, 8, pal);
  isoPoly(gx + 0.48, gy + 0.48, 2.04, 2.04, eclipse ? 'rgba(0,0,0,0.42)' : 'rgba(0,0,0,0.25)', pal.accent, 1.6);
  // corner guidance beacons
  [[0.4, 0.4], [2.6, 0.4], [2.6, 2.6], [0.4, 2.6]].forEach(([ox, oy], i) => {
    const p = gridToIso(gx + ox, gy + oy);
    glowDot(p.x, p.y - 9, 4.5 * glowBoost, i % 2 ? 'rgba(56,189,248,0.9)' : 'rgba(251,191,36,0.9)', 0.5 + 0.5 * Math.sin(t * 4 + i));
  });
  if (tier === 2 && b.level >= 3) solarFins(cx, cy - 16, 16, eclipse);
  const rcol = tier === 1 ? '#a8a29e' : tier === 2 ? '#f8fafc' : '#1e1b4b';
  const H = 44 + b.level * 5.5, W = tier === 3 ? 8.5 : 11;
  ctx.fillStyle = rcol; ctx.beginPath();
  ctx.moveTo(cx, cy - 8 - H); ctx.quadraticCurveTo(cx + W + 2, cy - 22, cx + W, cy - 10);
  ctx.lineTo(cx - W, cy - 10); ctx.quadraticCurveTo(cx - W - 2, cy - 22, cx, cy - 8 - H); ctx.fill();
  ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.arc(cx, cy - 8 - H * 0.55, 4.2, 0, 7); ctx.fill();
  ctx.fillStyle = tier === 1 ? '#78716c' : pal.accent;
  ctx.beginPath(); ctx.moveTo(cx - W, cy - 10); ctx.lineTo(cx - W - 9, cy - 3); ctx.lineTo(cx - W, cy - 20); ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx + W, cy - 10); ctx.lineTo(cx + W + 9, cy - 3); ctx.lineTo(cx + W, cy - 20); ctx.fill();
  if (tier === 1) { line(cx + 22, cy - 4, cx + 22, cy - 42, '#78716c', 2.4); line(cx + 22, cy - 42, cx + 10, cy - 42, '#78716c', 2); }
  if (tier === 3) {
    energyRing(cx, cy - 26, 26, 11, t * 1.4, 'rgba(45,212,191,0.9)', eclipse);
    glowDot(cx, cy - 9, (18 + 3 * Math.sin(t * 5)) * glowBoost, 'rgba(167,139,250,0.85)');
  }
};

// --- Quantum Jumpgate (3x3 interstellar portal — unlocks Act 3 & Endless Warp Raids) ---
ART.jumpgate = c => {
  const { b, pal, tier, t, cx, cy, eclipse, glowBoost } = c, gx = b.gx, gy = b.gy;
  // Base deck & Xeno-Core conduits
  boxP(gx + 0.12, gy + 0.12, 2.76, 2.76, 9, pal);
  isoPoly(gx + 0.35, gy + 0.35, 2.3, 2.3, eclipse ? 'rgba(6,12,28,0.68)' : 'rgba(8,14,32,0.48)', '#2dd4bf', 1.8);
  if (tier >= 2) xenoConduits(gx + 0.12, gy + 0.12, 2.76, 2.76, 9, 0, t, eclipse);

  // Corner stabilizer pylons
  [[0.4, 0.4], [2.6, 0.4], [2.6, 2.6], [0.4, 2.6]].forEach(([ox, oy], i) => {
    const p = gridToIso(gx + ox, gy + oy);
    line(p.x, p.y - 8, p.x, p.y - 22 - b.level * 2, '#64748b', 3);
    glowDot(p.x, p.y - 23 - b.level * 2, 6 * glowBoost, i % 2 ? 'rgba(45,212,191,0.95)' : 'rgba(168,85,247,0.95)', 0.65 + 0.35 * Math.sin(t * 4 + i));
  });

  // Grand circular wormhole gate frame
  const gyc = cy - 40 - b.level * 2;
  const rx = 31 + b.level * 1.4, ry = 24 + b.level * 1.1;
  // Glowing outer halo
  glowDot(cx, gyc, (rx + 14) * glowBoost, 'rgba(139,92,246,0.45)', 0.6 + 0.25 * Math.sin(t * 3));
  // Swirling wormhole interior
  const vg = ctx.createRadialGradient(cx, gyc, 2, cx, gyc, rx * 0.92);
  vg.addColorStop(0, '#f8fafc');
  vg.addColorStop(0.28, 'rgba(94,234,212,0.92)');
  vg.addColorStop(0.65, 'rgba(139,92,246,0.78)');
  vg.addColorStop(1, 'rgba(15,23,42,0.1)');
  ctx.fillStyle = vg;
  ctx.beginPath(); ctx.ellipse(cx, gyc, rx * 0.84, ry * 0.84, 0, 0, Math.PI * 2); ctx.fill();

  // Animated vortex arcs inside the portal
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const a0 = t * (1.8 + i * 0.35) + i * 1.57;
    ctx.strokeStyle = i % 2 ? 'rgba(94,234,212,0.85)' : 'rgba(216,180,254,0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(cx, gyc, rx * (0.35 + i * 0.13), ry * (0.35 + i * 0.13), 0, a0, a0 + 1.35); ctx.stroke();
  }
  ctx.restore();

  // Outer metallic/alien-hybrid portal ring
  ctx.strokeStyle = tier >= 3 ? '#1e1b4b' : '#cbd5e1';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.ellipse(cx, gyc, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#2dd4bf';
  ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.ellipse(cx, gyc, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();

  // Support arches anchoring ring to base
  line(cx - rx * 0.78, gyc + ry * 0.62, cx - 28, cy - 6, pal.dark, 5);
  line(cx + rx * 0.78, gyc + ry * 0.62, cx + 28, cy - 6, pal.dark, 5);

  // Floating quantum ring at higher levels
  if (b.level >= 2) energyRing(cx, gyc - ry - 6, rx * 0.62, 6, t * 1.6, 'rgba(94,234,212,0.9)', eclipse);
};

/** Render a drop-in building sprite anchored cleanly to its isometric diamond bottom-center. */
function drawBuildingSprite(b, s, sprite, eclipse) {
  const { img, scale = 1, offsetY = 0 } = sprite;
  const anchor = gridToIso(b.gx + s, b.gy + s);
  const w = s * TILE_W * 1.14 * scale;
  const aspect = img.naturalHeight / Math.max(1, img.naturalWidth);
  const h = w * aspect;
  // Soft elliptical ground shadow anchored under the footprint center
  const center = gridToIso(b.gx + s / 2, b.gy + s / 2);
  ctx.fillStyle = eclipse ? 'rgba(2,4,12,0.62)' : 'rgba(0,0,0,0.34)';
  ctx.beginPath(); ctx.ellipse(center.x, center.y + 3, s * TILE_W * 0.44, s * TILE_H * 0.44, 0, 0, Math.PI * 2); ctx.fill();
  ctx.drawImage(img, anchor.x - w / 2, anchor.y - h * 0.92 + offsetY, w, h);
}

// ---------------------------------------------------------------------------
// Building draw dispatcher (shadow, footprint, sprite/art, scaffolding ring, badges)
// ---------------------------------------------------------------------------
function drawBuilding(b, t, all, eclipse) {
  const d = BDEF[b.type], s = d.size;
  const center = gridToIso(b.gx + s / 2, b.gy + s / 2);
  const isSel = session.mode === 'city' && session.selectedKind === 'building' && session.selectedId === b.id;
  const now = Date.now();
  const underConstruction = b.buildEnd > now;
  const tier = tierForLevel(b.level);
  const pal = (eclipse ? PAL_ECLIPSE : PAL_DAY)[tier];
  const glowBoost = eclipse ? 1.55 : 1.0;
  const c = { b, pal, tier, lvl: b.level, t, cx: center.x, cy: center.y, s, eclipse, glowBoost };
  const sprite = getBuildingSprite(b.type, b.level);

  if (b.type !== 'wall' && !sprite) drawIsoShadow(b.gx, b.gy, s, eclipse);

  // footprint highlight
  if (!(b.type === 'hq' && b.level === 1)) {
    isoPoly(b.gx, b.gy, s, s, isSel ? 'rgba(56,189,248,0.28)' : b.flagship ? 'rgba(244,63,94,0.24)' : 'rgba(0,0,0,0.24)', isSel ? '#38bdf8' : b.flagship ? '#f43f5e' : 'rgba(255,255,255,0.08)', isSel || b.flagship ? 2 : 1);
  } else if (isSel) isoPoly(b.gx, b.gy, s, s, 'rgba(56,189,248,0.22)', '#38bdf8', 2);

  const renderBody = () => {
    const bounce = bounces.get(b.id);
    if (bounce && !reducedMotion()) {
      const p = bounce.t / bounce.dur;
      const wave = Math.sin(p * Math.PI * 2.5) * Math.exp(-p * 5.2) * bounce.amp;
      const sx = 1 + wave * 0.22;
      const sy = 1 - wave * 0.18;
      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.scale(sx, sy);
      ctx.translate(-center.x, -center.y);
      if (sprite) drawBuildingSprite(b, s, sprite, eclipse);
      else (ART[b.type] || ART.hq)(c, all);
      ctx.restore();
    } else {
      if (sprite) drawBuildingSprite(b, s, sprite, eclipse);
      else (ART[b.type] || ART.hq)(c, all);
    }
    if (b.hitFlash > 0) {
      isoPoly(b.gx, b.gy, s, s, 'rgba(255,255,255,0.48)', 'rgba(255,255,255,0.9)', 2);
      glowDot(center.x, center.y - 16, s * 15, 'rgba(255,255,255,0.75)');
    }
  };

  if (underConstruction) {
    ctx.globalAlpha = 0.42; renderBody(); ctx.globalAlpha = 1;
    drawScaffold(b, s, t, center, now);
  } else {
    renderBody();
    if (b.flagship) {
      const pul = 0.55 + 0.45 * Math.sin(t * 5 + b.id);
      energyRing(center.x, center.y - 36, s * 11, s * 4.5, t * 1.8, `rgba(244,63,94,${pul})`, true);
    }
    if (b.type !== 'wall') {
      ctx.fillStyle = b.flagship ? 'rgba(136,19,55,0.92)' : 'rgba(15,23,42,0.88)'; ctx.fillRect(center.x - 13, center.y + 5, 26, 13);
      ctx.fillStyle = b.flagship ? '#fda4af' : tier === 3 ? '#5eead4' : '#fff'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(b.flagship ? `★L${b.level}` : `L${b.level}`, center.x, center.y + 15);
    }
  }

  // Animated floating collect badge when extractors/refineries fill up
  if (session.mode === 'city' && !underConstruction && (b.type === 'extractor' || b.type === 'refinery') && b.stored >= 12) {
    const cap = d.cap * b.level;
    const fillRatio = Math.min(1, b.stored / Math.max(1, cap));
    const bob = Math.sin(t * 4.6 + b.id) * 4.5;
    const isReg = b.type === 'extractor';
    const top = 74 + (tier === 1 ? 0 : 8);
    const bx = center.x, by = center.y - top + bob;
    if (fillRatio >= 0.65) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 6 + b.id);
      ctx.strokeStyle = isReg ? `rgba(251,191,36,${0.4 + 0.5 * pulse})` : `rgba(192,132,252,${0.4 + 0.5 * pulse})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bx, by, 13 + pulse * 4, 0, Math.PI * 2); ctx.stroke();
    }
    glowDot(bx, by, 18 * glowBoost, isReg ? 'rgba(251,191,36,0.55)' : 'rgba(192,132,252,0.55)');
    ctx.fillStyle = isReg ? '#fbbf24' : '#c084fc';
    ctx.beginPath(); ctx.arc(bx, by, 11.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6; ctx.stroke();
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(isReg ? '⛏' : '⚗', bx, by + 4);
  }

  // Aegis Plasma Shield translucent dome on protected HQ & defense turrets during Defense Waves
  if (b.shield > 0 && b.shieldMax > 0) {
    const shR = s * 16 + 10;
    const pul = 0.5 + 0.5 * Math.sin(t * 4 + b.id);
    const sg = ctx.createRadialGradient(center.x, center.y - 18, 4, center.x, center.y - 14, shR);
    sg.addColorStop(0, 'rgba(45,212,191,0.04)');
    sg.addColorStop(0.75, `rgba(45,212,191,${0.16 + 0.08 * pul})`);
    sg.addColorStop(1, `rgba(94,234,212,${0.42 + 0.15 * pul})`);
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.ellipse(center.x, center.y - 6, shR, shR * 0.72, 0, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = `rgba(94,234,212,${0.65 + 0.25 * pul})`; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(center.x, center.y - 6, shR, shR * 0.72, 0, Math.PI, 0); ctx.stroke();
  }

  // HP + Aegis Shield bar (raid / defense)
  if ((b.maxHp && b.hp < b.maxHp) || (b.shieldMax > 0 && b.shield > 0)) {
    const bw = 36, pct = Math.max(0, b.hp / b.maxHp);
    ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(center.x - bw / 2, center.y - 60, bw, 5);
    ctx.fillStyle = pct > 0.5 ? '#34d399' : pct > 0.25 ? '#fbbf24' : '#f43f5e';
    ctx.fillRect(center.x - bw / 2, center.y - 60, bw * pct, 5);
    if (b.shieldMax > 0 && b.shield > 0) {
      ctx.fillStyle = '#2dd4bf';
      ctx.fillRect(center.x - bw / 2, center.y - 64, bw * Math.min(1, b.shield / b.shieldMax), 3);
    }
  }
}

/** Construction scaffolding + circular progress ring around timer badge. */
function drawScaffold(b, s, t, center, now) {
  const p = [gridToIso(b.gx, b.gy), gridToIso(b.gx + s, b.gy), gridToIso(b.gx + s, b.gy + s), gridToIso(b.gx, b.gy + s)];
  const H = 26 + s * 8;
  ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
  p.forEach(q => line(q.x, q.y, q.x, q.y - H, '#fbbf24', 2));
  for (let lvl = 1; lvl <= 2; lvl++) {
    const y = -H * lvl / 2.2;
    ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y + y); ctx.lineTo(p[1].x, p[1].y + y); ctx.lineTo(p[2].x, p[2].y + y); ctx.lineTo(p[3].x, p[3].y + y); ctx.closePath(); ctx.stroke();
  }
  line(p[3].x, p[3].y, p[2].x, p[2].y - H, 'rgba(251,191,36,0.7)', 1.5);
  line(p[2].x, p[2].y, p[1].x, p[1].y - H, 'rgba(251,191,36,0.7)', 1.5);
  glowDot(p[0].x, p[0].y - H, 6, 'rgba(251,146,60,0.9)', 0.5 + 0.5 * Math.sin(t * 8));

  // Progress ring + countdown
  const remMs = Math.max(0, b.buildEnd - now);
  const totalMs = Math.max(1000, b.buildStart ? (b.buildEnd - b.buildStart) : (BDEF[b.type].time || 6) * 1000);
  const progress = Math.max(0, Math.min(1, 1 - remMs / totalMs));
  const rx = center.x, ry = center.y - H - 14;
  ctx.fillStyle = 'rgba(10,16,30,0.92)';
  ctx.beginPath(); ctx.arc(rx, ry, 15, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(148,163,184,0.3)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(rx, ry, 13, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = '#34d399'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(rx, ry, 13, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress); ctx.stroke();
  ctx.fillStyle = '#fbbf24'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`${Math.ceil(remMs / 1000)}s`, rx, ry + 3);
}

// ---------------------------------------------------------------------------
// Obstacles: wreckage, boulders, craters, alien relics
// ---------------------------------------------------------------------------
function drawObstacle(o, t, eclipse) {
  const p = gridToIso(o.gx + 0.5, o.gy + 0.5);
  const sel = session.selectedKind === 'obstacle' && session.selectedId === o.id;
  if (sel) isoPoly(o.gx, o.gy, 1, 1, 'rgba(56,189,248,0.28)', '#38bdf8', 2);
  const clearing = o.clearEnd > Date.now();
  const glowBoost = eclipse ? 1.65 : 1.0;
  if (clearing) ctx.globalAlpha = 0.55;
  if (o.kind === 'boulder') {
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 14, 7, 0, 0, 7); ctx.fill();
    ctx.fillStyle = eclipse ? '#3f495c' : '#5b6678'; ctx.beginPath(); ctx.moveTo(p.x - 13, p.y); ctx.lineTo(p.x - 8, p.y - 14); ctx.lineTo(p.x + 3, p.y - 17); ctx.lineTo(p.x + 13, p.y - 6); ctx.lineTo(p.x + 9, p.y + 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = eclipse ? '#606d85' : '#8b97aa'; ctx.beginPath(); ctx.moveTo(p.x - 8, p.y - 14); ctx.lineTo(p.x + 3, p.y - 17); ctx.lineTo(p.x + 1, p.y - 8); ctx.lineTo(p.x - 9, p.y - 5); ctx.closePath(); ctx.fill();
  } else if (o.kind === 'crater') {
    ctx.fillStyle = '#090f1d'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 17, 8.5, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = eclipse ? '#3d4c6b' : '#586478'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#141d2e'; ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 1.5, 9, 4, 0, 0, 7); ctx.fill();
  } else if (o.kind === 'wreck') {
    ctx.fillStyle = 'rgba(0,0,0,0.48)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 17, 8, 0, 0, 7); ctx.fill();
    ctx.fillStyle = eclipse ? '#5e5a53' : '#8a8478'; ctx.beginPath(); ctx.moveTo(p.x - 15, p.y); ctx.lineTo(p.x - 6, p.y - 16); ctx.lineTo(p.x + 4, p.y - 6); ctx.lineTo(p.x - 2, p.y + 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = eclipse ? '#3d3a35' : '#5c574e'; ctx.beginPath(); ctx.moveTo(p.x + 2, p.y + 3); ctx.lineTo(p.x + 8, p.y - 13); ctx.lineTo(p.x + 17, p.y - 2); ctx.lineTo(p.x + 11, p.y + 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c2410c'; ctx.fillRect(p.x - 4, p.y - 4, 6, 3);
    line(p.x - 6, p.y - 16, p.x - 10, p.y - 24, '#6b665d', 2);
    const f = 0.5 + 0.5 * Math.sin(t * 11 + o.id);
    glowDot(p.x + 6, p.y - 8, (6 + f * 3) * glowBoost, 'rgba(249,115,22,0.85)', 0.65 + f * 0.3);
  } else if (o.kind === 'relic') {
    const pul = 0.5 + 0.5 * Math.sin(t * 2.4 + o.id);
    glowDot(p.x, p.y - 10, (30 + pul * 8) * glowBoost, 'rgba(45,212,191,0.58)', 0.6 + pul * 0.4);
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 13, 6, 0, 0, 7); ctx.fill();
    const spikes = [[-8, 4, -3, -20, 3], [0, 6, 1, -30, 4], [8, 4, 4, -16, 3]];
    spikes.forEach(([bx, by, tx, ty, w], i) => {
      ctx.fillStyle = i === 1 ? '#5eead4' : '#2dd4bf'; ctx.beginPath(); ctx.moveTo(p.x + bx - w, p.y + by); ctx.lineTo(p.x + tx, p.y + ty); ctx.lineTo(p.x + bx + w, p.y + by); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.beginPath(); ctx.moveTo(p.x + bx - w, p.y + by); ctx.lineTo(p.x + tx, p.y + ty); ctx.lineTo(p.x + bx, p.y + by); ctx.closePath(); ctx.fill();
    });
    for (let i = 0; i < 3; i++) {
      const a = t * 0.9 + i * 2.1 + o.id, r = 10 + i * 3;
      glowDot(p.x + Math.cos(a) * r, p.y - 16 - ((t * 14 + i * 9) % 26), 3.4 * glowBoost, '#99f6e4', 0.9);
    }
  }
  ctx.globalAlpha = 1;
  if (clearing) {
    const rem = Math.ceil((o.clearEnd - Date.now()) / 1000);
    ctx.fillStyle = '#fbbf24'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`🛠 ${rem}s`, p.x, p.y - 30);
  }
}

// ---------------------------------------------------------------------------
// People, troops, & Exo-Suit Commander Vance (with shield/overdrive aura VFX)
// ---------------------------------------------------------------------------
/** o: {col, phase, scale, flying, hpPct, shieldPct, kind, face, moving, suitLvl, overdrive, t} */
export function drawHumanoid(gx, gy, o) {
  const p = gridToIso(gx, gy), s = o.scale || 1, kind = o.kind || 'citizen';
  const hover = o.flying ? Math.sin(o.phase) * 3 + 13 : 0;
  const stepA = o.moving === false ? 0 : Math.sin(o.phase), face = o.face || 1;
  const t = o.t || 0;
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 5.2 * s, 2.5 * s, 0, 0, 7); ctx.fill();
  const y = p.y - hover;

  // Commander Vance ground aura (Hero Pad Exo-Suit evolution & Orbital Overdrive)
  if (kind === 'commander') {
    const suitLvl = o.suitLvl || 1;
    const suit = HERO_SUIT[suitLvl] || HERO_SUIT[1];
    if (o.overdrive) {
      const pul = 0.5 + 0.5 * Math.sin(t * 10);
      ctx.strokeStyle = `rgba(45,212,191,${0.75 + 0.25 * pul})`; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 16 + pul * 4, 8 + pul * 2, 0, 0, Math.PI * 2); ctx.stroke();
      glowDot(p.x, y - 10 * s, 24, 'rgba(45,212,191,0.65)');
    } else if (o.hasPad || suitLvl >= 2) {
      ctx.strokeStyle = suit.aura; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 9.5 + suitLvl, 4.5 + suitLvl * 0.4, 0, 0, Math.PI * 2); ctx.stroke();
      if (suitLvl >= 4) glowDot(p.x, y - 10 * s, 16, suit.aura, 0.7);
    }
  }

  if (o.flying) {
    ctx.fillStyle = o.col; ctx.beginPath(); ctx.ellipse(p.x, y - 6 * s, 6 * s, 3.4 * s, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#e2e8f0'; ctx.beginPath(); ctx.ellipse(p.x, y - 8 * s, 3.4 * s, 2 * s, 0, 0, 7); ctx.fill();
    glowDot(p.x, y - 3 * s, 6 * s, 'rgba(125,211,252,0.75)');
  } else {
    const suitLvl = kind === 'commander' ? (o.suitLvl || 1) : 1;
    const suit = kind === 'commander' ? (HERO_SUIT[suitLvl] || HERO_SUIT[1]) : null;
    // legs
    ctx.strokeStyle = kind === 'commander' ? (suitLvl >= 4 ? '#0f766e' : '#1e3a8a') : '#334155';
    ctx.lineWidth = (kind === 'commander' && suitLvl >= 3 ? 2.4 : 2) * s; ctx.lineCap = 'round';
    line(p.x - 1.6 * s, y - 5 * s, p.x - 1.6 * s + stepA * 2.2 * s, y, ctx.strokeStyle, ctx.lineWidth);
    line(p.x + 1.6 * s, y - 5 * s, p.x + 1.6 * s - stepA * 2.2 * s, y, ctx.strokeStyle, ctx.lineWidth);
    ctx.lineCap = 'butt';

    // Level 5 Sovereign Exo-Suit dual plasma wing crests
    if (kind === 'commander' && suitLvl >= 5) {
      ctx.fillStyle = 'rgba(192,132,252,0.85)';
      ctx.beginPath(); ctx.moveTo(p.x - 3 * s, y - 11 * s); ctx.lineTo(p.x - 11 * s, y - 18 * s); ctx.lineTo(p.x - 4 * s, y - 7 * s); ctx.fill();
      ctx.beginPath(); ctx.moveTo(p.x + 3 * s, y - 11 * s); ctx.lineTo(p.x + 11 * s, y - 18 * s); ctx.lineTo(p.x + 4 * s, y - 7 * s); ctx.fill();
    }

    // torso
    const torsoCol = kind === 'commander' && suitLvl >= 4 ? '#1e293b' : (kind === 'commander' && suitLvl >= 2 ? '#1e40af' : o.col);
    const tw = (kind === 'commander' && suitLvl >= 3 ? 8.4 : 7.2) * s;
    ctx.fillStyle = torsoCol;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(p.x - tw / 2, y - 12 * s, tw, 8 * s, 2 * s);
    else ctx.rect(p.x - tw / 2, y - 12 * s, tw, 8 * s);
    ctx.fill();

    // helmet + visor
    ctx.fillStyle = kind === 'engineer' ? '#fbbf24' : (kind === 'commander' && suitLvl >= 4 ? '#0f172a' : '#f8fafc');
    ctx.beginPath(); ctx.arc(p.x, y - 15 * s, 3.5 * s, 0, 7); ctx.fill();
    ctx.fillStyle = kind === 'commander' ? suit.color : '#0f172a';
    ctx.beginPath(); ctx.ellipse(p.x + face * 1.2 * s, y - 15 * s, 2.2 * s, 1.5 * s, 0, 0, 7); ctx.fill();

    if (kind === 'commander') {
      // Shoulder pauldrons + cape + Xeno-Core chest reactor at Lv 4-5
      ctx.fillStyle = suitLvl >= 4 ? '#2dd4bf' : '#fbbf24';
      ctx.fillRect(p.x - 5.4 * s, y - 12.6 * s, 2.6 * s, 2.6 * s);
      ctx.fillRect(p.x + 2.8 * s, y - 12.6 * s, 2.6 * s, 2.6 * s);
      if (suitLvl >= 4) glowDot(p.x, y - 9 * s, 4.5 * s, suit.color, 0.95);
      ctx.fillStyle = suitLvl >= 5 ? 'rgba(168,85,247,0.85)' : 'rgba(190,18,60,0.85)';
      ctx.beginPath(); ctx.moveTo(p.x - face * 3 * s, y - 11 * s); ctx.lineTo(p.x - face * 7.5 * s, y - 3 * s + stepA); ctx.lineTo(p.x - face * 2 * s, y - 4 * s); ctx.fill();
    }
    if (kind === 'engineer') { ctx.fillStyle = '#f97316'; ctx.fillRect(p.x - 4 * s, y - 10 * s, 8 * s, 1.6 * s); }
  }

  // Phase Trooper teal phase shimmer
  if (o.phaseWalk) {
    const pul = 0.5 + 0.5 * Math.sin(t * 7);
    glowDot(p.x, y - 9 * s, 12 * s, `rgba(45,212,191,${0.45 + 0.25 * pul})`);
    ctx.strokeStyle = `rgba(94,234,212,${0.5 + 0.3 * pul})`; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, 7 * s, 3.3 * s, 0, 0, Math.PI * 2); ctx.stroke();
  }

  // Overdrive energy shield bubble around protected units
  if (o.shieldPct && o.shieldPct > 0) {
    ctx.strokeStyle = 'rgba(45,212,191,0.92)'; ctx.fillStyle = 'rgba(45,212,191,0.16)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(p.x, y - 9 * s, 9.5 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  // 70ms white hit-flash on damage
  if (o.hitFlash && o.hitFlash > 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.arc(p.x, y - 9 * s, 8.5 * s, 0, Math.PI * 2); ctx.fill();
  }

  // HP + Shield bar in combat
  if ((o.hpPct !== undefined && o.hpPct !== null && o.hpPct < 1) || (o.shieldPct && o.shieldPct > 0) || kind === 'commander' && o.hpPct !== undefined && o.hpPct !== null) {
    const bw = kind === 'commander' ? 26 : 20;
    const by = y - 24 * s;
    ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(p.x - bw / 2, by, bw, 3.5);
    ctx.fillStyle = kind === 'commander' ? '#facc15' : '#34d399';
    ctx.fillRect(p.x - bw / 2, by, bw * Math.max(0, o.hpPct), 3.5);
    if (o.shieldPct && o.shieldPct > 0) {
      ctx.fillStyle = '#2dd4bf';
      ctx.fillRect(p.x - bw / 2, by - 3, bw * Math.min(1, o.shieldPct), 2.5);
    }
  }
}

/** Distinct 2.5D silhouettes for the 4 Xylar Syndicate alien unit types. */
function drawAlienUnit(a, t) {
  const p = gridToIso(a.gx, a.gy);
  const face = a.face || 1;
  const step = Math.sin(a.phase);
  const hpPct = Math.max(0, a.hp / a.maxHp);
  const uSprite = getUnitSprite(a.type);
  if (uSprite) {
    const hover = a.flying ? 22 + Math.sin(t * 4.2 + a.gx) * 3 : 0;
    const w = (a.type === 'hovertank' || a.type === 'dropship' ? 46 : 30) * uSprite.scale;
    const h = w * (uSprite.img.naturalHeight / Math.max(1, uSprite.img.naturalWidth));
    ctx.fillStyle = 'rgba(0,0,0,0.42)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 1, w * 0.28, w * 0.13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(p.x, p.y - hover + uSprite.offsetY); if (face < 0) ctx.scale(-1, 1);
    ctx.drawImage(uSprite.img, -w / 2, -h * 0.92, w, h);
    ctx.restore();
    if (hpPct < 1 || a.type === 'hovertank' || a.type === 'dropship') {
      const bw = 24, by = p.y - hover - h * 0.95;
      ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fillRect(p.x - bw / 2, by, bw, 3.5);
      ctx.fillStyle = '#c084fc'; ctx.fillRect(p.x - bw / 2, by, bw * hpPct, 3.5);
    }
    return;
  }

  if (a.type === 'skitter') {
    // Fast 4-legged arachnid obsidian drone with glowing teal eye
    ctx.fillStyle = 'rgba(0,0,0,0.42)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 7, 3.2, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#4c1d95'; ctx.lineWidth = 1.7;
    [-1, 1].forEach(side => {
      line(p.x + side * 3, p.y - 5, p.x + side * 9, p.y - 1 + step * side * 2, '#581c87', 1.6);
      line(p.x + side * 2, p.y - 6, p.x + side * 7, p.y - 9 - step * side * 2, '#581c87', 1.6);
    });
    ctx.fillStyle = '#1e1b4b'; ctx.beginPath(); ctx.ellipse(p.x, p.y - 6, 6.2, 4.2, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 1.2; ctx.stroke();
    glowDot(p.x + face * 2.5, p.y - 6.5, 4.5, '#2dd4bf', 0.95);
    ctx.fillStyle = '#99f6e4'; ctx.beginPath(); ctx.arc(p.x + face * 2.5, p.y - 6.5, 1.8, 0, 7); ctx.fill();
  } else if (a.type === 'stalker') {
    // Tall hunched violet alien infantry with glowing crimson optics & plasma lance
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 6, 2.8, 0, 0, 7); ctx.fill();
    line(p.x - 2, p.y - 6, p.x - 2 + step * 2.5, p.y, '#3b0764', 2);
    line(p.x + 2, p.y - 6, p.x + 2 - step * 2.5, p.y, '#3b0764', 2);
    ctx.fillStyle = '#581c87'; ctx.beginPath(); ctx.moveTo(p.x - 4.5, p.y - 5); ctx.lineTo(p.x - 3, p.y - 15); ctx.lineTo(p.x + 4, p.y - 14); ctx.lineTo(p.x + 4.5, p.y - 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#312e81'; ctx.beginPath(); ctx.ellipse(p.x + face, p.y - 17, 3.6, 4.2, 0, 0, 7); ctx.fill();
    glowDot(p.x + face * 2.4, p.y - 17, 4, '#f43f5e', 0.95);
    // plasma lance
    line(p.x + face * 2, p.y - 11, p.x + face * 12, p.y - 13, '#c084fc', 2.2);
    glowDot(p.x + face * 12, p.y - 13, 5, '#2dd4bf', 0.9);
  } else if (a.type === 'hovertank') {
    // Heavy armored diamond hover-chassis with pulsing teal antigrav glow & twin violet cannons
    const bob = Math.sin(t * 5 + a.gx) * 2 + 5;
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 1, 14, 6.5, 0, 0, 7); ctx.fill();
    glowDot(p.x, p.y - 1, 14, 'rgba(45,212,191,0.55)');
    const y = p.y - bob;
    ctx.fillStyle = '#1e1b4b'; ctx.strokeStyle = '#2dd4bf'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(p.x, y - 13); ctx.lineTo(p.x + 14, y - 5); ctx.lineTo(p.x, y + 3); ctx.lineTo(p.x - 14, y - 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#6d28d9'; ctx.beginPath(); ctx.ellipse(p.x, y - 8, 7.5, 4.5, 0, 0, 7); ctx.fill();
    line(p.x + face * 4, y - 9, p.x + face * 16, y - 11, '#c084fc', 3);
    glowDot(p.x + face * 16, y - 11, 5.5, '#a855f7', 0.95);
  } else if (a.type === 'dropship') {
    // Flying crescent-wing alien gunship hovering high over walls
    const hover = 28 + Math.sin(t * 4.2 + a.gx) * 3.5;
    ctx.fillStyle = 'rgba(0,0,0,0.36)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 16, 7.5, 0, 0, 7); ctx.fill();
    const y = p.y - hover;
    // crescent wings
    ctx.fillStyle = '#312e81'; ctx.strokeStyle = '#c084fc'; ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p.x, y - 12);
    ctx.quadraticCurveTo(p.x + 18, y - 6, p.x + 20, y + 5);
    ctx.lineTo(p.x + 8, y + 1);
    ctx.lineTo(p.x, y + 6);
    ctx.lineTo(p.x - 8, y + 1);
    ctx.lineTo(p.x - 20, y + 5);
    ctx.quadraticCurveTo(p.x - 18, y - 6, p.x, y - 12);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // pulsing core & teal wing-tip conduits
    glowDot(p.x, y - 1, 11, 'rgba(192,132,252,0.85)');
    ctx.fillStyle = '#f0abfc'; ctx.beginPath(); ctx.arc(p.x, y - 1, 3.6, 0, 7); ctx.fill();
    glowDot(p.x - 18, y + 4, 5, '#2dd4bf', 0.9);
    glowDot(p.x + 18, y + 4, 5, '#2dd4bf', 0.9);
  }

  if (a.hitFlash > 0) {
    const fy = a.type === 'dropship' ? p.y - 28 : a.type === 'hovertank' ? p.y - 10 : p.y - 9;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.arc(p.x, fy, a.type === 'hovertank' || a.type === 'dropship' ? 14 : 8.5, 0, Math.PI * 2); ctx.fill();
  }

  // Alien HP bar
  if (hpPct < 1 || a.type === 'hovertank' || a.type === 'dropship') {
    const bw = a.type === 'hovertank' || a.type === 'dropship' ? 26 : 18;
    const by = a.type === 'dropship' ? p.y - 46 : a.type === 'hovertank' ? p.y - 26 : p.y - 24;
    ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fillRect(p.x - bw / 2, by, bw, 3.5);
    ctx.fillStyle = '#c084fc'; ctx.fillRect(p.x - bw / 2, by, bw * hpPct, 3.5);
  }
}

/** ARIA-7: damaged holographic companion drone hovering near the Commander. */
function drawAria(a, t, eclipse) {
  const p = gridToIso(a.gx, a.gy), hy = p.y - 30 + Math.sin(t * 2.4) * 3;
  const glitch = Math.sin(t * 13) > 0.93;
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 5, 2.2, 0, 0, 7); ctx.fill();
  const g = ctx.createLinearGradient(p.x, hy, p.x, p.y);
  g.addColorStop(0, eclipse ? 'rgba(56,189,248,0.52)' : 'rgba(56,189,248,0.35)'); g.addColorStop(1, 'rgba(56,189,248,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(p.x - 2, hy + 4); ctx.lineTo(p.x + 2, hy + 4); ctx.lineTo(p.x + 9, p.y); ctx.lineTo(p.x - 9, p.y); ctx.fill();
  ctx.fillStyle = '#1e293b'; ctx.beginPath(); ctx.arc(p.x, hy, 6.5, 0, 7); ctx.fill();
  ctx.strokeStyle = glitch ? '#f43f5e' : '#38bdf8'; ctx.lineWidth = 1.5; ctx.stroke();
  glowDot(p.x, hy, eclipse ? 8 : 5, glitch ? 'rgba(244,63,94,1)' : 'rgba(125,211,252,1)');
  line(p.x + 4, hy - 5, p.x + 8, hy - 11, '#64748b', 1.2);
  if (!glitch && Math.sin(t * 3) > 0.7) glowDot(p.x - 6, hy - 6, 2.5, '#fde047');
}

// ---------------------------------------------------------------------------
// Terrain & Sky Backdrop
// ---------------------------------------------------------------------------
function drawBackdrop(t, eclipse) {
  ctx.fillStyle = eclipse ? '#02040b' : '#050814';
  ctx.fillRect(0, 0, view.w, view.h);

  // Subtle nebula glow
  const neb = ctx.createRadialGradient(view.w * 0.82, view.h * 0.16, 10, view.w * 0.82, view.h * 0.16, view.w * 0.58);
  neb.addColorStop(0, eclipse ? 'rgba(30,64,175,0.28)' : 'rgba(76,29,149,0.22)');
  neb.addColorStop(1, 'rgba(4,6,13,0)');
  ctx.fillStyle = neb; ctx.fillRect(0, 0, view.w, view.h);

  // Parallax starfield (shifts subtly with camera pan without GC overhead)
  for (let i = 0; i < stars.length; i++) {
    const s = stars[i];
    const px = ((s.x * view.w - cam.x * 0.045 * s.depth) % view.w + view.w) % view.w;
    const py = ((s.y * view.h - cam.y * 0.045 * s.depth) % view.h + view.h) % view.h;
    const alpha = (eclipse ? 0.42 : 0.26) + 0.58 * Math.abs(Math.sin(t * 0.8 + s.tw));
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.fillStyle = s.tint;
    ctx.beginPath(); ctx.arc(px, py, s.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Earthshine Eclipse sky detail: eclipsed crescent Earth glowing softly in the upper sky
  if (eclipse) {
    const ex = view.w * 0.78 - cam.x * 0.015, ey = view.h * 0.17 - cam.y * 0.015, er = 38;
    glowDot(ex, ey, er * 2.4, 'rgba(56,189,248,0.22)');
    ctx.fillStyle = '#071226'; ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(125,211,252,0.75)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(ex, ey, er - 1, -Math.PI * 0.75, Math.PI * 0.25); ctx.stroke();
  }
}

let terrainCache = { key: null, canvas: null };
function getTiledTerrainCanvas(tileSprite) {
  const key = tileSprite.img.src + ':' + tileSprite.scale + ':' + tileSprite.offsetY;
  if (terrainCache.key === key && terrainCache.canvas) return terrainCache.canvas;
  const off = document.createElement('canvas');
  const fullW = GRID * TILE_W, fullH = GRID * TILE_H;
  off.width = fullW; off.height = fullH;
  const g = off.getContext('2d');
  const tw = TILE_W * tileSprite.scale;
  const th = tw * (tileSprite.img.naturalHeight / Math.max(1, tileSprite.img.naturalWidth));
  for (let gx = 0; gx < GRID; gx++) {
    for (let gy = 0; gy < GRID; gy++) {
      const anchor = gridToIso(gx + 1, gy + 1);
      g.drawImage(tileSprite.img, anchor.x + fullW / 2 - tw / 2, anchor.y - th + (tileSprite.offsetY || 0), tw, th);
    }
  }
  terrainCache = { key, canvas: off };
  return off;
}

function drawBiomeFeatures(planet, t) {
  if (!planet || !planet.biome || planet.biome === 'lunar') return;
  const b = planet.biome;
  ctx.save();
  if (b === 'mars') {
    // Rusty wind-swept iron-oxide ridges
    for (let i = 0; i < 10; i++) {
      const a = gridToIso(2 + (i * 2.1) % 18, 2 + (i * 3.7) % 18);
      const z = gridToIso(Math.min(GRID - 1, 5 + (i * 2.1) % 18), Math.min(GRID - 1, 3 + (i * 3.7) % 18));
      line(a.x, a.y, z.x, z.y, 'rgba(251,146,60,0.18)', 3);
    }
  } else if (b === 'europa') {
    // Cracked glacial blue ice fissures across the frozen crust
    ctx.strokeStyle = 'rgba(186,230,253,0.42)';
    ctx.lineWidth = 1.6;
    const cracks = [
      [[2, 4], [7, 8], [13, 6], [20, 11]],
      [[4, 18], [9, 14], [15, 17], [21, 13]],
      [[11, 2], [10, 9], [14, 14], [12, 22]],
      [[2, 13], [8, 12], [11, 16]]
    ];
    cracks.forEach(path => {
      ctx.beginPath();
      path.forEach(([gx, gy], idx) => { const p = gridToIso(gx, gy); idx ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); });
      ctx.stroke();
    });
  } else if (b === 'titan') {
    // Dark liquid-methane hydrocarbon pools with amber rim glow
    [[5, 5, 2.2], [18, 6, 1.9], [6, 18, 2.4], [18, 18, 2.1]].forEach(([gx, gy, r]) => {
      const p = gridToIso(gx, gy);
      ctx.fillStyle = 'rgba(18,14,8,0.68)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, r * 24, r * 12, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(251,191,36,0.34)'; ctx.lineWidth = 2; ctx.stroke();
    });
  } else if (b === 'ceres') {
    // Dark rocky asteroid mineral veins & impact scars
    for (let i = 0; i < 8; i++) {
      const p = gridToIso(3 + (i * 2.9) % 18, 3 + (i * 4.3) % 18);
      ctx.fillStyle = 'rgba(148,163,184,0.16)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 18, 9, 0, 0, Math.PI * 2); ctx.fill();
      glowDot(p.x, p.y, 6, 'rgba(226,232,240,0.28)');
    }
  } else if (b === 'kepler') {
    // Bioluminescent emerald spore rings
    [[4, 6], [19, 5], [5, 19], [19, 18], [12, 3], [12, 21]].forEach(([gx, gy], i) => {
      const p = gridToIso(gx, gy);
      const pul = 0.55 + 0.45 * Math.sin(t * 2.2 + i);
      glowDot(p.x, p.y, 24, `rgba(45,212,191,${0.25 * pul})`);
      ctx.strokeStyle = `rgba(52,211,153,${0.45 * pul})`; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 22, 11, 0, 0, Math.PI * 2); ctx.stroke();
    });
  } else if (b === 'obsidian') {
    // Faceted glowing violet crystal clusters along the outer perimeter
    [[3, 4], [20, 4], [4, 20], [20, 19], [2, 12], [21, 12]].forEach(([gx, gy], i) => {
      const p = gridToIso(gx, gy);
      const pul = 0.6 + 0.4 * Math.sin(t * 2.8 + i);
      glowDot(p.x, p.y - 6, 22, `rgba(192,132,252,${0.32 * pul})`);
      ctx.fillStyle = '#a855f7';
      ctx.beginPath(); ctx.moveTo(p.x - 6, p.y + 2); ctx.lineTo(p.x, p.y - 16); ctx.lineTo(p.x + 6, p.y + 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#e9d5ff';
      ctx.beginPath(); ctx.moveTo(p.x - 2, p.y + 2); ctx.lineTo(p.x, p.y - 16); ctx.lineTo(p.x + 3, p.y + 2); ctx.closePath(); ctx.fill();
    });
  } else if (b === 'valkyrie') {
    // Illuminated metallic megastructure deck conduits
    ctx.strokeStyle = 'rgba(96,165,250,0.28)'; ctx.lineWidth = 1.8;
    for (let i = 4; i <= 20; i += 4) {
      const a = gridToIso(i, 0), z = gridToIso(i, GRID), c = gridToIso(0, i), d = gridToIso(GRID, i);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(z.x, z.y); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke();
    }
  } else if (b === 'citadel') {
    // Pulsing crimson & violet Xylar Homeworld conduits radiating from the Citadel core
    const pul = 0.45 + 0.4 * Math.sin(t * 3.5);
    ctx.strokeStyle = `rgba(244,63,94,${pul})`; ctx.lineWidth = 2.4;
    [[11.5, 0], [11.5, GRID], [0, 11.5], [GRID, 11.5]].forEach(([tx, ty]) => {
      const a = gridToIso(11.5, 11.5), z = gridToIso(tx, ty);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(z.x, z.y); ctx.stroke();
    });
  }
  ctx.restore();
}

function drawGround(planet, eclipse, t) {
  const g1 = planet ? planet.ground1 : (eclipse ? '#151c2f' : '#2d374c');
  const rim = planet ? planet.rim : (eclipse ? '#29395d' : '#4a5a78');
  const left = gridToIso(0, GRID), bot = gridToIso(GRID, GRID), right = gridToIso(GRID, 0);
  ctx.fillStyle = planet ? planet.ground2 : (eclipse ? '#080c17' : '#101622');
  ctx.beginPath(); ctx.moveTo(left.x, left.y); ctx.lineTo(bot.x, bot.y); ctx.lineTo(bot.x, bot.y + 30); ctx.lineTo(left.x, left.y + 30); ctx.closePath(); ctx.fill();
  ctx.fillStyle = eclipse ? '#04060d' : '#090d16';
  ctx.beginPath(); ctx.moveTo(bot.x, bot.y); ctx.lineTo(right.x, right.y); ctx.lineTo(right.x, right.y + 30); ctx.lineTo(bot.x, bot.y + 30); ctx.closePath(); ctx.fill();

  ctx.fillStyle = '#070a12';
  for (let i = 0; i < 8; i++) {
    const q = gridToIso(i * 3 + 1, GRID);
    ctx.beginPath(); ctx.moveTo(q.x - 14, q.y + 30); ctx.lineTo(q.x, q.y + 46 + (i % 3) * 8); ctx.lineTo(q.x + 14, q.y + 30); ctx.fill();
  }
  isoPoly(0, 0, GRID, GRID, g1, rim, 2);

  // Drop-in isometric terrain sprite (cached offscreen, clipped cleanly to the diamond)
  const tileSprite = getTerrainSprite(planet ? planet.id : null);
  if (tileSprite) {
    const top = gridToIso(0, 0);
    ctx.save();
    ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(right.x, right.y); ctx.lineTo(bot.x, bot.y); ctx.lineTo(left.x, left.y); ctx.closePath(); ctx.clip();
    ctx.drawImage(getTiledTerrainCanvas(tileSprite), -(GRID * TILE_W) / 2, 0);
    if (eclipse) { ctx.fillStyle = 'rgba(6,14,34,0.45)'; ctx.fillRect(-(GRID * TILE_W) / 2, 0, GRID * TILE_W, GRID * TILE_H); }
    ctx.restore();
    isoPoly(0, 0, GRID, GRID, null, rim, 2);
  }

  decals.forEach(d => {
    const p = gridToIso(d.gx, d.gy);
    if (d.kind === 'crater') {
      ctx.fillStyle = eclipse ? 'rgba(2,5,14,0.42)' : 'rgba(0,0,0,0.22)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, d.r * 30, d.r * 15, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = eclipse ? 'rgba(96,165,250,0.09)' : 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1.5; ctx.stroke();
    } else {
      ctx.fillStyle = eclipse ? 'rgba(148,163,184,0.04)' : 'rgba(255,255,255,0.055)';
      ctx.beginPath(); ctx.ellipse(p.x, p.y, d.r * 7, d.r * 3.5, 0, 0, 7); ctx.fill();
    }
  });

  drawBiomeFeatures(planet, t);

  const placing = session.placingType || session.movingBuildingId;
  ctx.strokeStyle = placing ? 'rgba(125,211,252,0.22)' : (eclipse ? 'rgba(148,163,184,0.06)' : 'rgba(255,255,255,0.05)');
  ctx.lineWidth = 1;
  for (let i = 0; i <= GRID; i++) {
    const a = gridToIso(i, 0), b = gridToIso(i, GRID), c = gridToIso(0, i), d = gridToIso(GRID, i);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke();
  }
}

function drawCrashDecals() {
  const hq = state.buildings.find(b => b.type === 'hq');
  if (!hq || hq.level !== 1) return;
  const gx = hq.gx, gy = hq.gy;
  ctx.fillStyle = 'rgba(8,10,16,0.58)';
  const a = gridToIso(gx - 8, gy + 0.6), b = gridToIso(gx + 0.5, gy + 0.6), c = gridToIso(gx + 0.5, gy + 2.4), d = gridToIso(gx - 8, gy + 2.0);
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(60,48,40,0.4)';
  for (let i = 0; i < 9; i++) { const p = gridToIso(gx - 8 + i * 0.95, gy + 0.3 + (i % 3) * 0.9); ctx.beginPath(); ctx.ellipse(p.x, p.y, 7, 3.5, 0, 0, 7); ctx.fill(); }
  const cc = gridToIso(gx + 1.6, gy + 1.5);
  const g = ctx.createRadialGradient(cc.x, cc.y, 6, cc.x, cc.y, 120);
  g.addColorStop(0, 'rgba(0,0,0,0.8)'); g.addColorStop(0.6, 'rgba(15,10,8,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cc.x, cc.y, 120, 62, 0, 0, 7); ctx.fill();
}

function drawIsoCircle(cgx, cgy, radiusTiles, fill, stroke, dash = null, lw = 2) {
  ctx.beginPath();
  for (let i = 0; i <= 64; i++) {
    const a = i / 64 * Math.PI * 2, p = gridToIso(cgx + Math.cos(a) * radiusTiles, cgy + Math.sin(a) * radiusTiles);
    i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
  }
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) {
    if (dash) { ctx.setLineDash(dash); ctx.lineDashOffset = -performance.now() * 0.025; }
    ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke();
    if (dash) ctx.setLineDash([]);
  }
}

function drawRangeRing(b) {
  const d = BDEF[b.type];
  if (!d.range) return;
  const s = d.size / 2, cgx = b.gx + s, cgy = b.gy + s;
  drawIsoCircle(cgx, cgy, d.range, 'rgba(56,189,248,0.09)', 'rgba(125,211,252,0.88)', [8, 6], 2);
  const edge = gridToIso(cgx + d.range, cgy);
  ctx.fillStyle = 'rgba(12,20,38,0.88)'; ctx.fillRect(edge.x - 24, edge.y - 9, 48, 16);
  ctx.fillStyle = '#7dd3fc'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(`RNG ${d.range}`, edge.x, edge.y + 2);
}

// ---------------------------------------------------------------------------
// Main render
// ---------------------------------------------------------------------------
export function render(now, scene) {
  const t = now * 0.001;
  const raid = session.raid;
  const def = session.defense;
  const eclipse = session.mode !== 'raid' && isEclipseMode();

  drawBackdrop(t, eclipse);

  ctx.save();
  ctx.translate(view.w / 2 + shake.ox, view.h / 2 + shake.oy); ctx.scale(cam.zoom, cam.zoom); ctx.translate(-cam.x, -cam.y);

  // --- Layer 1: terrain, decals, borders, range ring ---
  drawGround(raid ? raid.planet : null, eclipse, t);
  if (session.mode !== 'raid') drawCrashDecals();
  if (session.mode === 'raid') isoPoly(4, 4, GRID - 8, GRID - 8, 'rgba(244,63,94,0.06)', 'rgba(244,63,94,0.65)', 2);
  if (session.mode === 'defense') {
    const pul = 0.4 + 0.35 * Math.sin(t * 5);
    isoPoly(0.4, 0.4, GRID - 0.8, GRID - 0.8, null, `rgba(192,132,252,${pul})`, 2.2);
  }

  // Placement / move preview
  const ph = session.hoverTile;
  if (session.mode === 'city' && (session.placingType || session.movingBuildingId) && ph) {
    const type = session.placingType || (state.buildings.find(b => b.id === session.movingBuildingId) || {}).type;
    if (type) {
      const s = BDEF[type].size, ok = render.canPlace ? render.canPlace(ph.gx, ph.gy, s, session.movingBuildingId) : true;
      isoPoly(ph.gx, ph.gy, s, s, ok ? 'rgba(52,211,153,0.38)' : 'rgba(244,63,94,0.42)', ok ? '#34d399' : '#f43f5e', 2);
      if (BDEF[type].range) drawIsoCircle(ph.gx + s / 2, ph.gy + s / 2, BDEF[type].range, 'rgba(56,189,248,0.06)', 'rgba(125,211,252,0.5)', [6, 6], 1.5);
    }
  }

  // Range ring for selected defense turret
  if (session.mode === 'city' && session.selectedKind === 'building') {
    const sb = state.buildings.find(b => b.id === session.selectedId);
    if (sb) drawRangeRing(sb);
  }

  // Active Orbital Overdrive aura circle in raid OR home-base defense
  const odHero = raid ? raid.hero : (def ? def.hero : null);
  if (odHero && odHero.hp > 0 && odHero.overdriveTimer > 0) {
    const pul = 0.5 + 0.5 * Math.sin(t * 7);
    drawIsoCircle(odHero.gx, odHero.gy, odHero.odRadius, `rgba(45,212,191,${0.08 + 0.05 * pul})`, `rgba(45,212,191,${0.6 + 0.3 * pul})`, [10, 6], 2.2);
  }

  // --- Layer 2: depth-sorted world ---
  const items = [];
  const bList = raid ? raid.buildings.filter(b => b.hp > 0) : (def ? def.buildings.filter(b => b.hp > 0) : state.buildings);
  bList.forEach(b => items.push({ depth: b.gx + b.gy + BDEF[b.type].size, fn: () => drawBuilding(b, t, bList, eclipse) }));

  if (session.mode === 'city') {
    const suitLvl = (state.hero && state.hero.suitLvl) || 1;
    const padBuilt = hasHeroPad(state);
    state.obstacles.forEach(o => items.push({ depth: o.gx + o.gy + 0.5, fn: () => drawObstacle(o, t, eclipse) }));
    const push = (list, fn) => list.forEach(e => items.push({ depth: e.gx + e.gy, fn: () => fn(e) }));
    push(scene.citizens, e => drawHumanoid(e.gx, e.gy, { col: e.col, phase: e.phase, scale: 0.85, face: e.face, moving: e.moving, kind: 'citizen', t }));
    push(scene.engineers, e => drawHumanoid(e.gx, e.gy, { col: '#f97316', phase: e.phase, scale: 0.95, face: e.face, moving: e.moving, kind: 'engineer', t }));
    push(scene.troops, e => drawHumanoid(e.gx, e.gy, { col: e.col, phase: e.phase, scale: e.scale, flying: e.flying, phaseWalk: e.type === 'phase', face: e.face, moving: e.moving, kind: 'trooper', t }));
    if (scene.commander) {
      items.push({
        depth: scene.commander.gx + scene.commander.gy,
        fn: () => drawHumanoid(scene.commander.gx, scene.commander.gy, {
          col: '#1d4ed8', phase: scene.commander.phase, scale: 1.28, face: scene.commander.face,
          moving: scene.commander.moving, kind: 'commander', suitLvl, hasPad: padBuilt, t
        })
      });
    }
    if (scene.aria) items.push({ depth: scene.aria.gx + scene.aria.gy + 0.2, fn: () => drawAria(scene.aria, t, eclipse) });
  } else if (session.mode === 'defense' && def) {
    state.obstacles.forEach(o => items.push({ depth: o.gx + o.gy + 0.5, fn: () => drawObstacle(o, t, eclipse) }));
    if (def.hero && def.hero.hp > 0) {
      const h = def.hero;
      items.push({
        depth: h.gx + h.gy,
        fn: () => drawHumanoid(h.gx, h.gy, {
          col: h.col, phase: h.phase, scale: 1.42, hpPct: h.hp / h.maxHp,
          shieldPct: h.shieldMax > 0 ? h.shield / h.shieldMax : 0, hitFlash: h.hitFlash || 0,
          face: h.face, kind: 'commander', suitLvl: h.suitLvl || 1, overdrive: h.overdriveTimer > 0, t
        })
      });
    }
    def.aliens.forEach(a => {
      if (a.hp > 0) items.push({ depth: a.gx + a.gy + (a.flying ? 1.5 : 0), fn: () => drawAlienUnit(a, t) });
    });
  } else if (raid) {
    raid.units.forEach(u => {
      if (u.hp > 0) items.push({
        depth: u.gx + u.gy,
        fn: () => drawHumanoid(u.gx, u.gy, {
          col: u.col, phase: u.phase,
          scale: u.isHero ? 1.42 : u.type === 'titan' ? 1.5 : u.type === 'mech' ? 1.25 : 1,
          flying: u.flying, phaseWalk: !!u.phaseWalk, hpPct: u.hp / u.maxHp,
          shieldPct: u.shieldMax > 0 ? u.shield / u.shieldMax : 0, hitFlash: u.hitFlash || 0,
          face: u.face, kind: u.isHero ? 'commander' : 'trooper',
          suitLvl: u.suitLvl || 1, overdrive: u.overdriveTimer > 0, t
        })
      });
    });
  }
  items.sort((a, b) => a.depth - b.depth);
  items.forEach(it => it.fn());

  // --- Layer 3: expanding shockwave rings + projectiles ---
  fx.rings.forEach(r => {
    const a = Math.max(0, r.life / r.max);
    ctx.globalAlpha = a;
    drawIsoCircle(r.gx, r.gy, r.r, null, r.col, null, 3.5 * a + 1);
    ctx.globalAlpha = 1;
  });
  fx.projectiles.forEach(pr => {
    const x = pr.sx + (pr.ex - pr.sx) * pr.t, y = pr.sy + (pr.ey - pr.sy) * pr.t;
    glowDot(x, y, pr.r * 2.4, pr.col, 0.7); ctx.fillStyle = pr.col; ctx.beginPath(); ctx.arc(x, y, pr.r, 0, 7); ctx.fill();
  });

  // --- Layer 4: smoke + sparks ---
  fx.smoke.forEach(s => {
    const a = Math.max(0, s.life / s.max) * 0.38;
    ctx.fillStyle = `rgba(${s.col},${a})`; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7); ctx.fill();
  });
  fx.particles.forEach(pt => {
    ctx.globalAlpha = Math.max(0, pt.life / pt.max);
    ctx.fillStyle = pt.col; ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 7); ctx.fill();
  });
  ctx.globalAlpha = 1;

  // --- Layer 5: pooled floating damage & loot numbers ---
  ctx.textAlign = 'center';
  for (let i = 0; i < MAX_FLOATERS; i++) {
    const f = floaterPool[i];
    if (!f.active) continue;
    const prog = 1 - f.life / f.max;
    const alpha = f.life < 0.35 ? Math.max(0, f.life / 0.35) : 1;
    const pop = prog < 0.14 ? 0.75 + (prog / 0.14) * 0.45 : (f.crit ? 1.15 : 1.0);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(f.x, f.y);
    ctx.scale(pop, pop);
    ctx.font = f.crit ? '900 15px sans-serif' : '800 12.5px sans-serif';
    ctx.fillStyle = 'rgba(0,0,0,0.85)'; ctx.fillText(f.text, 1.2, 1.2);
    ctx.fillStyle = f.col; ctx.fillText(f.text, 0, 0);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  // --- Layer 6: biome atmospheric haze tint & drifting dust / spores / frost ---
  const rp = raid ? raid.planet : null;
  if (rp && rp.haze) {
    ctx.fillStyle = rp.haze;
    ctx.fillRect(0, 0, view.w, view.h);
  }
  const windSpeed = rp && rp.biome === 'mars' ? 54 : rp && rp.biome === 'titan' ? 28 : 14;
  ctx.fillStyle = (rp && rp.dustCol) ? rp.dustCol : (eclipse ? 'rgba(147,197,253,0.4)' : 'rgba(203,213,225,0.36)');
  for (let i = 0; i < dust.length; i++) {
    const d = dust[i];
    const x = ((d.x * view.w + t * windSpeed * d.s - cam.x * 0.08 * d.s) % (view.w + 20) + view.w + 20) % (view.w + 20) - 10;
    const y = ((d.y * view.h + Math.sin(t * 0.45 + d.ph) * 14 + t * 2.5 * d.s) % view.h + view.h) % view.h;
    ctx.globalAlpha = (eclipse ? 0.14 : 0.18) + 0.18 * d.s;
    ctx.beginPath(); ctx.arc(x, y, d.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** city.js installs its placement validator here (avoids a circular import). */
render.canPlace = null;
