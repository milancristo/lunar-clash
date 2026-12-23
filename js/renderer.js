/* ============================================================================
   renderer.js — layered 2.5D isometric Canvas renderer.
   Layers (back to front): starfield -> terrain & decals -> depth-sorted world
   (buildings, obstacles, people) -> projectiles -> particles/smoke -> floaters
   -> ambient dust. Buildings change art by level tier:
     tier 1 (Lv1)   salvaged scrap metal
     tier 2 (Lv2-3) clean white pressurized lunar modules
     tier 3 (Lv4-5) sleek glowing alien-hybrid megastructures
   ============================================================================ */
import { GRID, TILE_W, TILE_H, BDEF, OBSTACLES, tierForLevel } from './config.js';
import { state, session } from './state.js';
import { cam, view, gridToIso } from './isoMath.js';

let canvas, ctx, dpr = 1;

// ---------------------------------------------------------------------------
// Setup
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

function rng(seed) { // mulberry32 — deterministic terrain decals
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

const stars = [], dust = [], decals = [];
function seedAmbient() {
  const r = rng(1234);
  for (let i = 0; i < 140; i++) stars.push({ x: r(), y: r(), r: 0.5 + r() * 1.5, tw: r() * 6 });
  for (let i = 0; i < 45; i++) dust.push({ x: r(), y: r(), s: 0.2 + r() * 0.8, r: 0.6 + r() * 1.4 });
  for (let i = 0; i < 70; i++) decals.push({ gx: r() * GRID, gy: r() * GRID, r: 0.25 + r() * 0.7, kind: r() < 0.35 ? 'crater' : 'rock' });
}

// ---------------------------------------------------------------------------
// FX: particles, smoke, floating text, projectiles (shared with entities/combat/city)
// ---------------------------------------------------------------------------
export const fx = { particles: [], smoke: [], floaters: [], projectiles: [] };
const MAX_PARTICLES = 700;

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
export function floater(gx, gy, text, col = '#fff') {
  const p = gridToIso(gx, gy);
  fx.floaters.push({ x: p.x, y: p.y - 24, text, col, life: 1.3, max: 1.3 });
}
export function addProjectile(pr) { fx.projectiles.push(pr); }

let wreckT = 0, dmgT = 0;
export function updateFx(dt) {
  for (let i = fx.projectiles.length - 1; i >= 0; i--) {
    const p = fx.projectiles[i]; p.t += dt / p.dur;
    if (p.t >= 1) { if (p.onHit) p.onHit(); fx.projectiles.splice(i, 1); }
  }
  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const p = fx.particles[i]; p.vy += (p.g || 0) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.life <= 0) fx.particles.splice(i, 1);
  }
  for (let i = fx.smoke.length - 1; i >= 0; i--) {
    const p = fx.smoke[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.r += dt * 4.2; p.life -= dt;
    if (p.life <= 0) fx.smoke.splice(i, 1);
  }
  for (let i = fx.floaters.length - 1; i >= 0; i--) {
    const f = fx.floaters[i]; f.y -= 26 * dt; f.life -= dt;
    if (f.life <= 0) fx.floaters.splice(i, 1);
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
    const list = session.raid ? session.raid.buildings : (session.mode === 'defense' ? state.buildings : []);
    list.forEach(b => {
      if (b.maxHp && b.hp > 0 && b.hp / b.maxHp < 0.5 && Math.random() < 0.5) {
        const s = BDEF[b.type].size / 2; smokePuff(b.gx + s, b.gy + s, 22, 0.8, '50,50,56');
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Palettes by visual tier
// ---------------------------------------------------------------------------
const PAL = {
  1: { top: '#9a8b7a', left: '#6b5f53', right: '#4a4036', dark: '#2b241f', accent: '#d97706', glow: '#fb923c', trim: '#b45309' },   // salvaged scrap
  2: { top: '#f1f5f9', left: '#cbd5e1', right: '#94a3b8', dark: '#475569', accent: '#38bdf8', glow: '#7dd3fc', trim: '#e2e8f0' },   // clean white modules
  3: { top: '#273449', left: '#141c2e', right: '#0a0f1c', dark: '#05070f', accent: '#22d3ee', glow: '#a78bfa', trim: '#6366f1' }    // alien hybrid
};

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------
function isoPoly(gx, gy, sx, sy, fill, stroke = null, lw = 1) {
  const p1 = gridToIso(gx, gy), p2 = gridToIso(gx + sx, gy), p3 = gridToIso(gx + sx, gy + sy), p4 = gridToIso(gx, gy + sy);
  ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y); ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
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

/** Glowing window grid painted on both visible faces of a box. */
function windows(gx, gy, sx, sy, h, z, rows, cols, col, t, flicker = 0) {
  const p2 = gridToIso(gx + sx, gy), p3 = gridToIso(gx + sx, gy + sy), p4 = gridToIso(gx, gy + sy);
  const faces = [[p4, p3], [p3, p2]];
  faces.forEach(([a, b], fi) => {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const u0 = (c + 0.25) / cols, u1 = (c + 0.75) / cols, v0 = (r + 0.3) / rows, v1 = (r + 0.7) / rows;
      const on = flicker ? (Math.sin(t * 1.3 + r * 3.1 + c * 1.7 + fi * 2) > -flicker) : true;
      if (!on) continue;
      const P = (u, v) => [a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u - z - h * v];
      const q = [P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)];
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]);
      q.slice(1).forEach(pt => ctx.lineTo(pt[0], pt[1])); ctx.closePath(); ctx.fill();
    }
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
  ctx.globalAlpha = a; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
}
function line(x1, y1, x2, y2, col, w = 1) { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

// ---------------------------------------------------------------------------
// Building art (one function per type, driven by palette + level)
// c = { b, pal, tier, lvl, t, cx, cy, s }
// ---------------------------------------------------------------------------
const ART = {};

// --- Command HQ: crashed ship at Lv1, then evolving command structure ---
ART.hq = c => {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  if (b.level === 1) { drawCrashedShip(c); return; }
  if (tier === 2) {
    boxP(gx + 0.1, gy + 0.1, 2.8, 2.8, 14, pal);
    boxP(gx + 0.5, gy + 0.5, 2.0, 2.0, 24, pal, 14);
    boxP(gx + 0.95, gy + 0.95, 1.1, 1.1, 18 + (b.level - 2) * 6, pal, 38);
    windows(gx + 0.5, gy + 0.5, 2.0, 2.0, 24, 14, 2, 4, 'rgba(125,211,252,0.9)', t, 0.6);
    // radar dish
    const top = 56 + (b.level - 2) * 6, a = t * 2;
    line(cx, cy - top, cx, cy - top - 10, '#94a3b8', 2);
    line(cx - Math.cos(a) * 14, cy - top - 10 - Math.sin(a) * 5, cx + Math.cos(a) * 14, cy - top - 10 + Math.sin(a) * 5, '#38bdf8', 3);
    glowDot(cx, cy - top - 10, 6, 'rgba(56,189,248,0.7)');
  } else {
    // Alien-hybrid spire
    boxP(gx + 0.05, gy + 0.05, 2.9, 2.9, 12, pal);
    boxP(gx + 0.4, gy + 0.4, 2.2, 2.2, 18, pal, 12);
    boxP(gx + 0.8, gy + 0.8, 1.4, 1.4, 26, pal, 30);
    boxP(gx + 1.2, gy + 1.2, 0.6, 0.6, 30 + (b.level - 4) * 14, pal, 56);
    windows(gx + 0.8, gy + 0.8, 1.4, 1.4, 26, 30, 2, 3, `rgba(167,139,250,${0.7 + 0.3 * Math.sin(t * 3)})`, t);
    const top = 86 + (b.level - 4) * 14;
    // pulsing energy ring + beam
    const pul = 0.5 + 0.5 * Math.sin(t * 2.2);
    ctx.strokeStyle = `rgba(34,211,238,${0.5 + 0.4 * pul})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(cx, cy - 44, 38 + pul * 3, 17 + pul, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx, cy - top + 8, 14, 6, 0, 0, Math.PI * 2); ctx.stroke();
    glowDot(cx, cy - top, 14 + pul * 4, 'rgba(167,139,250,0.9)');
    if (b.level >= 5) {
      for (let i = 0; i < 3; i++) { const a = t * 1.4 + i * 2.09; glowDot(cx + Math.cos(a) * 34, cy - top + 18 + Math.sin(a) * 12, 5, 'rgba(34,211,238,0.9)'); }
      line(cx, cy - top, cx, cy - top - 60, `rgba(167,139,250,${0.4 + 0.4 * pul})`, 3);
    }
  }
};

/** The Aegis-9 wreck: a tilted, scorched hull on a burned crater with a trailing gouge. */
function drawCrashedShip(c) {
  const { b, pal, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  // tail section (tall, torn), mid fuselage, buried nose
  const hull = { top: '#b8b2a6', left: '#7c766b', right: '#57524a' };
  const burnt = { top: '#4a413a', left: '#2f2924', right: '#1f1b18' };
  // engine nozzles
  box(gx + 0.0, gy + 0.7, 0.5, 0.45, 18, '#2b2b2b', '#1a1a1a', '#101010');
  box(gx + 0.0, gy + 1.9, 0.5, 0.45, 18, '#2b2b2b', '#1a1a1a', '#101010');
  box(gx + 0.4, gy + 0.5, 1.1, 2.0, 34, hull.top, hull.left, hull.right);
  box(gx + 1.5, gy + 0.6, 1.0, 1.8, 26, hull.top, hull.left, hull.right);
  box(gx + 2.5, gy + 0.85, 0.55, 1.3, 13, burnt.top, burnt.left, burnt.right);
  // hull stripes / UNSC marking
  windows(gx + 0.4, gy + 0.5, 1.1, 2.0, 34, 0, 3, 3, 'rgba(250,204,21,0.55)', t, 0.2);
  // torn gash on the right face with glowing embers
  const gp = gridToIso(gx + 2.5, gy + 0.6);
  ctx.fillStyle = '#120d0a'; ctx.beginPath();
  ctx.moveTo(gp.x - 26, gp.y - 8); ctx.lineTo(gp.x - 10, gp.y - 30); ctx.lineTo(gp.x - 2, gp.y - 14); ctx.lineTo(gp.x + 8, gp.y - 22); ctx.lineTo(gp.x + 2, gp.y + 2); ctx.closePath(); ctx.fill();
  glowDot(gp.x - 10, gp.y - 12, 9 + 2 * Math.sin(t * 9), 'rgba(251,146,60,0.9)');
  // broken wing slab + dangling antenna
  box(gx + 0.9, gy + 2.5, 1.5, 0.55, 5, '#9a948a', '#6b665d', '#4c4841', 6);
  line(cx - 30, cy - 40, cx - 44, cy - 62, '#6b665d', 2);
  line(cx - 44, cy - 62, cx - 36, cy - 70, '#6b665d', 2);
  // flickering emergency light (dying beacon)
  const on = Math.sin(t * 5) > 0.2;
  glowDot(cx - 20, cy - 52, on ? 10 : 4, on ? 'rgba(239,68,68,0.95)' : 'rgba(127,29,29,0.5)');
  // fire inside the broken tail
  const f = 6 + Math.sin(t * 17) * 2.5;
  glowDot(cx - 34, cy - 36, 12 + f, 'rgba(249,115,22,0.8)');
}

// --- Bio-Dome ---
ART.biodome = c => {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 7, pal);
  const R = 30 + (b.level - 1) * 1.5, H = 30;
  // interior greenery
  ctx.fillStyle = tier === 3 ? '#14b8a6' : '#10b981';
  ctx.beginPath(); ctx.arc(cx - 9, cy - 16, 8, 0, 7); ctx.arc(cx + 10, cy - 14, 7, 0, 7); ctx.arc(cx, cy - 22, 6, 0, 7); ctx.fill();
  const g = ctx.createRadialGradient(cx - 8, cy - 32, 4, cx, cy - 12, R);
  if (tier === 1) { g.addColorStop(0, 'rgba(120,100,80,0.80)'); g.addColorStop(1, 'rgba(70,58,46,0.75)'); }
  else if (tier === 2) { g.addColorStop(0, 'rgba(224,242,254,0.75)'); g.addColorStop(1, 'rgba(56,189,248,0.30)'); }
  else { g.addColorStop(0, 'rgba(94,234,212,0.55)'); g.addColorStop(1, 'rgba(99,102,241,0.38)'); }
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cx, cy - 8, R, H, 0, Math.PI, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = tier === 1 ? '#a1887f' : tier === 2 ? '#f8fafc' : pal.accent; ctx.lineWidth = tier === 1 ? 2.2 : 1.4;
  ctx.beginPath(); ctx.ellipse(cx, cy - 8, R, H, 0, Math.PI, 0); ctx.stroke();
  // dome ribs (patched scrap panels at tier 1)
  for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.ellipse(cx, cy - 8, R * Math.abs(i) / 3 + 0.01, H, 0, Math.PI, 0); ctx.stroke(); }
  if (tier === 1) { ctx.fillStyle = '#8d6e63'; ctx.fillRect(cx + 6, cy - 30, 12, 9); ctx.fillStyle = '#6d4c41'; ctx.fillRect(cx - 18, cy - 22, 9, 7); }
  if (tier === 3) glowDot(cx, cy - 20, 18 + 3 * Math.sin(t * 2), 'rgba(45,212,191,0.5)');
  if (tier >= 2) windows(gx + 0.15, gy + 0.15, 1.7, 1.7, 7, 0, 1, 4, 'rgba(250,240,180,0.9)', t, 0.3);
};

// --- Engineering Bay ---
ART.engbay = c => {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 16, pal);
  boxP(gx + 0.3, gy + 0.3, 0.8, 0.8, 8, pal, 16);
  // robotic crane arm that swings
  const a = Math.sin(t * 1.5) * 0.6;
  line(cx + 4, cy - 28, cx + 4 + 22 * Math.cos(a), cy - 28 - 16 + 6 * Math.sin(a), tier === 1 ? '#d97706' : pal.accent, 3);
  glowDot(cx + 4 + 22 * Math.cos(a), cy - 44 + 6 * Math.sin(a), 5, pal.glow, 0.8);
  windows(gx + 0.15, gy + 0.15, 1.7, 1.7, 16, 0, 1, 3, tier === 3 ? 'rgba(34,211,238,0.9)' : 'rgba(253,224,71,0.85)', t);
};

// --- Plaza ---
ART.plaza = c => {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.08, gy + 0.08, 1.84, 1.84, 5, pal);
  isoPoly(gx + 0.4, gy + 0.4, 1.2, 1.2, tier === 1 ? '#3b2f25' : 'rgba(14,116,144,0.5)', pal.accent, 1.3);
  const bob = Math.sin(t * 2.5) * 3;
  ctx.fillStyle = `rgba(${tier === 3 ? '167,139,250' : '56,189,248'},${0.6 + 0.25 * Math.sin(t * 3)})`;
  ctx.beginPath(); ctx.arc(cx, cy - 20 + bob, 8 + b.level, 0, 7); ctx.fill();
  glowDot(cx, cy - 20 + bob, 18, tier === 3 ? 'rgba(167,139,250,0.5)' : 'rgba(56,189,248,0.4)');
  if (tier === 1) { line(cx - 8, cy - 8, cx - 8, cy - 18, '#78716c', 2); line(cx + 8, cy - 8, cx + 8, cy - 18, '#78716c', 2); }
};

// --- Regolith Extractor ---
ART.extractor = c => {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.2, gy + 0.2, 1.6, 1.6, 12, pal);
  const pump = Math.sin(t * 5) * 5;
  if (tier === 1) { // rusty derrick
    line(cx - 14, cy - 8, cx, cy - 46, '#92400e', 3); line(cx + 14, cy - 8, cx, cy - 46, '#92400e', 3);
    line(cx - 8, cy - 28, cx + 8, cy - 28, '#92400e', 2);
    box(gx + 0.75, gy + 0.75, 0.5, 0.5, 14 + pump, '#fbbf24', '#d97706', '#b45309', 12);
  } else if (tier === 2) {
    box(gx + 0.6, gy + 0.6, 0.8, 0.8, 28, pal.top, pal.left, pal.right, 12);
    box(gx + 0.78, gy + 0.78, 0.44, 0.44, 12 + pump, '#fbbf24', '#d97706', '#b45309', 40);
    windows(gx + 0.6, gy + 0.6, 0.8, 0.8, 28, 12, 2, 1, 'rgba(251,191,36,0.9)', t);
  } else {
    box(gx + 0.55, gy + 0.55, 0.9, 0.9, 34, pal.top, pal.left, pal.right, 12);
    box(gx + 0.8, gy + 0.8, 0.4, 0.4, 14 + pump, pal.accent, pal.accent, pal.glow, 46);
    glowDot(cx, cy - 56 - pump, 12 + 3 * Math.sin(t * 6), 'rgba(251,191,36,0.9)');
    line(cx, cy - 4, cx, cy - 12, 'rgba(251,191,36,0.9)', 4);
  }
  if (b.level >= 3) box(gx + 1.35, gy + 0.2, 0.35, 0.35, 8 + b.level * 2, pal.top, pal.left, pal.right, 12);
};

// --- Helium-3 Refinery ---
ART.refinery = c => {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 10, pal);
  const pulse = 0.7 + 0.25 * Math.sin(t * 4);
  if (tier === 1) { // rusty barrels
    cyl(cx - 10, cy - 10, 9, 4.5, 22, '#7c2d12', '#9a3412'); cyl(cx + 12, cy - 6, 8, 4, 18, '#78350f', '#92400e');
    ctx.fillStyle = `rgba(192,132,252,${pulse * 0.6})`; ctx.beginPath(); ctx.ellipse(cx - 10, cy - 32, 6, 3, 0, 0, 7); ctx.fill();
  } else if (tier === 2) {
    ctx.fillStyle = '#e2e8f0'; ctx.beginPath(); ctx.ellipse(cx - 8, cy - 24, 14, 16, 0, 0, 7); ctx.fill();
    ctx.fillStyle = `rgba(192,132,252,${pulse})`; ctx.beginPath(); ctx.ellipse(cx - 8, cy - 24, 10, 12, 0, 0, 7); ctx.fill();
    cyl(cx + 14, cy - 8, 7, 3.5, 20, '#cbd5e1', '#f1f5f9');
  } else {
    glowDot(cx, cy - 38, 24, `rgba(192,132,252,${pulse})`);
    ctx.fillStyle = '#c4b5fd'; ctx.beginPath(); ctx.moveTo(cx, cy - 62 + Math.sin(t * 2) * 3); ctx.lineTo(cx + 11, cy - 38); ctx.lineTo(cx, cy - 18); ctx.lineTo(cx - 11, cy - 38); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = pal.accent; ctx.lineWidth = 1.5; ctx.stroke();
  }
};

// --- Vault ---
ART.vault = c => {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 20 + b.level * 2, pal);
  const p3 = gridToIso(gx + 1.85, gy + 1.85), vx = p3.x - 22, vy = p3.y - 14 - b.level;
  ctx.strokeStyle = tier === 3 ? pal.accent : '#334155'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.ellipse(vx, vy, 9, 8, 0, 0, 7); ctx.stroke();
  line(vx - 8, vy, vx + 8, vy, ctx.strokeStyle, 2); line(vx, vy - 7, vx, vy + 7, ctx.strokeStyle, 2);
  if (tier === 1) { ctx.fillStyle = '#44403c'; ctx.fillRect(cx - 4, cy - 30, 14, 6); }
  if (tier === 3) glowDot(vx, vy, 14, 'rgba(34,211,238,0.5)');
};

// --- Solar Array ---
ART.solar = c => {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 6, pal);
  const panel = tier === 1 ? '#334155' : tier === 2 ? '#0369a1' : '#1e1b4b';
  const edge = tier === 1 ? '#a8a29e' : tier === 2 ? '#e0f2fe' : pal.accent;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const px = gx + 0.25 + i * 0.75, py = gy + 0.25 + j * 0.75, z = 10 + (tier === 1 && (i + j) % 2 ? -3 : 0);
    const a = gridToIso(px, py), bq = gridToIso(px + 0.7, py), cc = gridToIso(px + 0.7, py + 0.7), d = gridToIso(px, py + 0.7);
    ctx.fillStyle = panel; ctx.strokeStyle = edge; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(a.x, a.y - z - 6); ctx.lineTo(bq.x, bq.y - z); ctx.lineTo(cc.x, cc.y - z + 4); ctx.lineTo(d.x, d.y - z - 2); ctx.closePath(); ctx.fill(); ctx.stroke();
    if (tier === 3) glowDot((a.x + cc.x) / 2, (a.y + cc.y) / 2 - z, 8, `rgba(34,211,238,${0.35 + 0.25 * Math.sin(t * 2 + i + j)})`);
  }
};

// --- Barracks ---
ART.barracks = c => {
  const { b, pal, tier, t, gx = b.gx, gy = b.gy } = c;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 20, pal);
  boxP(gx + 0.15, gy + 0.15, 0.5, 1.7, 7, pal, 20);
  const p = gridToIso(gx + 1.0, gy + 1.9);
  ctx.fillStyle = pal.dark; ctx.beginPath(); ctx.moveTo(p.x - 12, p.y - 2); ctx.lineTo(p.x + 12, p.y - 12); ctx.lineTo(p.x + 12, p.y - 26); ctx.lineTo(p.x - 12, p.y - 16); ctx.closePath(); ctx.fill();
  ctx.fillStyle = pal.accent; ctx.fillRect(p.x - 12, p.y - 17, 24, 2);
  if (tier === 3) glowDot(p.x, p.y - 14, 14, 'rgba(34,211,238,0.5)');
};

// --- Army Camp ---
ART.camp = c => {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.08, gy + 0.08, 1.84, 1.84, 4, pal);
  isoPoly(gx + 0.22, gy + 0.22, 1.56, 1.56, 'rgba(168,85,247,0.16)', pal.accent, 1.2);
  // flag pole
  line(cx + 24, cy - 2, cx + 24, cy - 34 - b.level * 2, '#cbd5e1', 2);
  ctx.fillStyle = tier === 3 ? '#a78bfa' : '#ef4444';
  const w = Math.sin(t * 4) * 2; ctx.beginPath(); ctx.moveTo(cx + 24, cy - 34 - b.level * 2); ctx.lineTo(cx + 38, cy - 30 + w - b.level * 2); ctx.lineTo(cx + 24, cy - 26 - b.level * 2); ctx.fill();
  if (tier === 1) { ctx.fillStyle = '#a16207'; ctx.beginPath(); ctx.moveTo(cx - 20, cy - 4); ctx.lineTo(cx - 6, cy - 24); ctx.lineTo(cx + 8, cy - 4); ctx.fill(); }
};

// --- Turrets (laser / mortar / railgun) ---
function turret(c, kind) {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  const col = kind === 'laser' ? '#f43f5e' : kind === 'mortar' ? '#fb923c' : '#38bdf8';
  boxP(gx + 0.2, gy + 0.2, 1.6, 1.6, 8, pal);
  boxP(gx + 0.55, gy + 0.55, 0.9, 0.9, 12 + b.level, pal, 8);
  // barrel rotates toward its target (aim set by combat) or sweeps while idle
  const aim = b.aim !== undefined ? b.aim : Math.sin(t * 0.7 + b.id) * 1.2;
  const len = kind === 'railgun' ? 30 : kind === 'mortar' ? 14 : 20;
  const hy = cy - 24 - b.level, ex = cx + Math.cos(aim) * len, ey = hy + Math.sin(aim) * len * 0.5 - (kind === 'mortar' ? 10 : 0);
  ctx.lineCap = 'round';
  line(cx, hy, ex, ey, pal.dark, kind === 'mortar' ? 9 : 5);
  line(cx, hy, ex, ey, tier === 1 ? '#78716c' : tier === 2 ? '#cbd5e1' : pal.accent, kind === 'mortar' ? 5 : 2.5);
  if (kind === 'railgun') line(cx, hy - 4, ex, ey - 4, col, 2);
  ctx.lineCap = 'butt';
  glowDot(ex, ey, 5 + (b.flash > 0 ? 6 : 0), col, tier === 3 ? 1 : 0.7);
  ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx, hy, 4, 0, 7); ctx.fill();
}
ART.laser = c => turret(c, 'laser');
ART.mortar = c => turret(c, 'mortar');
ART.railgun = c => turret(c, 'railgun');

// --- Wall (auto-connecting) ---
ART.wall = (c, all) => {
  const { b, pal, tier, t } = c;
  const h = 14 + b.level * 2;
  boxP(b.gx + 0.15, b.gy + 0.15, 0.7, 0.7, h, pal);
  const hasW = (x, y) => all.some(o => o.type === 'wall' && o.gx === x && o.gy === y && (o.hp === undefined || o.hp > 0));
  if (hasW(b.gx + 1, b.gy)) boxP(b.gx + 0.8, b.gy + 0.3, 0.4, 0.4, h - 3, pal);
  if (hasW(b.gx, b.gy + 1)) boxP(b.gx + 0.3, b.gy + 0.8, 0.4, 0.4, h - 3, pal);
  if (tier === 3) { const p = gridToIso(b.gx + 0.5, b.gy + 0.5); glowDot(p.x, p.y - h - 2, 6, `rgba(34,211,238,${0.5 + 0.3 * Math.sin(t * 3 + b.gx)})`); }
  if (tier === 1) { const p = gridToIso(b.gx + 0.5, b.gy + 0.5); line(p.x - 6, p.y - h + 2, p.x + 6, p.y - h + 6, '#57534e', 1.5); }
};

// --- Research Lab ---
ART.lab = c => {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.15, gy + 0.15, 1.7, 1.7, 22, pal);
  windows(gx + 0.15, gy + 0.15, 1.7, 1.7, 22, 0, 2, 3, tier === 3 ? 'rgba(167,139,250,0.9)' : 'rgba(125,211,252,0.85)', t, 0.5);
  // holo-scanner dish
  const a = t * 1.8;
  line(cx, cy - 22, cx, cy - 34, pal.dark, 2);
  ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.ellipse(cx, cy - 36, 12, 5, a * 0.1, 0, 7); ctx.fill();
  glowDot(cx, cy - 40, 10, pal.glow, 0.6 + 0.3 * Math.sin(t * 3));
};

// --- Starport ---
ART.starport = c => {
  const { b, pal, tier, t, cx, cy } = c, gx = b.gx, gy = b.gy;
  boxP(gx + 0.1, gy + 0.1, 2.8, 2.8, 8, pal);
  isoPoly(gx + 0.5, gy + 0.5, 2.0, 2.0, 'rgba(0,0,0,0.25)', pal.accent, 1.5);
  const rcol = tier === 1 ? '#a8a29e' : tier === 2 ? '#f8fafc' : '#312e81';
  // docked rocket; sleeker + longer at higher tiers
  const H = 44 + b.level * 5, W = tier === 3 ? 8 : 11;
  ctx.fillStyle = rcol; ctx.beginPath(); ctx.moveTo(cx, cy - 8 - H); ctx.quadraticCurveTo(cx + W + 2, cy - 22, cx + W, cy - 10); ctx.lineTo(cx - W, cy - 10); ctx.quadraticCurveTo(cx - W - 2, cy - 22, cx, cy - 8 - H); ctx.fill();
  ctx.fillStyle = pal.accent; ctx.beginPath(); ctx.arc(cx, cy - 8 - H * 0.55, 4, 0, 7); ctx.fill();
  ctx.fillStyle = tier === 1 ? '#78716c' : pal.accent; ctx.beginPath(); ctx.moveTo(cx - W, cy - 10); ctx.lineTo(cx - W - 9, cy - 3); ctx.lineTo(cx - W, cy - 20); ctx.fill();
  ctx.beginPath(); ctx.moveTo(cx + W, cy - 10); ctx.lineTo(cx + W + 9, cy - 3); ctx.lineTo(cx + W, cy - 20); ctx.fill();
  if (tier === 3) glowDot(cx, cy - 8, 16 + 3 * Math.sin(t * 5), 'rgba(167,139,250,0.7)');
  if (tier === 1) { line(cx + 20, cy - 4, cx + 20, cy - 40, '#78716c', 2); line(cx + 20, cy - 40, cx + 10, cy - 40, '#78716c', 2); }
};

// ---------------------------------------------------------------------------
// Building draw dispatcher (footprint, art, construction scaffold, overlays)
// ---------------------------------------------------------------------------
function drawBuilding(b, t, all) {
  const d = BDEF[b.type], s = d.size;
  const center = gridToIso(b.gx + s / 2, b.gy + s / 2);
  const isSel = session.mode === 'city' && session.selectedKind === 'building' && session.selectedId === b.id;
  const now = Date.now();
  const underConstruction = b.buildEnd > now;
  const tier = tierForLevel(b.level), pal = PAL[tier];
  const c = { b, pal, tier, lvl: b.level, t, cx: center.x, cy: center.y, s };

  // footprint
  if (!(b.type === 'hq' && b.level === 1)) {
    isoPoly(b.gx, b.gy, s, s, isSel ? 'rgba(56,189,248,0.28)' : 'rgba(0,0,0,0.3)', isSel ? '#38bdf8' : 'rgba(255,255,255,0.08)', isSel ? 2 : 1);
  } else if (isSel) isoPoly(b.gx, b.gy, s, s, 'rgba(56,189,248,0.2)', '#38bdf8', 2);

  // construction: dimmed art + scaffolding
  if (underConstruction) {
    ctx.globalAlpha = 0.4; (ART[b.type] || ART.hq)(c, all); ctx.globalAlpha = 1;
    drawScaffold(b, s, t);
    const rem = Math.ceil((b.buildEnd - now) / 1000);
    ctx.fillStyle = 'rgba(15,23,42,0.85)'; ctx.fillRect(center.x - 20, center.y - 56, 40, 14);
    ctx.fillStyle = '#fbbf24'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`🛠 ${rem}s`, center.x, center.y - 46);
  } else {
    (ART[b.type] || ART.hq)(c, all);
    if (b.type !== 'wall') {
      ctx.fillStyle = 'rgba(15,23,42,0.85)'; ctx.fillRect(center.x - 13, center.y + 5, 26, 13);
      ctx.fillStyle = tier === 3 ? '#67e8f9' : '#fff'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(`L${b.level}`, center.x, center.y + 15);
    }
  }

  // floating collect bubble
  if (session.mode === 'city' && !underConstruction && (b.type === 'extractor' || b.type === 'refinery') && b.stored >= 12) {
    const bob = Math.sin(t * 4.5 + b.id) * 4, isReg = b.type === 'extractor';
    const top = 74 + (tier === 1 ? 0 : 6);
    ctx.fillStyle = isReg ? '#fbbf24' : '#c084fc';
    ctx.beginPath(); ctx.arc(center.x, center.y - top + bob, 11, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(isReg ? '⛏' : '⚗', center.x, center.y - top + 4 + bob);
  }

  // HP bar (raid / defense)
  if (b.maxHp && b.hp < b.maxHp) {
    const bw = 34, pct = Math.max(0, b.hp / b.maxHp);
    ctx.fillStyle = 'rgba(0,0,0,0.75)'; ctx.fillRect(center.x - bw / 2, center.y - 60, bw, 5);
    ctx.fillStyle = pct > 0.5 ? '#34d399' : pct > 0.25 ? '#fbbf24' : '#f43f5e';
    ctx.fillRect(center.x - bw / 2, center.y - 60, bw * pct, 5);
  }
}

function drawScaffold(b, s, t) {
  const p = [gridToIso(b.gx, b.gy), gridToIso(b.gx + s, b.gy), gridToIso(b.gx + s, b.gy + s), gridToIso(b.gx, b.gy + s)];
  const H = 26 + s * 8;
  ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 2;
  p.forEach(q => line(q.x, q.y, q.x, q.y - H, '#fbbf24', 2));
  for (let lvl = 1; lvl <= 2; lvl++) {
    const y = -H * lvl / 2.2;
    ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y + y); ctx.lineTo(p[1].x, p[1].y + y); ctx.lineTo(p[2].x, p[2].y + y); ctx.lineTo(p[3].x, p[3].y + y); ctx.closePath(); ctx.stroke();
  }
  // diagonal braces
  line(p[3].x, p[3].y, p[2].x, p[2].y - H, 'rgba(251,191,36,0.7)', 1.5);
  line(p[2].x, p[2].y, p[1].x, p[1].y - H, 'rgba(251,191,36,0.7)', 1.5);
  // hazard flash
  glowDot(p[0].x, p[0].y - H, 6, 'rgba(251,146,60,0.9)', 0.5 + 0.5 * Math.sin(t * 8));
}

// ---------------------------------------------------------------------------
// Obstacles: wreckage, boulders, craters, alien relics
// ---------------------------------------------------------------------------
function drawObstacle(o, t) {
  const p = gridToIso(o.gx + 0.5, o.gy + 0.5);
  const sel = session.selectedKind === 'obstacle' && session.selectedId === o.id;
  if (sel) isoPoly(o.gx, o.gy, 1, 1, 'rgba(56,189,248,0.28)', '#38bdf8', 2);
  const clearing = o.clearEnd > Date.now();
  if (clearing) ctx.globalAlpha = 0.55;
  if (o.kind === 'boulder') {
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 14, 7, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#5b6678'; ctx.beginPath(); ctx.moveTo(p.x - 13, p.y); ctx.lineTo(p.x - 8, p.y - 14); ctx.lineTo(p.x + 3, p.y - 17); ctx.lineTo(p.x + 13, p.y - 6); ctx.lineTo(p.x + 9, p.y + 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8b97aa'; ctx.beginPath(); ctx.moveTo(p.x - 8, p.y - 14); ctx.lineTo(p.x + 3, p.y - 17); ctx.lineTo(p.x + 1, p.y - 8); ctx.lineTo(p.x - 9, p.y - 5); ctx.closePath(); ctx.fill();
  } else if (o.kind === 'crater') {
    ctx.fillStyle = '#0b1220'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 17, 8.5, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#586478'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#1a2335'; ctx.beginPath(); ctx.ellipse(p.x + 2, p.y + 1.5, 9, 4, 0, 0, 7); ctx.fill();
  } else if (o.kind === 'wreck') {
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 17, 8, 0, 0, 7); ctx.fill();
    // twisted hull plates
    ctx.fillStyle = '#8a8478'; ctx.beginPath(); ctx.moveTo(p.x - 15, p.y); ctx.lineTo(p.x - 6, p.y - 16); ctx.lineTo(p.x + 4, p.y - 6); ctx.lineTo(p.x - 2, p.y + 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5c574e'; ctx.beginPath(); ctx.moveTo(p.x + 2, p.y + 3); ctx.lineTo(p.x + 8, p.y - 13); ctx.lineTo(p.x + 17, p.y - 2); ctx.lineTo(p.x + 11, p.y + 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c2410c'; ctx.fillRect(p.x - 4, p.y - 4, 6, 3); // rusted strip
    line(p.x - 6, p.y - 16, p.x - 10, p.y - 24, '#6b665d', 2);       // bent strut
    const f = 0.5 + 0.5 * Math.sin(t * 11 + o.id);                    // flickering ember
    glowDot(p.x + 6, p.y - 8, 6 + f * 3, 'rgba(249,115,22,0.8)', 0.6 + f * 0.3);
  } else if (o.kind === 'relic') {
    const pul = 0.5 + 0.5 * Math.sin(t * 2.4 + o.id);
    glowDot(p.x, p.y - 8, 28 + pul * 6, 'rgba(45,212,191,0.45)', 0.5 + pul * 0.4);
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 13, 6, 0, 0, 7); ctx.fill();
    // crystal spikes
    const spikes = [[-8, 4, -3, -20, 3], [0, 6, 1, -30, 4], [8, 4, 4, -16, 3]];
    spikes.forEach(([bx, by, tx, ty, w], i) => {
      ctx.fillStyle = i === 1 ? '#5eead4' : '#2dd4bf'; ctx.beginPath(); ctx.moveTo(p.x + bx - w, p.y + by); ctx.lineTo(p.x + tx, p.y + ty); ctx.lineTo(p.x + bx + w, p.y + by); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.moveTo(p.x + bx - w, p.y + by); ctx.lineTo(p.x + tx, p.y + ty); ctx.lineTo(p.x + bx, p.y + by); ctx.closePath(); ctx.fill();
    });
    for (let i = 0; i < 3; i++) { // drifting motes
      const a = t * 0.9 + i * 2.1 + o.id, r = 10 + i * 3;
      glowDot(p.x + Math.cos(a) * r, p.y - 16 - ((t * 14 + i * 9) % 26), 3, '#99f6e4', 0.8);
    }
  }
  ctx.globalAlpha = 1;
  if (clearing) { // engineers' clearing timer
    const rem = Math.ceil((o.clearEnd - Date.now()) / 1000);
    ctx.fillStyle = '#fbbf24'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`🛠 ${rem}s`, p.x, p.y - 30);
  }
}

// ---------------------------------------------------------------------------
// People & units (humanoid sprite with walk cycle, role-based styling)
// ---------------------------------------------------------------------------
/** o: {col, phase, scale, flying, hpPct, kind, face, moving} */
export function drawHumanoid(gx, gy, o) {
  const p = gridToIso(gx, gy), s = o.scale || 1, kind = o.kind || 'citizen';
  const hover = o.flying ? Math.sin(o.phase) * 3 + 13 : 0;
  const stepA = o.moving === false ? 0 : Math.sin(o.phase), face = o.face || 1;
  ctx.fillStyle = 'rgba(0,0,0,0.42)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 5 * s, 2.4 * s, 0, 0, 7); ctx.fill();
  const y = p.y - hover;
  if (o.flying) { // hover-drone body
    ctx.fillStyle = o.col; ctx.beginPath(); ctx.ellipse(p.x, y - 6 * s, 6 * s, 3.4 * s, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#e2e8f0'; ctx.beginPath(); ctx.ellipse(p.x, y - 8 * s, 3.4 * s, 2 * s, 0, 0, 7); ctx.fill();
    glowDot(p.x, y - 3 * s, 6 * s, 'rgba(125,211,252,0.7)');
  } else {
    // legs
    ctx.strokeStyle = kind === 'commander' ? '#1e3a8a' : '#334155'; ctx.lineWidth = 2 * s; ctx.lineCap = 'round';
    line(p.x - 1.5 * s, y - 5 * s, p.x - 1.5 * s + stepA * 2.2 * s, y, ctx.strokeStyle, 2 * s);
    line(p.x + 1.5 * s, y - 5 * s, p.x + 1.5 * s - stepA * 2.2 * s, y, ctx.strokeStyle, 2 * s);
    ctx.lineCap = 'butt';
    // torso
    ctx.fillStyle = o.col; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(p.x - 3.6 * s, y - 12 * s, 7.2 * s, 8 * s, 2 * s) : ctx.rect(p.x - 3.6 * s, y - 12 * s, 7.2 * s, 8 * s); ctx.fill();
    // helmet + visor
    ctx.fillStyle = kind === 'engineer' ? '#fbbf24' : '#f8fafc'; ctx.beginPath(); ctx.arc(p.x, y - 15 * s, 3.4 * s, 0, 7); ctx.fill();
    ctx.fillStyle = kind === 'commander' ? '#38bdf8' : '#0f172a'; ctx.beginPath(); ctx.ellipse(p.x + face * 1.2 * s, y - 15 * s, 2 * s, 1.5 * s, 0, 0, 7); ctx.fill();
    if (kind === 'commander') { // gold shoulder pads + short cape
      ctx.fillStyle = '#fbbf24'; ctx.fillRect(p.x - 5 * s, y - 12.5 * s, 2.4 * s, 2.4 * s); ctx.fillRect(p.x + 2.6 * s, y - 12.5 * s, 2.4 * s, 2.4 * s);
      ctx.fillStyle = 'rgba(190,18,60,0.85)'; ctx.beginPath(); ctx.moveTo(p.x - face * 3 * s, y - 11 * s); ctx.lineTo(p.x - face * 7 * s, y - 3 * s + stepA); ctx.lineTo(p.x - face * 2 * s, y - 4 * s); ctx.fill();
    }
    if (kind === 'engineer') { ctx.fillStyle = '#f97316'; ctx.fillRect(p.x - 4 * s, y - 10 * s, 8 * s, 1.6 * s); }
  }
  if (o.hpPct !== undefined && o.hpPct !== null && o.hpPct < 1) {
    ctx.fillStyle = 'rgba(0,0,0,0.7)'; ctx.fillRect(p.x - 10, y - 24 * s, 20, 3);
    ctx.fillStyle = '#34d399'; ctx.fillRect(p.x - 10, y - 24 * s, 20 * Math.max(0, o.hpPct), 3);
  }
}

/** ARIA-7: damaged holographic companion drone hovering near the Commander. */
function drawAria(a, t) {
  const p = gridToIso(a.gx, a.gy), hy = p.y - 30 + Math.sin(t * 2.4) * 3;
  const glitch = Math.sin(t * 13) > 0.93;
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 5, 2.2, 0, 0, 7); ctx.fill();
  // holo cone
  const g = ctx.createLinearGradient(p.x, hy, p.x, p.y);
  g.addColorStop(0, 'rgba(56,189,248,0.35)'); g.addColorStop(1, 'rgba(56,189,248,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(p.x - 2, hy + 4); ctx.lineTo(p.x + 2, hy + 4); ctx.lineTo(p.x + 9, p.y); ctx.lineTo(p.x - 9, p.y); ctx.fill();
  ctx.fillStyle = '#1e293b'; ctx.beginPath(); ctx.arc(p.x, hy, 6.5, 0, 7); ctx.fill();
  ctx.strokeStyle = glitch ? '#f43f5e' : '#38bdf8'; ctx.lineWidth = 1.5; ctx.stroke();
  glowDot(p.x, hy, 5, glitch ? 'rgba(244,63,94,1)' : 'rgba(125,211,252,1)');
  line(p.x + 4, hy - 5, p.x + 8, hy - 11, '#64748b', 1.2); // bent antenna
  if (!glitch && Math.sin(t * 3) > 0.7) { glowDot(p.x - 6, hy - 6, 2, '#fde047'); } // spark from damage
}

// ---------------------------------------------------------------------------
// Terrain
// ---------------------------------------------------------------------------
function drawGround(planet) {
  const g1 = planet ? planet.ground1 : '#2a3345', rim = planet ? planet.rim : '#43516d';
  const left = gridToIso(0, GRID), bot = gridToIso(GRID, GRID), right = gridToIso(GRID, 0);
  // cliff thickness
  ctx.fillStyle = '#10151f'; ctx.beginPath(); ctx.moveTo(left.x, left.y); ctx.lineTo(bot.x, bot.y); ctx.lineTo(bot.x, bot.y + 30); ctx.lineTo(left.x, left.y + 30); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#090c14'; ctx.beginPath(); ctx.moveTo(bot.x, bot.y); ctx.lineTo(right.x, right.y); ctx.lineTo(right.x, right.y + 30); ctx.lineTo(bot.x, bot.y + 30); ctx.closePath(); ctx.fill();
  // jagged underside rocks
  ctx.fillStyle = '#0b0f19';
  for (let i = 0; i < 8; i++) { const q = gridToIso(i * 3 + 1, GRID); ctx.beginPath(); ctx.moveTo(q.x - 14, q.y + 30); ctx.lineTo(q.x, q.y + 46 + (i % 3) * 8); ctx.lineTo(q.x + 14, q.y + 30); ctx.fill(); }
  isoPoly(0, 0, GRID, GRID, g1, rim, 2);
  // pre-seeded craters / rocks
  decals.forEach(d => {
    const p = gridToIso(d.gx, d.gy);
    if (d.kind === 'crater') {
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, d.r * 30, d.r * 15, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.07)'; ctx.lineWidth = 1.5; ctx.stroke();
    } else { ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, d.r * 7, d.r * 3.5, 0, 0, 7); ctx.fill(); }
  });
  // grid lines (stronger while placing)
  const placing = session.placingType || session.movingBuildingId;
  ctx.strokeStyle = placing ? 'rgba(125,211,252,0.18)' : 'rgba(255,255,255,0.045)'; ctx.lineWidth = 1;
  for (let i = 0; i <= GRID; i++) {
    const a = gridToIso(i, 0), b = gridToIso(i, GRID), c = gridToIso(0, i), d = gridToIso(GRID, i);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke();
  }
}

/** Scorched crater and long furrow gouged by the crash, drawn under the wreck. */
function drawCrashDecals() {
  const hq = state.buildings.find(b => b.type === 'hq');
  if (!hq || hq.level !== 1) return;
  const gx = hq.gx, gy = hq.gy;
  // furrow trailing off to the up-left
  ctx.fillStyle = 'rgba(8,10,16,0.55)';
  const a = gridToIso(gx - 8, gy + 0.6), b = gridToIso(gx + 0.5, gy + 0.6), c = gridToIso(gx + 0.5, gy + 2.4), d = gridToIso(gx - 8, gy + 2.0);
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(60,48,40,0.4)';
  for (let i = 0; i < 9; i++) { const p = gridToIso(gx - 8 + i * 0.95, gy + 0.3 + (i % 3) * 0.9); ctx.beginPath(); ctx.ellipse(p.x, p.y, 7, 3.5, 0, 0, 7); ctx.fill(); } // flung debris
  // scorch bowl
  const cc = gridToIso(gx + 1.6, gy + 1.5);
  const g = ctx.createRadialGradient(cc.x, cc.y, 6, cc.x, cc.y, 120);
  g.addColorStop(0, 'rgba(0,0,0,0.8)'); g.addColorStop(0.6, 'rgba(15,10,8,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(cc.x, cc.y, 120, 62, 0, 0, 7); ctx.fill();
}

function drawRangeRing(b) {
  const d = BDEF[b.type];
  if (!d.range) return;
  const s = d.size / 2, cgx = b.gx + s, cgy = b.gy + s;
  ctx.beginPath();
  for (let i = 0; i <= 64; i++) {
    const a = i / 64 * Math.PI * 2, p = gridToIso(cgx + Math.cos(a) * d.range, cgy + Math.sin(a) * d.range);
    i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y);
  }
  ctx.fillStyle = 'rgba(56,189,248,0.07)'; ctx.fill();
  ctx.setLineDash([8, 6]); ctx.lineDashOffset = -performance.now() * 0.02;
  ctx.strokeStyle = 'rgba(125,211,252,0.8)'; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
}

// ---------------------------------------------------------------------------
// Main render
// scene = { citizens, engineers, troops, commander, aria, extra }
// ---------------------------------------------------------------------------
export function render(now, scene) {
  const t = now * 0.001;
  const raid = session.raid;
  ctx.fillStyle = '#04060d'; ctx.fillRect(0, 0, view.w, view.h);

  // --- Layer 0: space backdrop ---
  const neb = ctx.createRadialGradient(view.w * 0.8, view.h * 0.15, 10, view.w * 0.8, view.h * 0.15, view.w * 0.6);
  neb.addColorStop(0, 'rgba(76,29,149,0.22)'); neb.addColorStop(1, 'rgba(4,6,13,0)');
  ctx.fillStyle = neb; ctx.fillRect(0, 0, view.w, view.h);
  stars.forEach(s => {
    ctx.fillStyle = `rgba(226,232,240,${0.25 + 0.65 * Math.abs(Math.sin(t * 0.8 + s.tw))})`;
    ctx.beginPath(); ctx.arc(s.x * view.w, s.y * view.h, s.r, 0, 7); ctx.fill();
  });

  ctx.save();
  ctx.translate(view.w / 2, view.h / 2); ctx.scale(cam.zoom, cam.zoom); ctx.translate(-cam.x, -cam.y);

  // --- Layer 1: terrain, decals ---
  drawGround(raid ? raid.planet : null);
  if (session.mode !== 'raid') drawCrashDecals();
  if (session.mode === 'raid') isoPoly(4, 4, GRID - 8, GRID - 8, 'rgba(244,63,94,0.06)', 'rgba(244,63,94,0.65)', 2);

  // --- Placement preview ---
  const ph = session.hoverTile;
  if (session.mode === 'city' && (session.placingType || session.movingBuildingId) && ph) {
    const type = session.placingType || (state.buildings.find(b => b.id === session.movingBuildingId) || {}).type;
    if (type) {
      const s = BDEF[type].size, ok = render.canPlace ? render.canPlace(ph.gx, ph.gy, s, session.movingBuildingId) : true;
      isoPoly(ph.gx, ph.gy, s, s, ok ? 'rgba(52,211,153,0.38)' : 'rgba(244,63,94,0.42)', ok ? '#34d399' : '#f43f5e', 2);
    }
  }

  // Range ring for selected defense
  if (session.mode === 'city' && session.selectedKind === 'building') {
    const sb = state.buildings.find(b => b.id === session.selectedId);
    if (sb) drawRangeRing(sb);
  }

  // --- Layer 2: depth-sorted world (painter's algorithm) ---
  const items = [];
  const bList = raid ? raid.buildings.filter(b => b.hp > 0) : state.buildings;
  bList.forEach(b => items.push({ depth: b.gx + b.gy + BDEF[b.type].size, fn: () => drawBuilding(b, t, bList) }));
  if (session.mode !== 'raid') {
    state.obstacles.forEach(o => items.push({ depth: o.gx + o.gy + 0.5, fn: () => drawObstacle(o, t) }));
    const push = (list, fn) => list.forEach(e => items.push({ depth: e.gx + e.gy, fn: () => fn(e) }));
    push(scene.citizens, e => drawHumanoid(e.gx, e.gy, { col: e.col, phase: e.phase, scale: 0.85, face: e.face, moving: e.moving, kind: 'citizen' }));
    push(scene.engineers, e => drawHumanoid(e.gx, e.gy, { col: '#f97316', phase: e.phase, scale: 0.95, face: e.face, moving: e.moving, kind: 'engineer' }));
    push(scene.troops, e => drawHumanoid(e.gx, e.gy, { col: e.col, phase: e.phase, scale: e.scale, flying: e.flying, face: e.face, moving: e.moving, kind: 'trooper' }));
    if (scene.commander) items.push({ depth: scene.commander.gx + scene.commander.gy, fn: () => drawHumanoid(scene.commander.gx, scene.commander.gy, { col: '#1d4ed8', phase: scene.commander.phase, scale: 1.25, face: scene.commander.face, moving: scene.commander.moving, kind: 'commander' }) });
    if (scene.aria) items.push({ depth: scene.aria.gx + scene.aria.gy + 0.2, fn: () => drawAria(scene.aria, t) });
  }
  if (raid) raid.units.forEach(u => { if (u.hp > 0) items.push({ depth: u.gx + u.gy, fn: () => drawHumanoid(u.gx, u.gy, { col: u.col, phase: u.phase, scale: u.type === 'titan' ? 1.5 : u.type === 'mech' ? 1.25 : 1, flying: u.flying, hpPct: u.hp / u.maxHp, face: u.face, kind: 'trooper' }) }); });
  items.sort((a, b) => a.depth - b.depth);
  items.forEach(it => it.fn());

  // --- Layer 3: projectiles ---
  fx.projectiles.forEach(pr => {
    const x = pr.sx + (pr.ex - pr.sx) * pr.t, y = pr.sy + (pr.ey - pr.sy) * pr.t;
    glowDot(x, y, pr.r * 2.2, pr.col, 0.6); ctx.fillStyle = pr.col; ctx.beginPath(); ctx.arc(x, y, pr.r, 0, 7); ctx.fill();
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
  // --- Layer 5: floating text ---
  ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
  fx.floaters.forEach(f => { ctx.globalAlpha = Math.max(0, f.life / f.max); ctx.fillStyle = '#000'; ctx.fillText(f.text, f.x + 1, f.y + 1); ctx.fillStyle = f.col; ctx.fillText(f.text, f.x, f.y); });
  ctx.globalAlpha = 1;
  ctx.restore();

  // --- Layer 6: drifting lunar dust (screen space) ---
  ctx.fillStyle = 'rgba(203,213,225,0.35)';
  dust.forEach(d => {
    const x = ((d.x * view.w + t * 12 * d.s) % (view.w + 20)), y = (d.y * view.h + Math.sin(t * 0.4 + d.x * 9) * 12 + t * 2 * d.s) % view.h;
    ctx.globalAlpha = 0.18 + 0.2 * d.s; ctx.beginPath(); ctx.arc(x, y, d.r, 0, 7); ctx.fill();
  });
  ctx.globalAlpha = 1;
}
/** city.js installs its placement validator here (avoids a circular import). */
render.canPlace = null;
