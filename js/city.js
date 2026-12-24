/* ============================================================================
   city.js — home-base logic: placement, construction, upgrades, collection,
   debris/relic clearing, passive production and galactic tribute.
   Pure game logic: talks to the UI only through the event bus.
   ============================================================================ */
import { GRID, BDEF, OBSTACLES, HERO_SUIT, ALIEN_TECH } from './config.js';
import { state, session, emit, notify, addXP, addResources, canAfford, spend, getHqLvl, getPower, getStorageCaps, getBuilderStats, countB, hasHeroPad } from './state.js';
import { burst, floater, addRing, popBuilding, render } from './renderer.js';
import { scene } from './entities.js';

// ---------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------
export function canPlaceAt(gx, gy, size, ignoreId = null) {
  if (gx < 0 || gy < 0 || gx + size > GRID || gy + size > GRID) return false;
  for (const b of state.buildings) {
    if (b.id === ignoreId) continue;
    const bs = BDEF[b.type].size;
    if (gx < b.gx + bs && gx + size > b.gx && gy < b.gy + bs && gy + size > b.gy) return false;
  }
  for (const o of state.obstacles) {
    if (gx < o.gx + 1 && gx + size > o.gx && gy < o.gy + 1 && gy + size > o.gy) return false;
  }
  return true;
}
render.canPlace = canPlaceAt; // let the renderer validate its placement preview

export function selectNone() { session.selectedId = null; session.selectedKind = null; emit('selection'); }
export function select(id, kind) { session.selectedId = id; session.selectedKind = kind; emit('sfx', 'click'); emit('selection'); }

export function startPlacing(type) {
  session.placingType = type; session.movingBuildingId = null; selectNone();
  emit('placement');
}
export function startMoving(id) {
  session.movingBuildingId = id; session.placingType = null;
  emit('placement');
}
export function cancelPlacement() {
  session.placingType = null; session.movingBuildingId = null;
  emit('placement');
}

/** Can the player start a new construction of `type` right now? Returns reason string or ''. */
export function placementBlocker(type) {
  const d = BDEF[type], pwr = getPower(state), eng = getBuilderStats(state);
  if (getHqLvl(state) < d.reqHq) return `Requires HQ Lv.${d.reqHq}`;
  if (countB(state, type) >= d.max) return 'Max Built';
  if (d.pwrUse > 0 && pwr.used + d.pwrUse > pwr.cap) return 'Need Solar Array';
  if (d.time > 0 && eng.free <= 0) return 'Engineers Busy';
  if (!canAfford({ reg: d.costReg, hel: d.costHel, xeno: d.costXeno || 0 })) return 'Need Resources';
  return '';
}

/** Try to place/move at a tile. */
export function tryPlaceAt(gx, gy) {
  if (session.placingType) {
    const type = session.placingType, d = BDEF[type];
    if (!canPlaceAt(gx, gy, d.size)) { notify('Cannot place here!', 'var(--danger)'); emit('sfx', 'error'); return; }
    const why = placementBlocker(type);
    if (why) { notify(why, 'var(--danger)'); emit('sfx', 'error'); cancelPlacement(); return; }
    spend({ reg: d.costReg, hel: d.costHel, xeno: d.costXeno || 0 });
    const now = Date.now();
    const nb = {
      id: state.nextId++, type, gx, gy, level: 1, stored: 0,
      buildStart: d.time > 0 ? now : 0,
      buildEnd: d.time > 0 ? now + d.time * 1000 : 0
    };
    state.buildings.push(nb);
    popBuilding(nb.id, 1.15);
    emit('sfx', 'build'); burst(gx + d.size / 2, gy + d.size / 2, '#38bdf8', 14);
    if (type !== 'wall') cancelPlacement();
    emit('changed');
  } else if (session.movingBuildingId) {
    const b = state.buildings.find(x => x.id === session.movingBuildingId);
    if (b && canPlaceAt(gx, gy, BDEF[b.type].size, b.id)) {
      b.gx = gx; b.gy = gy; popBuilding(b.id, 0.85); emit('sfx', 'click'); cancelPlacement(); emit('changed');
    } else { notify('Blocked tile!', 'var(--danger)'); emit('sfx', 'error'); }
  }
}

/** Tap on the city grid when not placing: select a building or obstacle. */
export function tapCity(gx, gy) {
  const hitB = state.buildings.find(b => gx >= b.gx && gx < b.gx + BDEF[b.type].size && gy >= b.gy && gy < b.gy + BDEF[b.type].size);
  if (hitB) {
    if ((hitB.type === 'extractor' || hitB.type === 'refinery') && hitB.stored >= 12 && hitB.buildEnd === 0) collectBuilding(hitB);
    select(hitB.id, 'building'); return;
  }
  const hitO = state.obstacles.find(o => o.gx === gx && o.gy === gy);
  if (hitO) { select(hitO.id, 'obstacle'); return; }
  selectNone();
}

// ---------------------------------------------------------------------------
// Upgrades, rush, & Commander Vance Exo-Suit upgrades
// ---------------------------------------------------------------------------
const HQ_UPGRADES = {
  1: { reg: 320,  hel: 160,  xeno: 0,  time: 22 },   // Lv1 -> Lv2 (snappy early-game milestone)
  2: { reg: 820,  hel: 520,  xeno: 6,  time: 55 },   // Lv2 -> Lv3 (Act 2 Solar System unlock)
  3: { reg: 1650, hel: 1150, xeno: 18, time: 110 },  // Lv3 -> Lv4 (Act 3 Deep Space unlock)
  4: { reg: 3100, hel: 2300, xeno: 36, time: 165 }   // Lv4 -> Lv5 (Xylar Citadel endgame)
};

export function upgradeInfo(b) {
  const d = BDEF[b.type];
  if (b.level >= 5) return null;
  if (b.type === 'hq') {
    const h = HQ_UPGRADES[b.level];
    return { reg: h.reg, hel: h.hel, xeno: h.xeno, time: h.time, needHq: false };
  }
  const isMega = b.type === 'starport' || b.type === 'jumpgate';
  const mult = Math.pow(1.68, b.level);
  const reg = Math.round(Math.max(80, d.costReg) * mult);
  const hel = Math.round(Math.max(35, d.costHel) * mult);
  const xeno = b.type === 'jumpgate' ? (10 + b.level * 12) : (b.level >= 4 ? 10 : 0);
  // Early builds/upgrades stay snappy (6s-25s), high-tier megastructures feel meaningful (45s-160s)
  const time = isMega
    ? Math.min(175, Math.round((d.time || 45) * (1 + b.level * 0.48)))
    : Math.min(45, Math.max(6, Math.round((d.time || 5) * (1 + b.level * 0.42))));
  const needHq = b.level >= getHqLvl(state);
  return { reg, hel, xeno, time, needHq };
}
export function startUpgrade(b) {
  const u = upgradeInfo(b);
  if (!u) return;
  if (u.needHq) return notify(`Need HQ Lv.${b.level + 1}`, 'var(--danger)');
  if (getBuilderStats(state).free <= 0) { emit('sfx', 'error'); return notify('All Engineers are busy!', 'var(--danger)'); }
  if (!canAfford(u)) { emit('sfx', 'error'); return notify('Not enough resources!', 'var(--danger)'); }
  spend(u);
  const now = Date.now();
  b.level++; b.buildStart = now; b.buildEnd = now + u.time * 1000;
  popBuilding(b.id, 0.9);
  emit('sfx', 'build'); emit('upgradeStarted', b); emit('changed');
}
export function rushCost(msRemaining) { return Math.max(1, Math.ceil(msRemaining / 1000 / 25)); }
export function rushBuild(b) {
  const cost = rushCost(b.buildEnd - Date.now());
  if (state.xeno < cost) { emit('sfx', 'error'); return notify(`Need ${cost} Xeno-Core${cost > 1 ? 's' : ''}`, 'var(--danger)'); }
  state.xeno -= cost; b.buildEnd = Date.now() - 1; // completes on next tick
  emit('changed');
}

/** Upgrade Commander Vance's Exo-Suit (Lv 1-5) with Xeno-Cores. */
export function upgradeHeroSuit() {
  if (!hasHeroPad(state)) { emit('sfx', 'error'); return notify('Build the Hero Pad first!', 'var(--danger)'); }
  const cur = (state.hero && state.hero.suitLvl) || 1;
  if (cur >= 5) return false;
  const next = HERO_SUIT[cur + 1];
  if (state.xeno < next.costXeno) {
    emit('sfx', 'error');
    notify(`Need ${next.costXeno} Xeno-Cores for ${next.name}!`, 'var(--danger)');
    return false;
  }
  state.xeno -= next.costXeno;
  state.hero.suitLvl = cur + 1;
  addXP(50);
  const pos = scene.commander || { gx: 11, gy: 11 };
  burst(pos.gx, pos.gy, next.color, 22);
  addRing(pos.gx, pos.gy, 3.2, next.color, 0.75);
  floater(pos.gx, pos.gy, `EXO-SUIT LV.${next.lvl}!`, next.color, { crit: true });
  emit('sfx', 'upgrade');
  notify(`🦾 Commander Vance upgraded to ${next.name}!`, 'var(--xeno)');
  emit('changed');
  return true;
}

/** Research a reverse-engineered Xylar Alien Tech upgrade using Xeno-Cores. */
export function researchAlienTech(techId) {
  const tech = ALIEN_TECH[techId];
  if (!tech) return false;
  if (countB(state, 'lab') === 0) {
    emit('sfx', 'error');
    notify('Build a Research Lab first!', 'var(--danger)');
    return false;
  }
  const cur = (state.alienTech && state.alienTech[techId]) || 0;
  if (cur >= tech.maxLvl) return false;
  const cost = tech.costs[cur];
  if (state.xeno < cost) {
    emit('sfx', 'error');
    notify(`Need ${cost} Xeno-Cores to research ${tech.name}!`, 'var(--danger)');
    return false;
  }
  state.xeno -= cost;
  state.alienTech[techId] = cur + 1;
  addXP(55);
  const lab = state.buildings.find(b => b.type === 'lab') || { gx: 10, gy: 10 };
  if (lab.id) popBuilding(lab.id, 1.1);
  burst(lab.gx + 1, lab.gy + 1, '#2dd4bf', 20);
  addRing(lab.gx + 1, lab.gy + 1, 3.0, '#2dd4bf', 0.75);
  floater(lab.gx + 1, lab.gy + 1, `${tech.icon} ${tech.name} LV.${cur + 1}!`, '#2dd4bf', { crit: true });
  emit('sfx', 'upgrade');
  notify(`💠 Alien Tech researched: ${tech.name} (Lv.${cur + 1})!`, 'var(--xeno)');
  emit('alienTechResearched', techId, cur + 1);
  emit('changed');
  return true;
}

/** Add Alien Threat unless the base is currently under post-defeat Orbital Shield grace. */
export function addThreat(amount) {
  if (!state.defense) state.defense = { threat: 0, wave: 0, wins: 0, shieldUntil: 0 };
  if (Date.now() < (state.defense.shieldUntil || 0)) return;
  state.defense.threat = Math.min(100, (state.defense.threat || 0) + amount);
}

// ---------------------------------------------------------------------------
// Collection
// ---------------------------------------------------------------------------
export function collectBuilding(b) {
  if (b.stored < 1) return;
  const amt = Math.floor(b.stored);
  const isReg = b.type === 'extractor';
  const got = addResources(isReg ? { reg: amt } : { hel: amt });
  const k = isReg ? 'reg' : 'hel';
  b.stored -= amt;
  popBuilding(b.id, 1.0);
  floater(b.gx + 1, b.gy + 1, `+${got[k] || 0} ${isReg ? 'Alloy' : 'Helium-3'}`, isReg ? '#fbbf24' : '#c084fc');
  burst(b.gx + 1, b.gy + 1, isReg ? '#fbbf24' : '#c084fc', 14);
  emit('sfx', 'coin'); emit('changed');
}
export function collectAll() {
  let any = false;
  state.buildings.forEach(b => { if ((b.type === 'extractor' || b.type === 'refinery') && b.buildEnd === 0 && b.stored >= 1) { collectBuilding(b); any = true; } });
  if (!any) notify('No resources ready to collect yet.');
}

// ---------------------------------------------------------------------------
// Debris / relic clearing
// ---------------------------------------------------------------------------
export function startClear(o) {
  const def = OBSTACLES[o.kind];
  if (getBuilderStats(state).free <= 0) { emit('sfx', 'error'); return notify('All Engineers are busy!', 'var(--danger)'); }
  if (!canAfford(def.cost)) { emit('sfx', 'error'); return notify('Not enough resources!', 'var(--danger)'); }
  spend(def.cost);
  o.clearEnd = Date.now() + def.time * 1000;
  emit('sfx', 'build'); emit('changed');
}
export function rushClear(o) {
  if (state.xeno < 1) { emit('sfx', 'error'); return notify('Need 1 Xeno-Core', 'var(--danger)'); }
  state.xeno -= 1; o.clearEnd = Date.now() - 1; emit('changed');
}

const rand = ([a, b]) => a + Math.floor(Math.random() * (b - a + 1));

function finishClear(o, index) {
  const def = OBSTACLES[o.kind];
  const reward = {};
  Object.entries(def.reward).forEach(([k, range]) => { const v = rand(range); if (v > 0) reward[k] = v; });
  const got = addResources(reward);
  addXP(def.xp);
  const cx = o.gx + 0.5, cy = o.gy + 0.5;
  const parts = [];
  if (got.reg) parts.push(`+${got.reg} Alloy`);
  if (got.hel) parts.push(`+${got.hel} Helium-3`);
  if (got.xeno) parts.push(`+${got.xeno} Xeno`);
  floater(cx, cy, parts.join(' '), got.xeno ? '#2dd4bf' : '#fbbf24', { crit: !!got.xeno });
  burst(cx, cy, got.xeno ? '#2dd4bf' : '#fbbf24', 18);
  emit('sfx', got.xeno ? 'relic' : 'coin');
  if (session.selectedId === o.id) { session.selectedId = null; session.selectedKind = null; }
  state.obstacles.splice(index, 1);
  state.story.cleared = (state.story.cleared || 0) + 1;
  if (o.kind === 'wreck') state.story.wrecks = (state.story.wrecks || 0) + 1;
  emit('obstacleCleared', o, got);
  emit('selection'); emit('changed');
}

// ---------------------------------------------------------------------------
// Per-frame economy tick
// ---------------------------------------------------------------------------
export function tickCity(dt, planets) {
  const epoch = Date.now();
  const pwr = getPower(state);
  const eff = pwr.used > pwr.cap ? 0.45 : 1.0; // brown-out slows production

  state.buildings.forEach(b => {
    if (b.buildEnd > 0 && b.buildEnd <= epoch) {
      b.buildEnd = 0; b.buildStart = 0;
      addXP(25);
      const cx = b.gx + BDEF[b.type].size / 2, cy = b.gy + BDEF[b.type].size / 2;
      popBuilding(b.id, 1.35);
      burst(cx, cy, b.level >= 4 ? '#2dd4bf' : '#34d399', 22);
      burst(cx, cy, '#fbbf24', 10);
      if (b.level > 1) { addRing(cx, cy, 2.6, b.level >= 4 ? '#2dd4bf' : '#38bdf8', 0.65); addThreat(6); }
      notify(`${BDEF[b.type].name} ${b.level > 1 ? `upgraded to Lv.${b.level}` : 'construction complete'}!`, 'var(--green)');
      emit('sfx', b.level > 1 ? 'upgrade' : 'fanfare');
      emit('buildingDone', b);
      emit('selection'); emit('changed');
    }
    if (b.buildEnd > 0) return;
    const d = BDEF[b.type];
    if (d.prodReg || d.prodHel) {
      const nearPlaza = state.buildings.some(p => p.type === 'plaza' && p.buildEnd === 0 && Math.hypot(p.gx - b.gx, p.gy - b.gy) <= 5.5);
      b.stored = Math.min(d.cap * b.level, (b.stored || 0) + (d.prodReg || d.prodHel) * b.level * eff * (nearPlaza ? 1.25 : 1) * dt);
    }
  });

  // Passive Alien Threat buildup as the colony expands
  if (state.buildings.length > 1 && epoch >= (state.defense.shieldUntil || 0)) {
    const rate = 0.22 + getHqLvl(state) * 0.14 + state.buildings.length * 0.025;
    state.defense.threat = Math.min(100, (state.defense.threat || 0) + rate * dt);
  }

  for (let i = state.obstacles.length - 1; i >= 0; i--) {
    const o = state.obstacles[i];
    if (o.clearEnd > 0 && o.clearEnd <= epoch) finishClear(o, i);
  }

  // Passive Galactic Tribute from conquered colonies (Alloy, Helium-3 & Xeno-Cores)
  if (planets) planets.forEach(p => {
    if (state.planets[p.id] && state.planets[p.id].stars >= 1) {
      state.tributeReg = Math.min(8000, (state.tributeReg || 0) + ((p.tribReg || 0) / 60) * dt);
      state.tributeHel = Math.min(8000, (state.tributeHel || 0) + ((p.tribHel || 0) / 60) * dt);
      if (p.tribXeno) state.tributeXeno = Math.min(500, (state.tributeXeno || 0) + (p.tribXeno / 60) * dt);
    }
  });
}

export function claimTribute() {
  const r = Math.floor(state.tributeReg || 0), h = Math.floor(state.tributeHel || 0), x = Math.floor(state.tributeXeno || 0);
  addResources({ reg: r, hel: h, xeno: x });
  state.tributeReg = 0; state.tributeHel = 0; state.tributeXeno = 0;
  emit('sfx', x > 0 ? 'relic' : 'coin');
  notify(`Claimed Galactic Tribute: +${r}⛏ +${h}⚗${x > 0 ? ` +${x}💠` : ''}`, 'var(--green)');
  emit('changed');
}
