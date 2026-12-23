/* ============================================================================
   entities.js — living-city entities and grid pathing:
   citizens, engineer drones, camp troops, Commander Vance and ARIA-7.
   (Alien raiders and the Exo-Suit hero join in later milestones.)
   ============================================================================ */
import { GRID, BDEF, TROOPS } from './config.js';
import { state, session, getPopCap, emit } from './state.js';
import { sparks } from './renderer.js';

/** Everything the renderer needs to draw the living city. */
export const scene = { citizens: [], engineers: [], troops: [], commander: null, aria: null };

// ---------------------------------------------------------------------------
// Grid pathing (A*, 8-directional, no corner cutting)
// ---------------------------------------------------------------------------
function buildBlockedGrid() {
  const g = new Uint8Array(GRID * GRID);
  state.buildings.forEach(b => {
    const s = BDEF[b.type].size;
    for (let x = b.gx; x < b.gx + s; x++) for (let y = b.gy; y < b.gy + s; y++) if (x >= 0 && y >= 0 && x < GRID && y < GRID) g[y * GRID + x] = 1;
  });
  state.obstacles.forEach(o => { if (o.gx >= 0 && o.gy >= 0 && o.gx < GRID && o.gy < GRID) g[o.gy * GRID + o.gx] = 1; });
  return g;
}

/** Nearest unblocked tile to (x,y) by BFS rings. */
function nearestFree(g, x, y) {
  for (let r = 0; r < GRID; r++) {
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < GRID && ny < GRID && !g[ny * GRID + nx]) return [nx, ny];
    }
  }
  return null;
}

/**
 * Find a path in tile-center world coordinates from (sx,sy) to the tile nearest (tx,ty).
 * Returns an array of {gx,gy} waypoints (possibly empty) or null if unreachable.
 */
export function findPath(sx, sy, tx, ty, grid = null) {
  const g = grid || buildBlockedGrid();
  const s = [Math.max(0, Math.min(GRID - 1, Math.floor(sx))), Math.max(0, Math.min(GRID - 1, Math.floor(sy)))];
  g[s[1] * GRID + s[0]] = 0; // an entity may always leave the tile it stands on
  let goal = [Math.max(0, Math.min(GRID - 1, Math.floor(tx))), Math.max(0, Math.min(GRID - 1, Math.floor(ty)))];
  if (g[goal[1] * GRID + goal[0]]) { goal = nearestFree(g, goal[0], goal[1]); if (!goal) return null; }
  if (s[0] === goal[0] && s[1] === goal[1]) return [];

  const key = (x, y) => y * GRID + x;
  const open = [{ x: s[0], y: s[1], f: 0, g: 0 }];
  const came = new Map(), gScore = new Map([[key(s[0], s[1]), 0]]);
  const h = (x, y) => Math.hypot(x - goal[0], y - goal[1]);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  let guard = 0;
  while (open.length && guard++ < 2000) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur.x === goal[0] && cur.y === goal[1]) {
      const path = []; let k = key(cur.x, cur.y);
      while (came.has(k)) { path.push({ gx: (k % GRID) + 0.5, gy: Math.floor(k / GRID) + 0.5 }); k = came.get(k); }
      return path.reverse();
    }
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID || g[key(nx, ny)]) continue;
      if (dx && dy && (g[key(cur.x + dx, cur.y)] || g[key(cur.x, cur.y + dy)])) continue; // no corner cutting
      const ng = cur.g + (dx && dy ? 1.414 : 1);
      if (ng < (gScore.get(key(nx, ny)) ?? Infinity)) {
        gScore.set(key(nx, ny), ng); came.set(key(nx, ny), key(cur.x, cur.y));
        open.push({ x: nx, y: ny, g: ng, f: ng + h(nx, ny) });
      }
    }
  }
  return null;
}

/** Step a walker along its path. Returns true when it has reached the end. */
function walk(w, dt) {
  w.moving = false;
  if (!w.path || !w.path.length) return true;
  const n = w.path[0], dx = n.gx - w.gx, dy = n.gy - w.gy, d = Math.hypot(dx, dy);
  const step = w.speed * dt;
  if (d <= step) { w.gx = n.gx; w.gy = n.gy; w.path.shift(); } else { w.gx += dx / d * step; w.gy += dy / d * step; }
  if (dx - dy !== 0) w.face = (dx - dy) > 0 ? 1 : -1; // iso screen-x direction
  w.moving = true;
  w.phase += dt * 9;
  return !w.path.length;
}

function randomVisitTarget() {
  const pool = state.buildings.filter(b => b.type !== 'wall' && b.buildEnd === 0 && !(b.type === 'hq' && b.level === 1 && Math.random() < 0.5));
  if (!pool.length) return null;
  const b = pool[Math.floor(Math.random() * pool.length)], s = BDEF[b.type].size;
  return { gx: b.gx + s / 2, gy: b.gy + s / 2 };
}

// ---------------------------------------------------------------------------
// Population sync (called regularly; creates/removes entities to match state)
// ---------------------------------------------------------------------------
const CITIZEN_COLS = ['#38bdf8', '#f8fafc', '#fbbf24', '#34d399', '#e879f9'];

export function syncEntities() {
  const hq = state.buildings.find(b => b.type === 'hq');
  const home = hq ? { gx: hq.gx + 3.5, gy: hq.gy + 1.5 } : { gx: 12, gy: 12 };

  // Citizens scale with housing; none until the first Bio-Dome is up.
  const domes = state.buildings.filter(b => b.type === 'biodome' && b.buildEnd === 0);
  const target = domes.length ? Math.min(26, Math.max(3, Math.floor(getPopCap(state) * 0.6))) : 0;
  while (scene.citizens.length < target) {
    const d = domes[Math.floor(Math.random() * domes.length)];
    scene.citizens.push({ gx: d.gx + 0.5, gy: d.gy + 2.5, path: [], wait: Math.random() * 2, speed: 1.1 + Math.random() * 0.6, col: CITIZEN_COLS[Math.floor(Math.random() * CITIZEN_COLS.length)], phase: Math.random() * 6, face: 1, moving: false });
  }
  if (scene.citizens.length > target) scene.citizens.length = target;

  // Camp troops (visible patrol, max 10 per type)
  const camps = state.buildings.filter(b => b.type === 'camp' && b.buildEnd === 0);
  const desired = [];
  if (camps.length) Object.entries(state.army).forEach(([type, cnt]) => { for (let i = 0; i < Math.min(cnt, 10); i++) desired.push(type); });
  if (scene.troops.length !== desired.length || scene.troops.some((u, i) => u.type !== desired[i])) {
    scene.troops = desired.map((type, idx) => {
      const c = camps[idx % camps.length], T = TROOPS[type];
      return { type, campId: c.id, col: T.color, flying: T.flying, scale: type === 'titan' ? 1.4 : type === 'mech' ? 1.2 : 1, gx: c.gx + 0.4 + Math.random() * 1.2, gy: c.gy + 0.4 + Math.random() * 1.2, tx: c.gx + 1, ty: c.gy + 1, wait: Math.random() * 2, phase: Math.random() * 6, face: 1, moving: false };
    });
  }

  // Commander Vance: starts beside the smoking wreck and then patrols.
  if (!scene.commander) {
    scene.commander = { gx: home.gx, gy: home.gy, path: [], wait: 5, speed: 1.7, phase: 0, face: -1, moving: false };
  }
  if (!scene.aria) scene.aria = { gx: home.gx - 0.8, gy: home.gy - 0.6 };
}

export function resetEntities() {
  scene.citizens = []; scene.engineers = []; scene.troops = []; scene.commander = null; scene.aria = null;
}

// ---------------------------------------------------------------------------
// Per-frame simulation
// ---------------------------------------------------------------------------
let syncT = 0;
export function updateEntities(dt, now) {
  syncT -= dt;
  if (syncT <= 0 || !scene.commander) { syncT = 0.5; syncEntities(); }
  const blocked = buildBlockedGrid();

  // --- Citizens walk between city departments ---
  scene.citizens.forEach(c => {
    if (c.wait > 0) {
      c.wait -= dt; c.moving = false;
      if (c.wait <= 0) {
        const dest = randomVisitTarget();
        c.path = dest ? findPath(c.gx, c.gy, dest.gx, dest.gy, blocked.slice()) : null;
        if (!c.path) c.wait = 1 + Math.random() * 2;
      }
      return;
    }
    if (walk(c, dt)) c.wait = 1.5 + Math.random() * 4;
  });

  // --- Camp troops patrol their camp pad ---
  scene.troops.forEach(u => {
    u.phase += dt * 7;
    const camp = state.buildings.find(b => b.id === u.campId);
    if (!camp) return;
    if (u.wait > 0) {
      u.wait -= dt; u.moving = false;
      if (u.wait <= 0) { u.tx = camp.gx + 0.3 + Math.random() * 1.4; u.ty = camp.gy + 0.3 + Math.random() * 1.4; }
      return;
    }
    const dx = u.tx - u.gx, dy = u.ty - u.gy, d = Math.hypot(dx, dy);
    if (d < 0.1) u.wait = 1.2 + Math.random() * 2.5;
    else { u.gx += dx / d * dt; u.gy += dy / d * dt; u.moving = true; u.face = (dx - dy) > 0 ? 1 : -1; }
  });

  updateEngineers(dt, now, blocked);
  updateCommander(dt, now, blocked);

  // ARIA-7 floats after the Commander with a lazy follow
  if (scene.aria && scene.commander) {
    const tx = scene.commander.gx - 0.9, ty = scene.commander.gy - 0.7;
    scene.aria.gx += (tx - scene.aria.gx) * Math.min(1, dt * 1.8);
    scene.aria.gy += (ty - scene.aria.gy) * Math.min(1, dt * 1.8);
  }
}

// Engineers: one per active construction/clear job; they walk there and weld.
function updateEngineers(dt, now, blocked) {
  const tasks = [];
  state.buildings.forEach(b => { if (b.buildEnd > now) tasks.push({ id: 'b' + b.id, gx: b.gx + BDEF[b.type].size / 2, gy: b.gy + BDEF[b.type].size / 2 }); });
  state.obstacles.forEach(o => { if (o.clearEnd > now) tasks.push({ id: 'o' + o.id, gx: o.gx + 0.5, gy: o.gy + 0.5 }); });

  const hq = state.buildings.find(b => b.type === 'hq') || { gx: 10, gy: 10 };
  const bay = state.buildings.find(b => b.type === 'engbay' && b.buildEnd === 0) || hq;
  const spawn = { gx: bay.gx + 1, gy: bay.gy + 2.6 };
  const taskIds = new Set(tasks.map(t => t.id));

  // Release engineers whose job has finished (they return to the bay, then vanish).
  scene.engineers.forEach(e => { if (e.taskId && !taskIds.has(e.taskId)) { e.taskId = null; e.path = null; } });
  // Assign idle jobs to new or free engineers.
  tasks.forEach(t => {
    if (scene.engineers.some(e => e.taskId === t.id)) return;
    let e = scene.engineers.find(x => !x.taskId);
    if (!e) { e = { gx: spawn.gx, gy: spawn.gy, path: null, phase: 0, face: 1, moving: false, sparkT: 0, speed: 2.8 }; scene.engineers.push(e); }
    e.taskId = t.id; e.task = t; e.path = null; e.arrived = false;
  });

  for (let i = scene.engineers.length - 1; i >= 0; i--) {
    const e = scene.engineers[i];
    if (!e.taskId) { // go home and despawn
      if (!e.path) e.path = findPath(e.gx, e.gy, spawn.gx, spawn.gy, blocked.slice()) || [];
      if (walk(e, dt) && Math.hypot(e.gx - spawn.gx, e.gy - spawn.gy) < 2.5) scene.engineers.splice(i, 1);
      continue;
    }
    const t = e.task;
    if (!e.path && !e.arrived) e.path = findPath(e.gx, e.gy, t.gx, t.gy, blocked.slice()) || [];
    if (!e.arrived) { if (walk(e, dt)) e.arrived = true; continue; }
    // Working: weld sparks + tiny hammer bob
    e.moving = false; e.phase += dt * 10;
    e.sparkT -= dt;
    if (e.sparkT <= 0) {
      e.sparkT = 0.16;
      sparks(t.gx, t.gy, 10 + Math.random() * 12, 3, '#fde047');
      if (Math.random() < 0.3) emit('sfx', 'weld');
    }
  }
}

// Commander Vance idles beside the wreck or Hero Pad, then patrols points of interest.
function updateCommander(dt, now, blocked) {
  const c = scene.commander;
  if (!c) return;
  if (session.dialogueOpen) { c.moving = false; return; }
  if (c.wait > 0) {
    c.wait -= dt; c.moving = false;
    if (c.wait <= 0) {
      let dest = null;
      const working = scene.engineers.find(e => e.arrived);
      const pad = state.buildings.find(b => b.type === 'heropad' && b.buildEnd === 0);
      if (working && Math.random() < 0.35) dest = { gx: working.task.gx + 0.8, gy: working.task.gy + 0.8 };
      else if (pad && Math.random() < 0.45) dest = { gx: pad.gx + 1, gy: pad.gy + 2.2 };
      else dest = randomVisitTarget();
      c.path = dest ? findPath(c.gx, c.gy, dest.gx, dest.gy, blocked.slice()) : null;
      if (!c.path) c.wait = 2;
    }
    return;
  }
  if (walk(c, dt)) c.wait = 3 + Math.random() * 5;
}
