/* ============================================================================
   combat.js — combat engines.
   Offensive planetary raids with Commander Vance Hero deployment &
   manual Orbital Overdrive ability (shield + fire-rate & speed aura).
   (Milestone 3 adds home-base Alien Defense Waves to this module.)
   ============================================================================ */
import { GRID, BDEF, TROOPS } from './config.js';
import { state, session, emit, notify, addXP, addResources, hasHeroPad, getHeroStats } from './state.js';
import { burst, floater, addProjectile, addRing } from './renderer.js';
import { gridToIso } from './isoMath.js';

const DEFENSE_TYPES = ['laser', 'mortar', 'railgun'];

// ---------------------------------------------------------------------------
// Offensive raid lifecycle
// ---------------------------------------------------------------------------
export function startPlanetRaid(planet) {
  const bList = planet.layout.map((item, idx) => {
    const d = BDEF[item.t];
    const maxHp = Math.round(d.hp * (1 + (item.l - 1) * 0.45));
    return {
      id: idx + 1, type: item.t, gx: item.gx, gy: item.gy, level: item.l,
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
  emit('sfx', 'fanfare');
  emit('raidStarted', session.raid);
  updateRaidStats();
}

export function selectTroop(k) {
  if (session.raid) { session.raid.selectedTroop = k; emit('raidTray'); }
}

/** Trigger Commander Vance's Orbital Overdrive ability during battle. */
export function triggerOrbitalOverdrive() {
  const raid = session.raid;
  if (!raid || raid.ended) return false;
  const h = raid.hero;
  if (!h || h.hp <= 0) { notify('Deploy Commander Vance first!', 'var(--danger)'); return false; }
  if (raid.overdriveCd > 0) { notify(`Orbital Overdrive recharging (${Math.ceil(raid.overdriveCd)}s)`, 'var(--muted)'); return false; }

  const suit = getHeroStats(state);
  const od = suit.overdrive;
  h.overdriveTimer = od.duration;
  raid.overdriveCd = od.cooldown;

  // Apply shield + fire-rate & movement speed boost to Vance and all nearby troops
  let boosted = 0;
  raid.units.forEach(u => {
    if (u.hp <= 0) return;
    if (u === h || Math.hypot(u.gx - h.gx, u.gy - h.gy) <= od.radius) {
      u.shield = od.shield;
      u.shieldMax = od.shield;
      u.buffTimer = od.duration;
      u.fireMult = od.fireMult;
      u.speedMult = od.speedMult;
      burst(u.gx, u.gy, '#2dd4bf', 8);
      boosted++;
    }
  });

  // Radial VFX shockwaves + sci-fi audio
  addRing(h.gx, h.gy, od.radius, '#2dd4bf', 0.85);
  addRing(h.gx, h.gy, od.radius * 0.65, '#facc15', 0.55);
  burst(h.gx, h.gy, '#5eead4', 24);
  floater(h.gx, h.gy, '⚡ ORBITAL OVERDRIVE!', '#2dd4bf');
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

  // Deploy Commander Vance Hero (persistent — never permanently lost after a raid)
  if (k === 'hero') {
    if (!raid.heroReady) { notify('Commander Vance is already deployed!', 'var(--danger)'); return; }
    const suit = getHeroStats(state);
    const hero = {
      isHero: true, type: 'hero', suitLvl: suit.lvl, gx, gy,
      hp: suit.hp, maxHp: suit.hp, shield: 0, shieldMax: 0,
      dmg: suit.dmg, range: suit.range, speed: suit.speed, rate: suit.rate,
      prefDef: false, flying: false, splash: suit.lvl >= 4 ? 1.1 : 0,
      col: suit.color, cd: 0, phase: 0, face: 1,
      overdriveTimer: 0, buffTimer: 0, fireMult: 1, speedMult: 1,
      odRadius: suit.overdrive.radius
    };
    raid.heroReady = false;
    raid.hero = hero;
    raid.overdriveCd = 0;
    raid.units.push(hero);
    addRing(gx, gy, 2.4, suit.color, 0.55);
    burst(gx, gy, suit.color, 18);
    floater(gx, gy, `🦾 CMDR. VANCE (LV.${suit.lvl})`, '#facc15');
    emit('sfx', 'upgrade');
    // Auto-select next available troop so player can keep tapping to drop infantry
    const nextTroop = Object.keys(TROOPS).find(tk => (raid.armyLeft[tk] || 0) > 0);
    if (nextTroop) raid.selectedTroop = nextTroop;
    emit('raidTray');
    return;
  }

  if ((raid.armyLeft[k] || 0) <= 0) { notify('No units of this type left!', 'var(--danger)'); return; }
  raid.armyLeft[k]--;
  state.army[k] = Math.max(0, (state.army[k] || 0) - 1);
  const t = TROOPS[k], mult = 1 + ((state.troopLvl[k] || 1) - 1) * 0.25;
  raid.units.push({
    type: k, gx, gy, hp: Math.round(t.hp * mult), maxHp: Math.round(t.hp * mult),
    shield: 0, shieldMax: 0, buffTimer: 0, fireMult: 1, speedMult: 1,
    dmg: Math.round(t.dmg * mult), range: t.range, speed: t.speed, rate: t.rate,
    prefDef: t.prefDef, flying: t.flying, splash: t.splash || 0, col: t.color, cd: 0, phase: Math.random() * 6, face: 1
  });
  emit('sfx', 'click'); burst(gx, gy, '#34d399', 8);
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
  raid.ended = true;
  addResources({ reg: raid.lootReg, hel: raid.lootHel });
  const p = raid.planet;
  const prev = state.planets[p.id] ? state.planets[p.id].stars : 0;
  let firstConq = false;
  if (raid.stars > prev) {
    if (prev === 0 && raid.stars >= 1) {
      firstConq = true;
      addResources({ xeno: p.xeno || 0 });
      addXP(60);
      emit('planetConquered', p);
    }
    state.planets[p.id] = { stars: raid.stars };
  }
  if (raid.stars >= 1) emit('sfx', 'fanfare');
  emit('raidFinished', raid, firstConq);
  emit('changed');
}

export function closeRaid() {
  session.raid = null; session.mode = 'city';
  emit('raidClosed');
}

/** Apply damage to a unit, absorbing through its Orbital Overdrive energy shield first. */
function damageUnit(u, dmg) {
  if (u.hp <= 0) return;
  let rem = dmg;
  if (u.shield > 0) {
    const absorbed = Math.min(u.shield, rem);
    u.shield -= absorbed;
    rem -= absorbed;
    if (u.shield <= 0) { u.shield = 0; u.shieldMax = 0; burst(u.gx, u.gy, '#2dd4bf', 6); }
  }
  if (rem > 0) {
    u.hp -= rem;
    if (u.hp <= 0) {
      u.hp = 0;
      burst(u.gx, u.gy, u.col, u.isHero ? 18 : 8);
      if (u.isHero) {
        floater(u.gx, u.gy, 'VANCE EVACUATED', '#facc15');
        emit('raidTray');
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Raid simulation
// ---------------------------------------------------------------------------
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

  // --- Unit AI ---
  aliveU.forEach(u => {
    u.phase += dt * 9;
    u.cd = Math.max(0, u.cd - dt);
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
    if (!u.flying && bestD > u.range) {
      const wall = aliveB.find(b => b.type === 'wall' && Math.hypot(b.gx + 0.5 - u.gx, b.gy + 0.5 - u.gy) < 1.5);
      if (wall) { target = wall; bestD = Math.hypot(wall.gx + 0.5 - u.gx, wall.gy + 0.5 - u.gy); }
    }
    const s = BDEF[target.type].size / 2, tx = target.gx + s, ty = target.gy + s;
    if (bestD > u.range) {
      u.gx += (tx - u.gx) / bestD * spd * dt; u.gy += (ty - u.gy) / bestD * spd * dt;
      u.face = (tx - u.gx) - (ty - u.gy) > 0 ? 1 : -1;
    } else if (u.cd <= 0) {
      u.cd = rate;
      emit('sfx', u.isHero ? 'railgun' : 'laser');
      const sp = gridToIso(u.gx, u.gy), ep = gridToIso(tx, ty);
      addProjectile({
        sx: sp.x, sy: sp.y - 12, ex: ep.x, ey: ep.y - 14, t: 0, dur: 0.14,
        col: u.overdriveTimer > 0 ? '#2dd4bf' : u.col, r: u.isHero ? 4.8 : u.splash ? 5 : 3,
        onHit: () => {
          hitRaidBuilding(target, u.dmg);
          if (u.splash) aliveB.forEach(ob => { if (ob !== target && ob.hp > 0 && Math.hypot(ob.gx - target.gx, ob.gy - target.gy) <= u.splash + 1) hitRaidBuilding(ob, u.dmg * 0.5); });
        }
      });
    }
  });

  // --- Enemy turret AI ---
  aliveB.forEach(b => {
    const d = BDEF[b.type];
    if (!d.dmg) return;
    b.cd = Math.max(0, b.cd - dt);
    const s = d.size / 2;
    let target = null, bestD = d.range;
    aliveU.forEach(u => { const dist = Math.hypot(u.gx - (b.gx + s), u.gy - (b.gy + s)); if (dist < bestD) { bestD = dist; target = u; } });
    if (target) {
      const a = gridToIso(b.gx + s, b.gy + s), z = gridToIso(target.gx, target.gy);
      b.aim = Math.atan2((z.y - a.y) * 2, z.x - a.x);
    }
    if (!target || b.cd > 0) return;
    b.cd = d.rate;
    const dmg = Math.round(d.dmg * (1 + (b.level - 1) * 0.35));
    const sp = gridToIso(b.gx + s, b.gy + s), ep = gridToIso(target.gx, target.gy);
    emit('sfx', b.type === 'mortar' ? 'mortar' : b.type === 'railgun' ? 'railgun' : 'laser');
    addProjectile({
      sx: sp.x, sy: sp.y - 22, ex: ep.x, ey: ep.y - 8, t: 0, dur: b.type === 'mortar' ? 0.38 : 0.13,
      col: b.type === 'mortar' ? '#fb923c' : b.type === 'railgun' ? '#38bdf8' : '#f43f5e', r: b.type === 'mortar' ? 6 : 3.5,
      onHit: () => {
        if (b.type === 'mortar') {
          burst(target.gx, target.gy, '#fb923c', 12);
          raid.units.forEach(ou => { if (ou.hp > 0 && Math.hypot(ou.gx - target.gx, ou.gy - target.gy) <= d.splash) damageUnit(ou, dmg); });
        } else {
          damageUnit(target, dmg);
        }
      }
    });
  });
  updateRaidStats();
}

function hitRaidBuilding(b, dmg) {
  const raid = session.raid;
  if (!raid || b.hp <= 0) return;
  b.hp -= dmg;
  if (b.hp <= 0) {
    b.hp = 0; raid.destroyed++;
    if (b.type === 'hq') raid.hqDown = true;
    raid.lootReg += b.lootReg; raid.lootHel += b.lootHel;
    const s = BDEF[b.type].size / 2;
    burst(b.gx + s, b.gy + s, '#fbbf24', 18);
    floater(b.gx + s, b.gy + s, `+${b.lootReg}⛏ +${b.lootHel}⚗`, '#fbbf24');
    emit('sfx', 'boom');
    updateRaidStats();
  }
}
