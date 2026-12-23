/* ============================================================================
   combat.js — combat engines.
   Milestone 1: offensive planetary raids (ported from the prototype).
   Milestone 3 adds the home-base Alien Defense Waves to this module.
   ============================================================================ */
import { GRID, BDEF, TROOPS } from './config.js';
import { state, session, emit, notify, addXP, addResources } from './state.js';
import { burst, floater, addProjectile } from './renderer.js';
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
  session.mode = 'raid';
  session.raid = {
    planet, buildings: bList, totalB: bList.length, destroyed: 0, hqDown: false,
    units: [], armyLeft: { ...state.army }, lootReg: 0, lootHel: 0,
    stars: 0, timer: 120, ended: false,
    selectedTroop: Object.keys(TROOPS).find(k => (state.army[k] || 0) > 0) || 'marine'
  };
  emit('sfx', 'fanfare');
  emit('raidStarted', session.raid);
  updateRaidStats();
}

export function selectTroop(k) { if (session.raid) { session.raid.selectedTroop = k; emit('raidTray'); } }

/** Deploy the selected troop at a world grid position (must be outside the red zone). */
export function deployTroopAt(gx, gy) {
  const raid = session.raid;
  if (!raid || raid.ended) return;
  if (gx >= 4 && gx < GRID - 4 && gy >= 4 && gy < GRID - 4) { notify('Deploy outside the red restricted zone!', 'var(--danger)'); return; }
  if (gx < 0 || gy < 0 || gx > GRID || gy > GRID) return;
  const k = raid.selectedTroop;
  if ((raid.armyLeft[k] || 0) <= 0) { notify('No units of this type left!', 'var(--danger)'); return; }
  raid.armyLeft[k]--;
  state.army[k] = Math.max(0, (state.army[k] || 0) - 1);
  const t = TROOPS[k], mult = 1 + ((state.troopLvl[k] || 1) - 1) * 0.25;
  raid.units.push({
    type: k, gx, gy, hp: Math.round(t.hp * mult), maxHp: Math.round(t.hp * mult),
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
  fxClear();
  emit('raidClosed');
}
function fxClear() { /* projectiles are short-lived and clear themselves */ }

// ---------------------------------------------------------------------------
// Raid simulation
// ---------------------------------------------------------------------------
export function updateRaid(dt) {
  const raid = session.raid;
  if (!raid || raid.ended) return;
  raid.timer = Math.max(0, raid.timer - dt);
  const aliveB = raid.buildings.filter(b => b.hp > 0);
  const aliveU = raid.units.filter(u => u.hp > 0);
  const remArmy = Object.values(raid.armyLeft).reduce((a, b) => a + b, 0);
  if (raid.timer <= 0 || aliveB.length === 0 || (aliveU.length === 0 && remArmy === 0)) { finishRaid(); return; }

  // --- Unit AI ---
  aliveU.forEach(u => {
    u.phase += dt * 9;
    u.cd = Math.max(0, u.cd - dt);
    let cands = aliveB;
    if (u.prefDef) { const defs = aliveB.filter(b => DEFENSE_TYPES.includes(b.type)); if (defs.length) cands = defs; }
    else { const nw = aliveB.filter(b => b.type !== 'wall'); if (nw.length) cands = nw; }
    let target = null, bestD = 999;
    cands.forEach(b => {
      const s = BDEF[b.type].size / 2, d = Math.hypot(b.gx + s - u.gx, b.gy + s - u.gy);
      if (d < bestD) { bestD = d; target = b; }
    });
    if (!target) return;
    if (!u.flying && bestD > u.range) { // ground troops chew through blocking walls
      const wall = aliveB.find(b => b.type === 'wall' && Math.hypot(b.gx + 0.5 - u.gx, b.gy + 0.5 - u.gy) < 1.5);
      if (wall) { target = wall; bestD = Math.hypot(wall.gx + 0.5 - u.gx, wall.gy + 0.5 - u.gy); }
    }
    const s = BDEF[target.type].size / 2, tx = target.gx + s, ty = target.gy + s;
    if (bestD > u.range) {
      u.gx += (tx - u.gx) / bestD * u.speed * dt; u.gy += (ty - u.gy) / bestD * u.speed * dt;
      u.face = (tx - u.gx) - (ty - u.gy) > 0 ? 1 : -1;
    } else if (u.cd <= 0) {
      u.cd = u.rate;
      emit('sfx', 'laser');
      const sp = gridToIso(u.gx, u.gy), ep = gridToIso(tx, ty);
      addProjectile({
        sx: sp.x, sy: sp.y - 12, ex: ep.x, ey: ep.y - 14, t: 0, dur: 0.14, col: u.col, r: u.splash ? 5 : 3,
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
    if (target) { // swing the barrel toward the target in screen space (iso y is squashed 2:1)
      const a = gridToIso(b.gx + s, b.gy + s), z = gridToIso(target.gx, target.gy);
      b.aim = Math.atan2((z.y - a.y) * 2, z.x - a.x);
    }
    if (!target || b.cd > 0) return;
    b.cd = d.rate;
    const dmg = Math.round(d.dmg * (1 + (b.level - 1) * 0.35));
    const sp = gridToIso(b.gx + s, b.gy + s), ep = gridToIso(target.gx, target.gy);
    emit('sfx', b.type === 'mortar' ? 'mortar' : 'laser');
    addProjectile({
      sx: sp.x, sy: sp.y - 22, ex: ep.x, ey: ep.y - 8, t: 0, dur: b.type === 'mortar' ? 0.38 : 0.13,
      col: b.type === 'mortar' ? '#fb923c' : b.type === 'railgun' ? '#38bdf8' : '#f43f5e', r: b.type === 'mortar' ? 6 : 3.5,
      onHit: () => {
        if (b.type === 'mortar') {
          burst(target.gx, target.gy, '#fb923c', 12);
          raid.units.forEach(ou => { if (ou.hp > 0 && Math.hypot(ou.gx - target.gx, ou.gy - target.gy) <= d.splash) { ou.hp -= dmg; if (ou.hp <= 0) burst(ou.gx, ou.gy, ou.col, 8); } });
        } else { target.hp -= dmg; if (target.hp <= 0) burst(target.gx, target.gy, target.col, 8); }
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
