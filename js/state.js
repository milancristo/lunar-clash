/* ============================================================================
   state.js — game state, event bus, derived stats, versioned auto-save,
   and Save Export / Import codes.
   ============================================================================ */
import { BDEF, TROOPS, HERO_SUIT, SAVE_KEY, SAVE_VERSION, LEGACY_SAVE_KEYS } from './config.js';

// ---------- Tiny event bus (decouples logic modules from the DOM/UI) ----------
const listeners = {};
export function on(evt, fn) { (listeners[evt] ||= []).push(fn); }
export function emit(evt, ...args) { (listeners[evt] || []).forEach(fn => { try { fn(...args); } catch (e) { console.error(`[bus:${evt}]`, e); } }); }
/** Show a toast message (UI listens on the bus). */
export function notify(msg, color = 'var(--gem)') { emit('toast', msg, color); }

// ---------- Persistent game state (mutated in place so every module shares it) ----------
export const state = {};

/** Non-persistent runtime/session values (selection, mode, placement...). */
export const session = {
  mode: 'city',            // 'city' | 'raid' | 'defense'
  selectedId: null,
  selectedKind: null,      // 'building' | 'obstacle'
  placingType: null,
  movingBuildingId: null,
  hoverTile: null,
  raid: null,              // active offensive raid (combat.js)
  defense: null,           // active home-base alien defense wave (combat.js)
  dialogueOpen: false,
  started: false           // false until the player passes the title screen
};

export function createDefaultState() {
  return {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    reg: 500, hel: 300, xeno: 0,
    xp: 0, level: 1, nextId: 100,
    story: { introSeen: false, objIdx: 0, seen: {}, logs: 0, taunts: 0 },
    hero: { suitLvl: 1 },
    defense: { threat: 0, wave: 0, wins: 0, shieldUntil: 0 },
    alienTech: { shields: 0, phaseTroopers: 0, capacitor: 0, siphon: 0 },
    army: { marine: 4, drone: 0, mech: 0, titan: 0, phase: 0 },
    troopLvl: { marine: 1, drone: 1, mech: 1, titan: 1, phase: 1 },
    planets: {},
    warp: { tier: 1, highest: 0, clears: 0 },
    pvp: { wins: 0, attempts: 0 },
    commanderName: '',
    tributeReg: 0, tributeHel: 0, tributeXeno: 0,
    settings: { muted: false, lighting: 'day', reducedMotion: false },
    // Milestone 1 start: only the crashed Aegis-9 hull (Command HQ Lv.1) stands.
    buildings: [
      { id: 1, type: 'hq', gx: 10, gy: 10, level: 1, stored: 0, buildEnd: 0 }
    ],
    // Crash wreckage, boulders, craters and buried Alien Relics scattered around the crater.
    obstacles: [
      { id: 50, kind: 'wreck',   gx: 7,  gy: 9,  clearEnd: 0 },
      { id: 51, kind: 'wreck',   gx: 14, gy: 13, clearEnd: 0 },
      { id: 52, kind: 'wreck',   gx: 8,  gy: 14, clearEnd: 0 },
      { id: 53, kind: 'wreck',   gx: 14, gy: 8,  clearEnd: 0 },
      { id: 54, kind: 'wreck',   gx: 6,  gy: 12, clearEnd: 0 },
      { id: 55, kind: 'wreck',   gx: 12, gy: 15, clearEnd: 0 },
      { id: 56, kind: 'relic',   gx: 4,  gy: 5,  clearEnd: 0 },
      { id: 57, kind: 'relic',   gx: 19, gy: 6,  clearEnd: 0 },
      { id: 58, kind: 'relic',   gx: 5,  gy: 18, clearEnd: 0 },
      { id: 59, kind: 'relic',   gx: 18, gy: 18, clearEnd: 0 },
      { id: 60, kind: 'boulder', gx: 3,  gy: 10, clearEnd: 0 },
      { id: 61, kind: 'boulder', gx: 20, gy: 11, clearEnd: 0 },
      { id: 62, kind: 'boulder', gx: 11, gy: 3,  clearEnd: 0 },
      { id: 63, kind: 'boulder', gx: 12, gy: 20, clearEnd: 0 },
      { id: 64, kind: 'crater',  gx: 17, gy: 3,  clearEnd: 0 },
      { id: 65, kind: 'crater',  gx: 2,  gy: 20, clearEnd: 0 },
      { id: 66, kind: 'crater',  gx: 20, gy: 20, clearEnd: 0 },
      { id: 67, kind: 'crater',  gx: 2,  gy: 2,  clearEnd: 0 }
    ]
  };
}

/** Replace the contents of the shared state object (keeps the same reference). */
export function replaceState(next) {
  Object.keys(state).forEach(k => delete state[k]);
  Object.assign(state, next);
}

// ---------- Save migrations: key = version being upgraded FROM ----------
const MIGRATIONS = {
  // v2 (original single-file prototype) -> v3 (story campaign, Xeno-Cores)
  2: s => {
    const base = createDefaultState();
    return Object.assign(base, s, {
      version: 3,
      savedAt: s.savedAt || Date.now(),
      xeno: Math.floor((s.gems || 0) / 5),
      story: { introSeen: true, objIdx: 0, seen: {}, logs: 0, taunts: 0 },
      hero: { suitLvl: 1 },
      defense: { threat: 0, wave: 0, wins: 0, shieldUntil: 0 },
      alienTech: { shields: 0, phaseTroopers: 0, capacitor: 0, siphon: 0 },
      warp: { tier: 1, highest: 0, clears: 0 },
      pvp: { wins: 0, attempts: 0 },
      commanderName: '',
      tributeXeno: 0,
      settings: { muted: false, lighting: 'day' },
      obstacles: (s.obstacles || []).filter(o => ['boulder', 'crater', 'wreck', 'relic'].includes(o.kind))
    });
  }
};

/** Run a raw parsed save through the migration chain. Returns a valid state or null. */
export function migrate(raw) {
  if (!raw || !Array.isArray(raw.buildings)) return null;
  let s = raw;
  let v = typeof s.version === 'number' ? s.version : 2;
  while (v < SAVE_VERSION) {
    const fn = MIGRATIONS[v];
    if (!fn) return null;
    s = fn(s); v = s.version;
  }
  // Fill in any fields added by later patches with defaults (shallow-merge nested objects).
  const def = createDefaultState();
  const out = Object.assign(def, s);
  out.savedAt = typeof s.savedAt === 'number' ? s.savedAt : Date.now();
  out.story = Object.assign(def.story, s.story || {});
  out.hero = Object.assign(def.hero, s.hero || {});
  out.hero.suitLvl = Math.max(1, Math.min(5, out.hero.suitLvl || 1));
  out.defense = Object.assign(def.defense, s.defense || {});
  out.alienTech = Object.assign(def.alienTech, s.alienTech || {});
  out.warp = Object.assign(def.warp, s.warp || {});
  out.warp.tier = Math.max(1, Number(out.warp.tier) || 1);
  out.warp.highest = Math.max(0, Number(out.warp.highest) || 0);
  out.warp.clears = Math.max(0, Number(out.warp.clears) || 0);
  out.pvp = Object.assign(def.pvp, s.pvp || {});
  out.pvp.wins = Math.max(0, Number(out.pvp.wins) || 0);
  out.pvp.attempts = Math.max(0, Number(out.pvp.attempts) || 0);
  out.commanderName = typeof s.commanderName === 'string' ? s.commanderName.trim().slice(0, 24) : '';
  out.tributeXeno = Number(s.tributeXeno) || 0;
  out.settings = Object.assign(createDefaultState().settings, s.settings || {});
  if (out.settings.lighting !== 'day' && out.settings.lighting !== 'eclipse') out.settings.lighting = 'day';
  out.settings.reducedMotion = !!out.settings.reducedMotion;
  out.army = Object.assign({ marine: 0, drone: 0, mech: 0, titan: 0, phase: 0 }, s.army || {});
  out.troopLvl = Object.assign({ marine: 1, drone: 1, mech: 1, titan: 1, phase: 1 }, s.troopLvl || {});
  out.buildings = out.buildings.filter(b => BDEF[b.type]);
  delete out.gems;
  return out;
}

// ---------- localStorage auto-save ----------
export function saveGame(silent = true) {
  try {
    state.savedAt = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    if (!silent) notify('Colony data saved.', 'var(--green)');
  } catch (e) { console.warn('Save failed', e); }
}

/** Load the newest save (current key, then legacy keys). Returns true if a save was found. */
export function loadGame() {
  for (const key of [SAVE_KEY, ...LEGACY_SAVE_KEYS]) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const s = migrate(JSON.parse(raw));
      if (s) { replaceState(s); return true; }
    } catch (e) { console.warn('Load failed for', key, e); }
  }
  replaceState(createDefaultState());
  return false;
}

export function resetGame() {
  [SAVE_KEY, ...LEGACY_SAVE_KEYS].forEach(k => localStorage.removeItem(k));
  replaceState(createDefaultState());
}

// ---------- Save Export / Import (raw JSON or checksummed LCSAVE code) ----------
function checksum(str) { // FNV-1a 32-bit
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
export function exportSave() {
  state.savedAt = Date.now();
  const json = JSON.stringify(state);
  const b64 = btoa(unescape(encodeURIComponent(json)));
  return `LCSAVE${SAVE_VERSION}.${checksum(json)}.${b64}`;
}
export function exportSaveJson() {
  state.savedAt = Date.now();
  return JSON.stringify(state, null, 2);
}
export function importSave(code) {
  try {
    const trimmed = (code || '').trim();
    if (!trimmed) return { ok: false, error: 'Paste a JSON save or LCSAVE code first.' };
    let parsed = null;
    if (trimmed.startsWith('{')) {
      parsed = JSON.parse(trimmed);
    } else {
      const m = /^LCSAVE\d+\.([0-9a-f]{8})\.(.+)$/.exec(trimmed);
      if (!m) return { ok: false, error: 'Not a valid Lunar Clash JSON or LCSAVE code.' };
      const json = decodeURIComponent(escape(atob(m[2])));
      if (checksum(json) !== m[1]) return { ok: false, error: 'Save code is corrupted (checksum mismatch).' };
      parsed = JSON.parse(json);
    }
    const s = migrate(parsed);
    if (!s) return { ok: false, error: 'Save data is missing buildings or could not be migrated.' };
    replaceState(s);
    saveGame(true);
    emit('saveImported');
    emit('changed');
    return { ok: true };
  } catch (e) { return { ok: false, error: 'Invalid JSON or corrupted save code.' }; }
}

// ---------- Derived stats ----------
export function countB(s, t) { return s.buildings.filter(b => b.type === t).length; }
export function getHqLvl(s) { const h = s.buildings.find(b => b.type === 'hq'); return h ? h.level : 1; }
export function getTotalStars(s) {
  return Object.values(s.planets || {}).reduce((sum, p) => sum + (Number(p && p.stars) || 0), 0);
}
export function getCommanderProfile(s, fallbackName = 'Cmdr. Vance') {
  const hqLevel = getHqLvl(s);
  const warpHighest = Math.max(0, Number(s.warp && s.warp.highest) || 0);
  const totalStars = getTotalStars(s);
  const pvpWins = Math.max(0, Number(s.pvp && s.pvp.wins) || 0);
  const powerScore = hqLevel * 1000 + warpHighest * 500 + totalStars * 100 + pvpWins * 150;
  const commanderName = (s.commanderName && s.commanderName.trim()) || fallbackName || 'Cmdr. Vance';
  return { commanderName, hqLevel, warpHighest, totalStars, pvpWins, powerScore };
}
export function getStarportLvl(s) {
  const sp = s.buildings.find(b => b.type === 'starport' && b.buildEnd === 0);
  return sp ? sp.level : 0;
}
export function hasJumpgate(s) { return s.buildings.some(b => b.type === 'jumpgate' && b.buildEnd === 0); }
export function hasHeroPad(s) { return s.buildings.some(b => b.type === 'heropad' && b.buildEnd === 0); }
export function getHeroStats(s) {
  const lvl = Math.max(1, Math.min(5, (s.hero && s.hero.suitLvl) || 1));
  return HERO_SUIT[lvl];
}
export function getAlienTechLvl(s, id) { return (s.alienTech && s.alienTech[id]) || 0; }
export function getXenoYieldMult(s) { return 1 + getAlienTechLvl(s, 'siphon') * 0.35; }
export function totalArmy(s) { return Object.values(s.army).reduce((a, b) => a + b, 0); }
export function getArmyUsed(s) { return Object.entries(s.army).reduce((sum, [k, v]) => sum + v * (TROOPS[k] ? TROOPS[k].space : 1), 0); }
export function getArmyCap(s) {
  let c = 10;
  s.buildings.forEach(b => { if (b.type === 'camp' && b.buildEnd === 0) c += BDEF.camp.armyCap * b.level; });
  return c;
}
export function getStorageCaps(s) {
  const hq = getHqLvl(s);
  let reg = 2000 + hq * 800, hel = 1500 + hq * 600, xeno = 200 + hq * 150;
  s.buildings.forEach(b => {
    if (b.type === 'vault' && b.buildEnd === 0) {
      reg += BDEF.vault.storeReg * b.level; hel += BDEF.vault.storeHel * b.level; xeno += BDEF.vault.storeXeno * b.level;
    }
  });
  return { reg, hel, xeno };
}
export function getPower(s) {
  let used = 0, cap = 0;
  s.buildings.forEach(b => {
    const d = BDEF[b.type];
    used += (d.pwrUse || 0) * b.level;
    cap += (d.pwrGen || 0) * b.level;
  });
  return { used, cap };
}
export function getPopCap(s) {
  let c = 6;
  s.buildings.forEach(b => { if (b.type === 'biodome' && b.buildEnd === 0) c += BDEF.biodome.pop * b.level; });
  return c;
}
/** Free/total engineer drones. The HQ always provides one. */
export function getBuilderStats(s) {
  let total = 1;
  s.buildings.forEach(b => { if (b.type === 'engbay' && b.buildEnd === 0) total += BDEF.engbay.builders * b.level; });
  const now = Date.now();
  const busyB = s.buildings.filter(b => b.buildEnd > now).length;
  const busyO = s.obstacles.filter(o => o.clearEnd > now).length;
  return { free: Math.max(0, total - busyB - busyO), total };
}

/** Add resources respecting storage caps. Returns the amounts actually added. */
export function addResources(r) {
  const caps = getStorageCaps(state);
  const out = {};
  ['reg', 'hel', 'xeno'].forEach(k => {
    if (!r[k]) return;
    const before = state[k];
    state[k] = Math.min(caps[k], state[k] + r[k]);
    out[k] = Math.floor(state[k] - before);
  });
  return out;
}

export function canAfford(c) { return (state.reg >= (c.reg || 0)) && (state.hel >= (c.hel || 0)) && (state.xeno >= (c.xeno || 0)); }
export function spend(c) { state.reg -= c.reg || 0; state.hel -= c.hel || 0; state.xeno -= c.xeno || 0; }

export function addXP(amt) {
  state.xp += amt;
  const need = state.level * 100;
  if (state.xp >= need) {
    state.xp -= need; state.level++;
    state.xeno = Math.min(getStorageCaps(state).xeno, state.xeno + 3);
    notify(`⭐ Commander Level ${state.level}! (+3 Xeno-Cores)`, 'var(--gold)');
    emit('sfx', 'fanfare');
  }
}

/** Format seconds into compact human-readable duration (e.g. "2h 14m", "4m"). */
export function formatDuration(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return m > 0 ? `${m}m` : `${s}s`;
}

/**
 * Calculate elapsed real-world time since `state.savedAt` (capped at 24 hours),
 * finish completed construction/upgrade timers, credit passive Drill & Refinery
 * output (plus Galactic Tribute), and emit a "Welcome Back, Commander" summary toast.
 */
export function applyOfflineProgress(planets = []) {
  const now = Date.now();
  const prev = state.savedAt || now;
  const elapsedSec = Math.min(24 * 3600, Math.max(0, (now - prev) / 1000));
  if (elapsedSec < 25) return null;

  let completedBuilds = 0;
  let regAdded = 0, helAdded = 0;
  const pwr = getPower(state);
  const eff = pwr.used > pwr.cap ? 0.45 : 1.0;

  state.buildings.forEach(b => {
    if (b.buildEnd > 0 && b.buildEnd <= now) {
      b.buildEnd = 0; b.buildStart = 0;
      completedBuilds++;
      addXP(25);
    }
    if (b.buildEnd > 0) return;
    const d = BDEF[b.type];
    if (d.prodReg || d.prodHel) {
      const nearPlaza = state.buildings.some(p => p.type === 'plaza' && p.buildEnd === 0 && Math.hypot(p.gx - b.gx, p.gy - b.gy) <= 5.5);
      const cap = d.cap * b.level;
      const before = b.stored || 0;
      const produced = (d.prodReg || d.prodHel) * b.level * eff * (nearPlaza ? 1.25 : 1) * elapsedSec;
      b.stored = Math.min(cap, before + produced);
      const delta = Math.floor(b.stored - before);
      if (d.prodReg) regAdded += delta;
      else helAdded += delta;
    }
  });

  // Passive Galactic Tribute (Alloy, Helium-3, and Xeno-Cores) while offline
  let tribXenoAdded = 0;
  planets.forEach(p => {
    if (state.planets[p.id] && state.planets[p.id].stars >= 1) {
      state.tributeReg = Math.min(8000, (state.tributeReg || 0) + ((p.tribReg || 0) / 60) * elapsedSec);
      state.tributeHel = Math.min(8000, (state.tributeHel || 0) + ((p.tribHel || 0) / 60) * elapsedSec);
      if (p.tribXeno) {
        const prevTx = state.tributeXeno || 0;
        state.tributeXeno = Math.min(500, prevTx + (p.tribXeno / 60) * elapsedSec);
        tribXenoAdded += Math.floor(state.tributeXeno) - Math.floor(prevTx);
      }
    }
  });

  state.savedAt = now;
  const parts = [];
  if (completedBuilds > 0) parts.push(`${completedBuilds} build${completedBuilds > 1 ? 's' : ''} finished`);
  if (regAdded > 0) parts.push(`+${regAdded}⛏`);
  if (helAdded > 0) parts.push(`+${helAdded}⚗`);
  if (tribXenoAdded > 0) parts.push(`+${tribXenoAdded}💠 tribute`);
  if (parts.length > 0) {
    notify(`👋 Welcome Back, Commander! (${formatDuration(elapsedSec)} away) • ${parts.join(' ')}`, 'var(--green)');
  }
  return { elapsedSec, completedBuilds, regAdded, helAdded, tribXenoAdded };
}
