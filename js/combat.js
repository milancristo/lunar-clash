/* ============================================================================
   combat.js — dual real-time combat engines:
     1. Offensive Planetary & Lunar Outpost Raids (human troops, Phase Troopers,
        Commander Vance Hero & Orbital Overdrive).
     2. Home-Base Xylar Alien Defense Waves (real player city layout, walls
        blocking ground aliens, auto-firing turrets, Aegis Plasma Shields,
        Xeno-Capacitor Overclock, and Commander Vance active base defense).
   ============================================================================ */
import { GRID, BDEF, TROOPS, ALIEN_UNITS, WARP_BIOMES } from './config.js';
import { state, session, emit, notify, addXP, addResources, hasHeroPad, getHeroStats, getAlienTechLvl, getXenoYieldMult } from './state.js';
import { burst, floater, addProjectile, addRing, addShake } from './renderer.js';
import { gridToIso } from './isoMath.js';
import { addThreat } from './city.js';

const DEFENSE_TYPES = ['laser', 'mortar', 'railgun'];
const RESOURCE_TYPES = ['hq', 'extractor', 'refinery', 'vault'];

// ---------------------------------------------------------------------------
// Shared helper: damage absorption through energy shields + hit-flash + numbers
// ---------------------------------------------------------------------------
function damageUnit(u, dmg, onHeroDown = null, crit = false) {
  if (u.hp <= 0) return;
  const dealt = Math.max(1, Math.round(dmg));
  u.hitFlash = 0.075;
  let rem = dealt;
  let shieldHit = false;
  if (u.shield > 0) {
    const absorbed = Math.min(u.shield, rem);
    u.shield -= absorbed;
    rem -= absorbed;
    shieldHit = true;
    if (u.shield <= 0) { u.shield = 0; u.shieldMax = 0; burst(u.gx, u.gy, '#2dd4bf', 6); }
  }
  floater(u.gx, u.gy, crit ? `CRIT -${dealt}` : `-${dealt}`, crit ? '#fbbf24' : shieldHit && rem === 0 ? '#2dd4bf' : '#f8fafc', { crit, z: u.flying ? 34 : 20, dur: 0.85 });
  if (rem > 0) {
    u.hp -= rem;
    if (u.hp <= 0) {
      u.hp = 0;
      burst(u.gx, u.gy, u.col || '#2dd4bf', u.isHero ? 18 : 9);
      if (u.isHero && onHeroDown) onHeroDown();
    }
  }
}

// ---------------------------------------------------------------------------
// Procedural Endless "Uncharted Sector" Warp Raid Generator (Act 3 Endgame)
// ---------------------------------------------------------------------------
const SECTOR_PREFIXES = ['K', 'V', 'X', 'N', 'Z', 'O', 'T', 'Q'];

export function generateUnchartedSector(rawTier = 1) {
  const tier = Math.max(1, Math.floor(rawTier || 1));
  const biome = WARP_BIOMES[Math.floor(Math.random() * WARP_BIOMES.length)];
  const code = `${SECTOR_PREFIXES[Math.floor(Math.random() * SECTOR_PREFIXES.length)]}-${100 + Math.floor(Math.random() * 899)}`;
  const warpScale = 1 + 0.18 * (tier - 1);
  const bLvl = Math.min(5, 2 + Math.floor((tier + 1) / 2));

  // Track occupied tiles inside the combat zone [5..18] so structures never overlap
  const occ = new Set();
  const key = (x, y) => `${x},${y}`;
  const fits = (gx, gy, s) => {
    if (gx < 5 || gy < 5 || gx + s > GRID - 5 || gy + s > GRID - 5) return false;
    for (let x = gx; x < gx + s; x++) for (let y = gy; y < gy + s; y++) if (occ.has(key(x, y))) return false;
    return true;
  };
  const mark = (gx, gy, s) => {
    for (let x = gx; x < gx + s; x++) for (let y = gy; y < gy + s; y++) occ.add(key(x, y));
  };

  const layout = [];
  const tryPlace = (t, gx, gy, l, flagship = false) => {
    const s = BDEF[t].size;
    if (!fits(gx, gy, s)) return false;
    mark(gx, gy, s);
    layout.push({ t, gx, gy, l, flagship });
    return true;
  };

  // Core Command HQ (slightly offset around center for variety)
  const hqX = 9 + Math.floor(Math.random() * 3);
  const hqY = 9 + Math.floor(Math.random() * 3);
  tryPlace('hq', hqX, hqY, Math.min(5, bLvl + 1), tier >= 3);

  // Place scaling turrets around the HQ
  const turretCount = Math.min(11, 4 + tier);
  const resCount = Math.min(6, 3 + Math.floor(tier / 2));
  const pickRandomSpot = (s, minR, maxR) => {
    for (let attempt = 0; attempt < 40; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = minR + Math.random() * (maxR - minR);
      const gx = Math.round(hqX + 1.5 + Math.cos(ang) * dist - s / 2);
      const gy = Math.round(hqY + 1.5 + Math.sin(ang) * dist - s / 2);
      if (fits(gx, gy, s)) return { gx, gy };
    }
    return null;
  };

  for (let i = 0; i < turretCount; i++) {
    const roll = Math.random();
    const type = (tier >= 2 && roll > 0.72) ? 'railgun' : roll > 0.42 ? 'mortar' : 'laser';
    const spot = pickRandomSpot(2, 2.8, 6.2);
    if (spot) tryPlace(type, spot.gx, spot.gy, bLvl, tier >= 4 && i === 0);
  }

  const resPool = ['extractor', 'refinery', 'vault', 'biodome', 'solar'];
  for (let i = 0; i < resCount; i++) {
    const type = resPool[i % resPool.length];
    const spot = pickRandomSpot(2, 3.2, 6.6);
    if (spot) tryPlace(type, spot.gx, spot.gy, bLvl);
  }

  // Protective randomized Titanium Wall arcs around HQ perimeter
  const wallCount = Math.min(20, 8 + tier * 2);
  let placedWalls = 0;
  for (let side = 0; side < 4 && placedWalls < wallCount; side++) {
    const ring = 4;
    for (let k = -2; k <= 3 && placedWalls < wallCount; k++) {
      if (Math.random() < 0.25) continue;
      const wx = side === 0 ? hqX + k : side === 1 ? hqX + k : side === 2 ? hqX - 1 : hqX + ring;
      const wy = side === 0 ? hqY - 1 : side === 1 ? hqY + ring : side === 2 ? hqY + k : hqY + k;
      if (tryPlace('wall', wx, wy, bLvl)) placedWalls++;
    }
  }

  return {
    id: `warp_${tier}_${Date.now()}`,
    act: 3,
    isWarp: true,
    warpTier: tier,
    warpScale,
    name: `Sector ${code} • Warp T${tier}`,
    tier: `Uncharted Sector • ${biome.label}`,
    biome: biome.biome,
    orb: biome.orb,
    ground1: biome.ground1,
    ground2: biome.ground2,
    rim: biome.rim,
    haze: biome.haze,
    dustCol: biome.dustCol,
    hazard: `${biome.label} (Tier ${tier} ×${warpScale.toFixed(2)})`,
    lootReg: 1600 + tier * 620,
    lootHel: 1300 + tier * 500,
    xeno: 14 + tier * 6,
    layout
  };
}

export function startWarpRaid(tier) {
  const sector = generateUnchartedSector(tier);
  startPlanetRaid(sector);
  return sector;
}

/**
 * Launch an asynchronous PvP snapshot raid against a rival commander's saved lunar layout.
 * Never mutates the defending player's real saved colony.
 */
export function startPvpRaid(rival) {
  const hqLvl = Math.max(1, Math.min(5, Number(rival && rival.hqLevel) || 1));
  const rawList = Array.isArray(rival && rival.buildings) ? rival.buildings : [];
  const layout = [];
  rawList.forEach(item => {
    const t = item.type || item.t;
    const def = BDEF[t];
    if (!def) return;
    const s = def.size || 1;
    const gx = Math.max(0, Math.min(GRID - s, Math.round(Number(item.gx) || 0)));
    const gy = Math.max(0, Math.min(GRID - s, Math.round(Number(item.gy) || 0)));
    const l = Math.max(1, Math.min(5, Number(item.lvl || item.l) || 1));
    layout.push({ t, gx, gy, l });
  });
  if (!layout.some(b => b.t === 'hq')) {
    layout.unshift({ t: 'hq', gx: 10, gy: 10, l: hqLvl });
  }
  const defCount = layout.filter(b => DEFENSE_TYPES.includes(b.t)).length;
  const target = {
    id: `pvp_${rival.uid || 'rival'}_${Date.now()}`,
    act: 1,
    isPvp: true,
    isNpc: !!rival.isNpc,
    rivalUid: rival.uid || 'npc',
    rivalName: rival.commanderName || 'Rival Commander',
    hqLevel: hqLvl,
    name: `PvP • ${rival.commanderName || 'Rival Commander'}`,
    tier: `Async PvP • HQ Lv.${hqLvl}`,
    biome: 'lunar',
    ground1: '#232b3e',
    ground2: '#171d2c',
    rim: '#38bdf8',
    lootReg: 480 + hqLvl * 260 + defCount * 45,
    lootHel: 360 + hqLvl * 210 + defCount * 35,
    xeno: 8 + hqLvl * 4 + Math.min(10, defCount),
    layout
  };
  startPlanetRaid(target);
  return target;
}

// ===========================================================================
// 1. OFFENSIVE PLANETARY & LUNAR OUTPOST RAIDS
// ===========================================================================
export function startPlanetRaid(planet) {
  const scale = planet.warpScale || 1;
  const bList = planet.layout.map((item, idx) => {
    const d = BDEF[item.t];
    const flagMult = item.flagship ? 1.25 : 1;
    const maxHp = Math.round(d.hp * (1 + (item.l - 1) * 0.45) * scale * flagMult);
    return {
      id: idx + 1, type: item.t, gx: item.gx, gy: item.gy, level: item.l,
      flagship: !!item.flagship,
      hp: maxHp, maxHp, cd: 0, buildEnd: 0,
      lootReg: Math.round(planet.lootReg / planet.layout.length),
      lootHel: Math.round(planet.lootHel / planet.layout.length)
    };
  });
  const heroReady = hasHeroPad(state);
  const firstTroop = Object.keys(TROOPS).find(k => (state.army[k] || 0) > 0) || (heroReady ? 'hero' : 'marine');
  session.mode = 'raid';
  session.raid = {
    planet, buildings: bList, totalB: bList.length, destroyed: 0, hqDown: false,
    units: [], armyLeft: { ...state.army }, lootReg: 0, lootHel: 0,
    stars: 0, timer: 120, ended: false,
    heroReady, hero: null, overdriveCd: 0,
    selectedTroop: firstTroop
  };
  emit('sfx', planet.isWarp ? 'warp' : 'fanfare');
  emit('raidStarted', session.raid);
  updateRaidStats();
}

export function selectTroop(k) {
  if (session.raid) { session.raid.selectedTroop = k; emit('raidTray'); }
}

/** Trigger Commander Vance's Orbital Overdrive (works in both Raid AND Home Defense!). */
export function triggerOrbitalOverdrive() {
  if (session.mode === 'defense') return triggerDefenseOverdrive();

  const raid = session.raid;
  if (!raid || raid.ended) return false;
  const h = raid.hero;
  if (!h || h.hp <= 0) { notify('Deploy Commander Vance first!', 'var(--danger)'); return false; }
  if (raid.overdriveCd > 0) { notify(`Orbital Overdrive recharging (${Math.ceil(raid.overdriveCd)}s)`, 'var(--muted)'); return false; }

  const suit = getHeroStats(state);
  const od = suit.overdrive;
  h.overdriveTimer = od.duration;
  raid.overdriveCd = od.cooldown;

  let boosted = 0;
  raid.units.forEach(u => {
    if (u.hp <= 0) return;
    if (u === h || Math.hypot(u.gx - h.gx, u.gy - h.gy) <= od.radius) {
      u.shield = od.shield; u.shieldMax = od.shield;
      u.buffTimer = od.duration; u.fireMult = od.fireMult; u.speedMult = od.speedMult;
      burst(u.gx, u.gy, '#2dd4bf', 8);
      boosted++;
    }
  });

  addRing(h.gx, h.gy, od.radius, '#2dd4bf', 0.85);
  addRing(h.gx, h.gy, od.radius * 0.65, '#facc15', 0.55);
  addShake(6.5);
  burst(h.gx, h.gy, '#5eead4', 24);
  floater(h.gx, h.gy, '⚡ ORBITAL OVERDRIVE!', '#2dd4bf', { crit: true });
  emit('sfx', 'overdrive');
  notify(`⚡ Orbital Overdrive active! Shield + boost applied to ${boosted} unit${boosted === 1 ? '' : 's'}.`, 'var(--xeno)');
  emit('raidTray');
  return true;
}

/** Deploy the selected troop or Commander Vance Hero at a world grid position. */
export function deployTroopAt(gx, gy) {
  const raid = session.raid;
  if (!raid || raid.ended) return;
  if (gx >= 4 && gx < GRID - 4 && gy >= 4 && gy < GRID - 4) { notify('Deploy outside the red restricted zone!', 'var(--danger)'); return; }
  if (gx < 0 || gy < 0 || gx > GRID || gy > GRID) return;

  const k = raid.selectedTroop;
  if (k === 'hero') {
    if (!raid.heroReady) { notify('Commander Vance is already deployed!', 'var(--danger)'); return; }
    const suit = getHeroStats(state);
    const hero = {
      isHero: true, type: 'hero', suitLvl: suit.lvl, gx, gy,
      hp: suit.hp, maxHp: suit.hp, shield: 0, shieldMax: 0,
      dmg: suit.dmg, range: suit.range, speed: suit.speed, rate: suit.rate,
      prefDef: false, flying: false, phaseWalk: false, splash: suit.lvl >= 4 ? 1.1 : 0,
      col: suit.color, cd: 0, phase: 0, face: 1,
      overdriveTimer: 0, buffTimer: 0, fireMult: 1, speedMult: 1,
      odRadius: suit.overdrive.radius
    };
    raid.heroReady = false; raid.hero = hero; raid.overdriveCd = 0;
    raid.units.push(hero);
    addRing(gx, gy, 2.4, suit.color, 0.55);
    burst(gx, gy, suit.color, 18);
    floater(gx, gy, `🦾 CMDR. VANCE (LV.${suit.lvl})`, '#facc15');
    emit('sfx', 'upgrade');
    const nextTroop = Object.keys(TROOPS).find(tk => (raid.armyLeft[tk] || 0) > 0);
    if (nextTroop) raid.selectedTroop = nextTroop;
    emit('raidTray');
    return;
  }

  if ((raid.armyLeft[k] || 0) <= 0) { notify('No units of this type left!', 'var(--danger)'); return; }
  raid.armyLeft[k]--;
  state.army[k] = Math.max(0, (state.army[k] || 0) - 1);
  const t = TROOPS[k];
  const techBonus = k === 'phase' ? Math.max(0, getAlienTechLvl(state, 'phaseTroopers') - 1) : 0;
  const mult = 1 + ((state.troopLvl[k] || 1) - 1 + techBonus) * 0.25;
  raid.units.push({
    type: k, gx, gy, hp: Math.round(t.hp * mult), maxHp: Math.round(t.hp * mult),
    shield: 0, shieldMax: 0, buffTimer: 0, fireMult: 1, speedMult: 1,
    dmg: Math.round(t.dmg * mult), range: t.range, speed: t.speed, rate: t.rate,
    prefDef: t.prefDef, flying: t.flying, phaseWalk: !!t.phaseWalk, splash: t.splash || 0,
    col: t.color, cd: 0, phase: Math.random() * 6, face: 1
  });
  emit('sfx', 'click'); burst(gx, gy, t.phaseWalk ? '#2dd4bf' : '#34d399', 8);
  emit('raidTray');
}

export function updateRaidStats() {
  const raid = session.raid;
  if (!raid) return;
  const pct = Math.round((raid.destroyed / raid.totalB) * 100);
  let stars = 0;
  if (pct >= 50) stars++;
  if (raid.hqDown) stars++;
  if (pct >= 100) stars = 3;
  raid.stars = stars; raid.pct = pct;
  emit('raidUpdated');
}

export function finishRaid() {
  const raid = session.raid;
  if (!raid || raid.ended) return;
  updateRaidStats();
  raid.ended = true;
  addResources({ reg: raid.lootReg, hel: raid.lootHel });
  const p = raid.planet;
  let firstConq = false, xenoAward = 0, warpNewBest = false;

  if (p.isPvp) {
    if (!state.pvp) state.pvp = { wins: 0, attempts: 0 };
    state.pvp.attempts = (state.pvp.attempts || 0) + 1;
    if (raid.stars >= 1) {
      const starMult = raid.stars === 3 ? 1.25 : raid.stars === 2 ? 1.0 : 0.75;
      xenoAward = Math.round((p.xeno || 10) * starMult * getXenoYieldMult(state));
      addResources({ xeno: xenoAward });
      state.pvp.wins = (state.pvp.wins || 0) + 1;
      addXP(65 + (p.hqLevel || 1) * 15);
      emit('pvpVictory', p, xenoAward);
    }
  } else if (p.isWarp) {
    if (raid.stars >= 1) {
      if (!state.warp) state.warp = { tier: 1, highest: 0, clears: 0 };
      const starMult = raid.stars === 3 ? 1.25 : raid.stars === 2 ? 1.0 : 0.75;
      xenoAward = Math.round((p.xeno || 15) * starMult * getXenoYieldMult(state));
      addResources({ xeno: xenoAward });
      state.warp.clears = (state.warp.clears || 0) + 1;
      if (p.warpTier > (state.warp.highest || 0)) {
        state.warp.highest = p.warpTier;
        warpNewBest = true;
      }
      state.warp.tier = Math.max(state.warp.tier || 1, p.warpTier + 1);
      addXP(75 + p.warpTier * 20);
      emit('warpCleared', p.warpTier, xenoAward);
    }
  } else {
    const prev = state.planets[p.id] ? state.planets[p.id].stars : 0;
    if (raid.stars > prev) {
      if (prev === 0 && raid.stars >= 1) {
        firstConq = true;
        xenoAward = Math.round((p.xeno || 0) * getXenoYieldMult(state));
        addResources({ xeno: xenoAward });
        addXP(p.boss ? 180 : 60);
        emit('planetConquered', p);
      }
      state.planets[p.id] = { stars: raid.stars };
    }
  }
  addThreat(raid.stars >= 1 ? 14 : 6);
  if (raid.stars >= 1) emit('sfx', 'fanfare');
  raid.xenoAward = xenoAward;
  raid.warpNewBest = warpNewBest;
  emit('raidFinished', raid, firstConq);
  emit('changed');
}

export function closeRaid() {
  session.raid = null; session.mode = 'city';
  emit('raidClosed');
}

let trayCdTick = 0;
export function updateRaid(dt) {
  const raid = session.raid;
  if (!raid || raid.ended) return;
  raid.timer = Math.max(0, raid.timer - dt);
  if (raid.overdriveCd > 0) {
    raid.overdriveCd = Math.max(0, raid.overdriveCd - dt);
    trayCdTick += dt;
    if (trayCdTick >= 0.4 || raid.overdriveCd === 0) { trayCdTick = 0; emit('raidTray'); }
  }

  const aliveB = raid.buildings.filter(b => b.hp > 0);
  const aliveU = raid.units.filter(u => u.hp > 0);
  const remArmy = Object.values(raid.armyLeft).reduce((a, b) => a + b, 0);
  if (raid.timer <= 0 || aliveB.length === 0 || (aliveU.length === 0 && remArmy === 0 && !raid.heroReady)) {
    finishRaid(); return;
  }

  aliveU.forEach(u => {
    u.phase += dt * 9;
    u.cd = Math.max(0, u.cd - dt);
    if (u.hitFlash > 0) u.hitFlash = Math.max(0, u.hitFlash - dt);
    if (u.overdriveTimer > 0) u.overdriveTimer = Math.max(0, u.overdriveTimer - dt);
    if (u.buffTimer > 0) {
      u.buffTimer = Math.max(0, u.buffTimer - dt);
      if (u.buffTimer === 0) { u.fireMult = 1; u.speedMult = 1; u.shield = 0; u.shieldMax = 0; }
    }

    const spd = u.speed * (u.speedMult || 1);
    const rate = u.rate / (u.fireMult || 1);

    let cands = aliveB;
    if (u.prefDef) { const defs = aliveB.filter(b => DEFENSE_TYPES.includes(b.type)); if (defs.length) cands = defs; }
    else { const nw = aliveB.filter(b => b.type !== 'wall'); if (nw.length) cands = nw; }
    let target = null, bestD = 999;
    cands.forEach(b => {
      const s = BDEF[b.type].size / 2, d = Math.hypot(b.gx + s - u.gx, b.gy + s - u.gy);
      if (d < bestD) { bestD = d; target = b; }
    });
    if (!target) return;
    // Phase Troopers & flying units bypass enemy walls; regular ground units chew through nearby walls
    if (!u.flying && !u.phaseWalk && bestD > u.range) {
      const wall = aliveB.find(b => b.type === 'wall' && Math.hypot(b.gx + 0.5 - u.gx, b.gy + 0.5 - u.gy) < 1.5);
      if (wall) { target = wall; bestD = Math.hypot(wall.gx + 0.5 - u.gx, wall.gy + 0.5 - u.gy); }
    } else if (u.phaseWalk) {
      const overWall = aliveB.some(b => b.type === 'wall' && Math.hypot(b.gx + 0.5 - u.gx, b.gy + 0.5 - u.gy) < 1.1);
      if (overWall && Math.random() < 0.35) burst(u.gx, u.gy, '#2dd4bf', 2);
    }
    const s = BDEF[target.type].size / 2, tx = target.gx + s, ty = target.gy + s;
    if (bestD > u.range) {
      u.gx += (tx - u.gx) / bestD * spd * dt; u.gy += (ty - u.gy) / bestD * spd * dt;
      u.face = (tx - u.gx) - (ty - u.gy) > 0 ? 1 : -1;
    } else if (u.cd <= 0) {
      u.cd = rate;
      const critChance = u.isHero ? 0.22 : (u.phaseWalk ? 0.18 : 0.06);
      const isCrit = Math.random() < critChance;
      const hitDmg = isCrit ? Math.round(u.dmg * 1.65) : u.dmg;
      emit('sfx', u.isHero ? 'railgun' : 'laser');
      const sp = gridToIso(u.gx, u.gy), ep = gridToIso(tx, ty);
      addProjectile({
        sx: sp.x, sy: sp.y - 12, ex: ep.x, ey: ep.y - 14, t: 0, dur: 0.14,
        col: isCrit ? '#fbbf24' : u.overdriveTimer > 0 ? '#2dd4bf' : u.col, r: u.isHero ? 4.8 : u.splash ? 5 : 3,
        onHit: () => {
          hitRaidBuilding(target, hitDmg, isCrit);
          if (u.splash) aliveB.forEach(ob => { if (ob !== target && ob.hp > 0 && Math.hypot(ob.gx - target.gx, ob.gy - target.gy) <= u.splash + 1) hitRaidBuilding(ob, Math.round(hitDmg * 0.5), false); });
        }
      });
    }
  });

  aliveB.forEach(b => {
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
    if (b.flash > 0) b.flash = Math.max(0, b.flash - dt);
    if (b.recoil > 0) b.recoil = Math.max(0, b.recoil - dt * 7);
    const d = BDEF[b.type];
    if (!d.dmg) return;
    b.cd = Math.max(0, b.cd - dt);
    const s = d.size / 2;
    let target = null, bestD = d.range;
    aliveU.forEach(u => {
      if (b.type === 'mortar' && u.flying) return;
      const dist = Math.hypot(u.gx - (b.gx + s), u.gy - (b.gy + s));
      if (dist < bestD) { bestD = dist; target = u; }
    });
    if (target) {
      const a = gridToIso(b.gx + s, b.gy + s), z = gridToIso(target.gx, target.gy);
      b.aim = Math.atan2((z.y - a.y) * 2, z.x - a.x);
    }
    if (!target || b.cd > 0) return;
    b.cd = d.rate;
    b.flash = 0.14;
    b.recoil = 1.0;
    const dmg = Math.round(d.dmg * (1 + (b.level - 1) * 0.35) * (b.flagship ? 1.25 : 1) * (raid.planet.warpScale || 1));
    const sp = gridToIso(b.gx + s, b.gy + s), ep = gridToIso(target.gx, target.gy);
    emit('sfx', b.type === 'mortar' ? 'mortar' : b.type === 'railgun' ? 'railgun' : 'laser');
    if (b.type === 'railgun') addShake(3.2);
    addProjectile({
      sx: sp.x, sy: sp.y - 22, ex: ep.x, ey: ep.y - 8, t: 0, dur: b.type === 'mortar' ? 0.38 : 0.13,
      col: b.flagship ? '#e879f9' : b.type === 'mortar' ? '#fb923c' : b.type === 'railgun' ? '#38bdf8' : '#f43f5e', r: b.flagship ? 5.2 : b.type === 'mortar' ? 6 : 3.5,
      onHit: () => {
        const onHeroDown = () => { floater(target.gx, target.gy, 'VANCE EVACUATED', '#facc15', { crit: true }); emit('raidTray'); };
        if (b.type === 'mortar') {
          addShake(4.5);
          burst(target.gx, target.gy, '#fb923c', 12);
          raid.units.forEach(ou => { if (ou.hp > 0 && !ou.flying && Math.hypot(ou.gx - target.gx, ou.gy - target.gy) <= d.splash) damageUnit(ou, dmg, onHeroDown); });
        } else {
          damageUnit(target, dmg, onHeroDown, b.type === 'railgun');
        }
      }
    });
  });
  updateRaidStats();
}

function hitRaidBuilding(b, dmg, crit = false) {
  const raid = session.raid;
  if (!raid || b.hp <= 0) return;
  const dealt = Math.max(1, Math.round(dmg));
  b.hp -= dealt;
  b.hitFlash = 0.075;
  const s = BDEF[b.type].size / 2;
  floater(b.gx + s, b.gy + s, crit ? `CRIT -${dealt}` : `-${dealt}`, crit ? '#fbbf24' : '#fca5a5', { crit, dur: 0.8 });
  if (b.hp <= 0) {
    b.hp = 0; raid.destroyed++;
    if (b.type === 'hq') raid.hqDown = true;
    raid.lootReg += b.lootReg; raid.lootHel += b.lootHel;
    addShake(b.type === 'hq' ? 8.0 : 5.2);
    burst(b.gx + s, b.gy + s, '#fbbf24', 18);
    floater(b.gx + s, b.gy + s, `+${b.lootReg} Alloy +${b.lootHel} Hel-3`, '#fbbf24', { crit: b.type === 'hq', z: 36 });
    emit('sfx', 'boom');
    updateRaidStats();
  }
}

// ===========================================================================
// 2. HOME-BASE XYLAR ALIEN DEFENSE WAVES
// ===========================================================================
function buildDefenseSpawnQueue(waveNum) {
  const queue = [];
  const skitters  = 4 + waveNum * 2;
  const stalkers  = 1 + waveNum;
  const tanks     = waveNum >= 2 ? Math.min(5, waveNum - 1) : 0;
  const dropships = waveNum >= 3 ? Math.min(4, waveNum - 1) : 0;

  let t = 0.5;
  const pushBatch = (type, count, gap) => {
    for (let i = 0; i < count; i++) {
      queue.push({ type, spawnAt: t });
      t += gap;
    }
  };
  pushBatch('skitter', skitters, 0.55);
  t = 1.6;
  pushBatch('stalker', stalkers, 1.05);
  if (tanks > 0) { t = 2.8; pushBatch('hovertank', tanks, 2.2); }
  if (dropships > 0) { t = 3.6; pushBatch('dropship', dropships, 2.6); }
  queue.sort((a, b) => a.spawnAt - b.spawnAt);
  return queue;
}

function randomPerimeterPoint() {
  const edge = Math.floor(Math.random() * 4);
  const pos = 1.5 + Math.random() * (GRID - 3);
  if (edge === 0) return { gx: pos, gy: 0.7 };
  if (edge === 1) return { gx: pos, gy: GRID - 0.7 };
  if (edge === 2) return { gx: 0.7, gy: pos };
  return { gx: GRID - 0.7, gy: pos };
}

/** Launch a real-time Xylar Alien Defense Wave against the player's actual city layout. */
export function startDefenseWave(forcedWave = null) {
  if (session.mode !== 'city') return false;
  const waveNum = forcedWave || ((state.defense && state.defense.wave) || 0) + 1;
  const shieldTech = getAlienTechLvl(state, 'shields');

  // Snapshot actual player city buildings without altering state.buildings
  const buildings = state.buildings.map(b => {
    const d = BDEF[b.type];
    const maxHp = Math.round(d.hp * (1 + (b.level - 1) * 0.45));
    const getsShield = shieldTech > 0 && (b.type === 'hq' || DEFENSE_TYPES.includes(b.type));
    const shieldMax = getsShield ? Math.round(maxHp * (0.20 + shieldTech * 0.15)) : 0;
    return {
      id: b.id, type: b.type, gx: b.gx, gy: b.gy, level: b.level,
      hp: maxHp, maxHp, shield: shieldMax, shieldMax, shieldDelay: 0,
      cd: 0, aim: undefined, buildEnd: 0, flash: 0
    };
  });

  // Spawn Commander Vance actively defending the base from Hero Pad (or Command HQ)
  const pad = state.buildings.find(b => b.type === 'heropad' && b.buildEnd === 0);
  const hq = state.buildings.find(b => b.type === 'hq') || { gx: 10, gy: 10 };
  const anchor = pad || hq;
  const suit = getHeroStats(state);
  const hero = {
    isHero: true, type: 'hero', suitLvl: suit.lvl,
    gx: anchor.gx + 1.0, gy: anchor.gy + (pad ? 2.1 : 3.2),
    hp: suit.hp, maxHp: suit.hp, shield: 0, shieldMax: 0,
    dmg: suit.dmg, range: suit.range + 0.6, speed: suit.speed, rate: suit.rate,
    col: suit.color, cd: 0, phase: 0, face: 1,
    overdriveTimer: 0, buffTimer: 0, fireMult: 1, speedMult: 1,
    odRadius: suit.overdrive.radius
  };

  const queue = buildDefenseSpawnQueue(waveNum);
  session.mode = 'defense';
  session.selectedId = null; session.selectedKind = null;
  session.placingType = null; session.movingBuildingId = null;
  session.defense = {
    waveNum, elapsed: 0, ended: false, victory: false,
    buildings, totalB: buildings.length,
    aliens: [], spawnQueue: queue, totalEnemies: queue.length, killed: 0,
    hero, overdriveCd: 0, turretBoostTimer: 0,
    integrityPct: 100, remaining: queue.length,
    turretShots: 0, wallHits: 0
  };

  emit('sfx', 'alarm');
  notify(`⚠️ Xylar Raid Wave ${waveNum} warping in! Defend Aegis Base!`, 'var(--danger)');
  emit('defenseStarted', session.defense);
  return true;
}

/** Trigger Commander Vance's Orbital Overdrive while defending home base. */
export function triggerDefenseOverdrive() {
  const def = session.defense;
  if (!def || def.ended) return false;
  const h = def.hero;
  if (!h || h.hp <= 0) { notify('Commander Vance is recovering!', 'var(--danger)'); return false; }
  if (def.overdriveCd > 0) { notify(`Orbital Overdrive recharging (${Math.ceil(def.overdriveCd)}s)`, 'var(--muted)'); return false; }

  const suit = getHeroStats(state);
  const od = suit.overdrive;
  h.overdriveTimer = od.duration;
  h.shield = od.shield; h.shieldMax = od.shield;
  h.buffTimer = od.duration; h.fireMult = od.fireMult; h.speedMult = od.speedMult;
  def.overdriveCd = od.cooldown;
  def.turretBoostTimer = od.duration;

  // Also restore a burst of shield to nearby HQ & defense turrets!
  def.buildings.forEach(b => {
    if (b.hp > 0 && (b.type === 'hq' || DEFENSE_TYPES.includes(b.type))) {
      const s = BDEF[b.type].size / 2;
      if (b.shieldMax > 0) b.shield = Math.min(b.shieldMax, b.shield + Math.round(od.shield * 0.5));
      burst(b.gx + s, b.gy + s, '#2dd4bf', 8);
    }
  });

  addRing(h.gx, h.gy, od.radius + 1.5, '#2dd4bf', 0.9);
  addRing(h.gx, h.gy, od.radius * 0.65, '#facc15', 0.55);
  addShake(6.5);
  burst(h.gx, h.gy, '#5eead4', 24);
  floater(h.gx, h.gy, '⚡ ORBITAL OVERDRIVE!', '#2dd4bf', { crit: true });
  emit('sfx', 'overdrive');
  notify('⚡ Orbital Overdrive! Vance shielded & all base turrets supercharged!', 'var(--xeno)');
  emit('defenseUpdated');
  return true;
}

/** Check if an alive Titanium Wall blocks the line between an alien and its target. */
function findBlockingWall(a, tx, ty, aliveB) {
  const dx = tx - a.gx, dy = ty - a.gy, dist = Math.hypot(dx, dy);
  if (dist < 0.1) return null;
  let closest = null, best = 999;
  for (const b of aliveB) {
    if (b.type !== 'wall') continue;
    const wx = b.gx + 0.5, wy = b.gy + 0.5;
    const dToAlien = Math.hypot(wx - a.gx, wy - a.gy);
    // Wall right next to alien OR sitting directly along the segment toward target
    const proj = ((wx - a.gx) * dx + (wy - a.gy) * dy) / dist;
    if (proj > -0.2 && proj < dist) {
      const perp = Math.abs((wx - a.gx) * (-dy / dist) + (wy - a.gy) * (dx / dist));
      if ((perp < 0.85 && dToAlien < Math.max(1.8, a.range + 0.4)) || dToAlien < 1.35) {
        if (dToAlien < best) { best = dToAlien; closest = b; }
      }
    }
  }
  return closest;
}

function hitDefenseBuilding(b, dmg, attackerType) {
  const def = session.defense;
  if (!def || b.hp <= 0) return;
  if (b.type === 'wall') def.wallHits++;
  b.shieldDelay = 4.0;
  b.hitFlash = 0.075;
  const s = BDEF[b.type].size / 2;
  const dealt = Math.max(1, Math.round(dmg));
  let rem = dealt;
  let shieldHit = false;
  if (b.shield > 0) {
    const abs = Math.min(b.shield, rem);
    b.shield -= abs;
    rem -= abs;
    shieldHit = true;
    burst(b.gx + s, b.gy + s, '#2dd4bf', 4);
  }
  floater(b.gx + s, b.gy + s, `-${dealt}`, shieldHit && rem === 0 ? '#2dd4bf' : '#fca5a5', { dur: 0.75 });
  if (rem > 0) {
    b.hp -= rem;
    if (b.hp <= 0) {
      b.hp = 0;
      addShake(b.type === 'hq' ? 8.0 : 5.0);
      burst(b.gx + s, b.gy + s, '#fb923c', 18);
      emit('sfx', 'boom');
    }
  }
  void attackerType;
}

let defHudTick = 0;
export function updateDefense(dt) {
  const def = session.defense;
  if (!def || def.ended) return;
  def.elapsed += dt;
  if (def.overdriveCd > 0) def.overdriveCd = Math.max(0, def.overdriveCd - dt);
  if (def.turretBoostTimer > 0) def.turretBoostTimer = Math.max(0, def.turretBoostTimer - dt);

  // 1. Warp in scheduled Xylar aliens on the outer perimeter
  const waveScale = 1 + (def.waveNum - 1) * 0.14;
  while (def.spawnQueue.length > 0 && def.spawnQueue[0].spawnAt <= def.elapsed) {
    const item = def.spawnQueue.shift();
    const spec = ALIEN_UNITS[item.type];
    const pt = randomPerimeterPoint();
    def.aliens.push({
      type: item.type, gx: pt.gx, gy: pt.gy,
      hp: Math.round(spec.hp * waveScale), maxHp: Math.round(spec.hp * waveScale),
      dmg: Math.round(spec.dmg * waveScale), range: spec.range, speed: spec.speed, rate: spec.rate,
      prefDef: !!spec.prefDef, prefHqRes: !!spec.prefHqRes, flying: !!spec.flying,
      bonusWall: spec.bonusWall || 1, splash: spec.splash || 0,
      col: spec.color, accent: spec.accent, cd: 0, phase: Math.random() * 6, face: 1
    });
    addRing(pt.gx, pt.gy, 1.7, spec.color, 0.5);
    burst(pt.gx, pt.gy, spec.accent, 8);
    emit('sfx', 'warp');
  }

  const aliveB = def.buildings.filter(b => b.hp > 0);
  const aliveA = def.aliens.filter(a => a.hp > 0);
  const hq = def.buildings.find(b => b.type === 'hq');
  const nonWallsAlive = aliveB.filter(b => b.type !== 'wall');

  // Integrity % & remaining enemies
  const totalMaxHp = def.buildings.reduce((acc, b) => acc + b.maxHp, 0) || 1;
  const totalCurHp = def.buildings.reduce((acc, b) => acc + Math.max(0, b.hp), 0);
  def.integrityPct = Math.round((totalCurHp / totalMaxHp) * 100);
  def.remaining = aliveA.length + def.spawnQueue.length;

  // Check end conditions
  if (!hq || hq.hp <= 0 || nonWallsAlive.length === 0) {
    finishDefense(false); return;
  }
  if (def.spawnQueue.length === 0 && aliveA.length === 0) {
    finishDefense(true); return;
  }

  // 2. Regenerate Aegis Plasma Shields & decay hit-flash / recoil on buildings
  aliveB.forEach(b => {
    if (b.flash > 0) b.flash = Math.max(0, b.flash - dt);
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt);
    if (b.recoil > 0) b.recoil = Math.max(0, b.recoil - dt * 7);
    if (b.shieldMax > 0 && b.shield < b.shieldMax) {
      b.shieldDelay = Math.max(0, b.shieldDelay - dt);
      if (b.shieldDelay <= 0) b.shield = Math.min(b.shieldMax, b.shield + b.shieldMax * 0.08 * dt);
    }
  });

  // 3. Alien AI (ground units respect walls; Vanguard Dropships fly straight over walls)
  aliveA.forEach(a => {
    a.phase += dt * 9;
    a.cd = Math.max(0, a.cd - dt);
    if (a.hitFlash > 0) a.hitFlash = Math.max(0, a.hitFlash - dt);

    let cands = nonWallsAlive.length ? nonWallsAlive : aliveB;
    if (a.prefDef) {
      const defs = aliveB.filter(b => DEFENSE_TYPES.includes(b.type));
      if (defs.length) cands = defs;
    } else if (a.prefHqRes) {
      const res = aliveB.filter(b => RESOURCE_TYPES.includes(b.type));
      if (res.length) cands = res;
    }
    let target = null, bestD = 999;
    cands.forEach(b => {
      const s = BDEF[b.type].size / 2;
      const d = Math.hypot(b.gx + s - a.gx, b.gy + s - a.gy);
      if (d < bestD) { bestD = d; target = b; }
    });
    if (!target) return;

    const ts = BDEF[target.type].size / 2;
    let tx = target.gx + ts, ty = target.gy + ts;
    if (!a.flying) {
      const wall = findBlockingWall(a, tx, ty, aliveB);
      if (wall) {
        target = wall; tx = wall.gx + 0.5; ty = wall.gy + 0.5;
        bestD = Math.hypot(tx - a.gx, ty - a.gy);
      }
    }

    if (bestD > a.range) {
      a.gx += (tx - a.gx) / bestD * a.speed * dt;
      a.gy += (ty - a.gy) / bestD * a.speed * dt;
      a.face = (tx - a.gx) - (ty - a.gy) > 0 ? 1 : -1;
    } else if (a.cd <= 0) {
      a.cd = a.rate;
      const dealt = target.type === 'wall' ? Math.round(a.dmg * a.bonusWall) : a.dmg;
      emit('sfx', a.type === 'hovertank' ? 'mortar' : 'laser');
      const sp = gridToIso(a.gx, a.gy), ep = gridToIso(tx, ty);
      addProjectile({
        sx: sp.x, sy: sp.y - (a.flying ? 26 : 12), ex: ep.x, ey: ep.y - 14, t: 0,
        dur: a.type === 'hovertank' ? 0.28 : 0.14,
        col: a.type === 'skitter' ? '#2dd4bf' : '#c084fc',
        r: a.type === 'hovertank' ? 5.5 : 3.4,
        onHit: () => {
          hitDefenseBuilding(target, dealt, a.type);
          if (a.splash) {
            aliveB.forEach(ob => {
              if (ob !== target && ob.hp > 0 && Math.hypot(ob.gx - target.gx, ob.gy - target.gy) <= a.splash + 1) {
                hitDefenseBuilding(ob, Math.round(dealt * 0.45), a.type);
              }
            });
          }
        }
      });
    }
  });

  // 4. Player Defense Turrets AI (real range, upgrade tiers, Xeno-Capacitor Overclock, Overdrive boost)
  const capLvl = getAlienTechLvl(state, 'capacitor');
  const capFireMult = (1 + capLvl * 0.18) * (def.turretBoostTimer > 0 ? 1.55 : 1);
  aliveB.forEach(b => {
    const d = BDEF[b.type];
    if (!d.dmg) return;
    b.cd = Math.max(0, b.cd - dt);
    const s = d.size / 2;
    let target = null, bestD = d.range;
    aliveA.forEach(a => {
      if (b.type === 'mortar' && a.flying) return; // Laser & Railgun counter Dropships; Mortar hits ground
      const dist = Math.hypot(a.gx - (b.gx + s), a.gy - (b.gy + s));
      if (dist < bestD) { bestD = dist; target = a; }
    });
    if (target) {
      const a0 = gridToIso(b.gx + s, b.gy + s), z = gridToIso(target.gx, target.gy);
      b.aim = Math.atan2((z.y - a0.y) * 2, z.x - a0.x);
    }
    if (!target || b.cd > 0) return;
    b.cd = d.rate / capFireMult;
    b.flash = 0.15;
    b.recoil = 1.0;
    def.turretShots++;
    const dmg = Math.round(d.dmg * (1 + (b.level - 1) * 0.35));
    const sp = gridToIso(b.gx + s, b.gy + s), ep = gridToIso(target.gx, target.gy);
    emit('sfx', b.type === 'mortar' ? 'mortar' : b.type === 'railgun' ? 'railgun' : 'laser');
    if (b.type === 'railgun') addShake(3.2);
    const tracerCol = capLvl > 0 ? '#2dd4bf' : (b.type === 'mortar' ? '#fb923c' : b.type === 'railgun' ? '#38bdf8' : '#f43f5e');
    addProjectile({
      sx: sp.x, sy: sp.y - 22, ex: ep.x, ey: ep.y - (target.flying ? 22 : 9), t: 0,
      dur: b.type === 'mortar' ? 0.34 : 0.12,
      col: tracerCol, r: b.type === 'mortar' ? 6 : capLvl > 0 ? 4.2 : 3.5,
      onHit: () => {
        if (b.type === 'mortar') {
          addShake(4.5);
          burst(target.gx, target.gy, tracerCol, 12);
          def.aliens.forEach(oa => {
            if (oa.hp > 0 && !oa.flying && Math.hypot(oa.gx - target.gx, oa.gy - target.gy) <= d.splash) {
              const wasAlive = oa.hp > 0;
              damageUnit(oa, dmg);
              if (wasAlive && oa.hp <= 0) def.killed++;
            }
          });
        } else {
          const wasAlive = target.hp > 0;
          damageUnit(target, dmg, null, b.type === 'railgun');
          if (wasAlive && target.hp <= 0) def.killed++;
        }
      }
    });
  });

  // 5. Commander Vance Active Base Defense AI
  const h = def.hero;
  if (h && h.hp > 0) {
    h.phase += dt * 9;
    h.cd = Math.max(0, h.cd - dt);
    if (h.overdriveTimer > 0) h.overdriveTimer = Math.max(0, h.overdriveTimer - dt);
    if (h.buffTimer > 0) {
      h.buffTimer = Math.max(0, h.buffTimer - dt);
      if (h.buffTimer === 0) { h.fireMult = 1; h.speedMult = 1; h.shield = 0; h.shieldMax = 0; }
    }
    let target = null, bestD = 999;
    aliveA.forEach(a => {
      const dist = Math.hypot(a.gx - h.gx, a.gy - h.gy);
      if (dist < bestD) { bestD = dist; target = a; }
    });
    if (target) {
      const spd = h.speed * (h.speedMult || 1);
      const rate = h.rate / (h.fireMult || 1);
      if (bestD > h.range) {
        h.gx += (target.gx - h.gx) / bestD * spd * dt;
        h.gy += (target.gy - h.gy) / bestD * spd * dt;
        h.face = (target.gx - h.gx) - (target.gy - h.gy) > 0 ? 1 : -1;
      } else if (h.cd <= 0) {
        h.cd = rate;
        emit('sfx', 'railgun');
        const sp = gridToIso(h.gx, h.gy), ep = gridToIso(target.gx, target.gy);
        addProjectile({
          sx: sp.x, sy: sp.y - 14, ex: ep.x, ey: ep.y - (target.flying ? 22 : 9), t: 0, dur: 0.13,
          col: h.overdriveTimer > 0 ? '#2dd4bf' : h.col, r: 4.5,
          onHit: () => {
            const wasAlive = target.hp > 0;
            damageUnit(target, h.dmg);
            if (wasAlive && target.hp <= 0) def.killed++;
          }
        });
      }
    }
  }

  defHudTick += dt;
  if (defHudTick >= 0.25) { defHudTick = 0; emit('defenseUpdated'); }
}

export function finishDefense(victory) {
  const def = session.defense;
  if (!def || def.ended) return;
  def.ended = true;
  def.victory = victory;
  state.defense.threat = 0;

  // Auto-repair burst across all damaged buildings (buildings are never permanently deleted!)
  def.buildings.forEach(b => {
    if (b.hp < b.maxHp) {
      const s = BDEF[b.type].size / 2;
      burst(b.gx + s, b.gy + s, '#34d399', 10);
    }
  });

  if (victory) {
    const mult = getXenoYieldMult(state);
    const rewards = {
      xeno: Math.round((6 + def.waveNum * 3) * mult),
      reg: 180 + def.waveNum * 95,
      hel: 120 + def.waveNum * 65
    };
    addResources(rewards);
    state.defense.wave = Math.max(state.defense.wave || 0, def.waveNum);
    state.defense.wins = (state.defense.wins || 0) + 1;
    addXP(45 + def.waveNum * 15);
    emit('sfx', 'fanfare');
    def.summary = { victory: true, rewards, waveNum: def.waveNum };
    emit('defenseFinished', def);
  } else {
    // Defeat: partial salvage loss + 3-minute Orbital Shield grace period, zero buildings deleted
    const lossReg = Math.floor(state.reg * 0.12);
    const lossHel = Math.floor(state.hel * 0.12);
    state.reg = Math.max(0, state.reg - lossReg);
    state.hel = Math.max(0, state.hel - lossHel);
    state.defense.shieldUntil = Date.now() + 180000;
    emit('sfx', 'error');
    def.summary = { victory: false, loss: { reg: lossReg, hel: lossHel }, waveNum: def.waveNum };
    emit('defenseFinished', def);
  }
  emit('changed');
}

export function closeDefense() {
  session.defense = null;
  session.mode = 'city';
  emit('defenseClosed');
}
