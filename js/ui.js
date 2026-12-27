/* ============================================================================
   ui.js — all DOM work: HUD, Alien Threat Meter, modals (Shop, Army, Hero
   Exo-Suit, Human/Alien Research Lab, Galaxy, Logs), action bar, Orbital
   Lighting toggle, dialogue box, toasts, ARIA tips / Krall comms, and
   Raid + Home-Base Defense Wave HUDs.
   ============================================================================ */
import { BDEF, TROOPS, HERO_SUIT, ALIEN_TECH, PLANETS, GALAXY_ACTS, DEPTS, OBSTACLES, RESOURCES, buildingLabel } from './config.js';
import { state, session, on, saveGame, countB, getHqLvl, getStarportLvl, hasJumpgate, hasHeroPad, getHeroStats, getAlienTechLvl, getXenoYieldMult, totalArmy, getArmyUsed, getArmyCap, getStorageCaps, getPower, getPopCap, getBuilderStats, getCommanderProfile, addXP, exportSaveJson, importSave } from './state.js';
import { SFX } from './audio.js';
import { zoomBy, recenterCamera } from './isoMath.js';
import { scene } from './entities.js';
import { startPlacing, startMoving, cancelPlacement, collectBuilding, collectAll, startUpgrade, upgradeInfo, rushBuild, rushCost, rushClear, startClear, placementBlocker, claimTribute, upgradeHeroSuit, researchAlienTech } from './city.js';
import { startPlanetRaid, startWarpRaid, startPvpRaid, selectTroop, triggerOrbitalOverdrive, finishRaid, closeRaid, startDefenseWave, finishDefense, closeDefense } from './combat.js';
import { SPEAKERS, DIALOGUES, LORE, OBJECTIVES, CHAPTERS, currentObjective, objectiveDone, claimObjective } from './story.js';
import { drawPortrait } from './portraits.js';
import { BIOMES, biomeUnlocked, startExpedition } from './expedition3d.js';
import { cloud, signInWithGoogle, signInWithEmail, signUpWithEmail, sendPasswordReset, signOutCloud, syncNow, resolveConflict, updateCommanderCallsign, fetchLeaderboard, fetchPvpBases } from './cloudSave.js';

const $ = id => document.getElementById(id);
let activeDept = 'civic';
let activeLabTab = 'human'; // 'human' | 'alien'
let activeGalaxyAct = 1;    // 1 (Moon) | 2 (Solar System) | 3 (Deep Space) | 'commanders'
let selectedWarpTier = 1;
let activeLbTab = 'leaderboard'; // 'leaderboard' | 'pvp'
let activeLbSort = 'powerScore'; // 'powerScore' | 'warpHighest' | 'totalStars' | 'pvpWins'

// ---------------------------------------------------------------------------
// Toasts & modals
// ---------------------------------------------------------------------------
export function toast(msg, col = 'var(--gem)') {
  const el = document.createElement('div');
  el.className = 'toast'; el.style.borderLeftColor = col; el.textContent = msg;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3200);
  while ($('toasts').children.length > 5) $('toasts').firstChild.remove();
}

export function openModal(id) {
  SFX.uiOpen();
  $(id).classList.add('open');
  if (id === 'modal-shop') renderShop();
  if (id === 'modal-army') renderArmyModal();
  if (id === 'modal-hero') renderHeroModal();
  if (id === 'modal-lab') renderLabModal();
  if (id === 'modal-galaxy') {
    const maxWarp = Math.max(1, ((state.warp && state.warp.highest) || 0) + 1);
    if (selectedWarpTier < 1 || selectedWarpTier > maxWarp) selectedWarpTier = maxWarp;
    renderGalaxyModal();
  }
  if (id === 'modal-leaderboard') renderCommandersHub($('lb-body'), 'modal-leaderboard');
  if (id === 'modal-logs') { renderLogs(); $('btn-logs').classList.remove('new'); }
  if (id === 'modal-account') renderAccountModal();
}
export function closeModal(id) { $(id).classList.remove('open'); }

export function syncUtilityButtons() {
  const eclipse = state.settings && state.settings.lighting === 'eclipse';
  const lBtn = $('btn-lighting');
  if (lBtn) {
    lBtn.textContent = eclipse ? '🌒' : '☀️';
    lBtn.classList.toggle('btn-purple', eclipse);
    lBtn.title = eclipse ? 'Orbital Lighting: Earthshine Eclipse (tap for Lunar Day)' : 'Orbital Lighting: Lunar Day (tap for Earthshine Eclipse)';
  }
  const mBtn = $('btn-mute');
  if (mBtn) mBtn.textContent = SFX.muted ? '🔇' : '🔊';
  const rBtn = $('btn-motion');
  if (rBtn) {
    const rm = !!(state.settings && state.settings.reducedMotion);
    rBtn.textContent = rm ? '🧊' : '🎞️';
    rBtn.classList.toggle('btn-cyan', rm);
    rBtn.title = rm ? 'Reduced Motion: ON (screen shake & bounce disabled)' : 'Motion Effects: Full (tap for Reduced Motion)';
  }
}

// ---------------------------------------------------------------------------
// HUD (Resources, Stats, Campaign Objectives, Alien Threat Meter)
// ---------------------------------------------------------------------------
export function updateHUD() {
  const caps = getStorageCaps(state);
  $('ui-lvl').textContent = state.level;
  const cmdNameEl = document.querySelector('.cmd-name');
  if (cmdNameEl) {
    const label = (state.commanderName && state.commanderName.trim()) || 'CMDR. VANCE';
    cmdNameEl.textContent = `${label.toUpperCase()} • AEGIS BASE`;
  }
  $('ui-xp-fill').style.width = `${Math.min(100, (state.xp / (state.level * 100)) * 100)}%`;
  $('ui-reg').innerHTML = `${Math.floor(state.reg)} <span class="max">/ ${caps.reg}</span>`;
  $('ui-hel').innerHTML = `${Math.floor(state.hel)} <span class="max">/ ${caps.hel}</span>`;
  $('ui-xeno').innerHTML = `${Math.floor(state.xeno)} <span class="max">/ ${caps.xeno}</span>`;
  $('bar-reg').style.width = `${Math.min(100, state.reg / caps.reg * 100)}%`;
  $('bar-hel').style.width = `${Math.min(100, state.hel / caps.hel * 100)}%`;
  $('bar-xeno').style.width = `${Math.min(100, state.xeno / caps.xeno * 100)}%`;

  $('ui-pop').textContent = `${scene.citizens.length}/${getPopCap(state)}`;
  const pwr = getPower(state), pEl = $('ui-pwr');
  pEl.textContent = `${pwr.used}/${pwr.cap}`; pEl.style.color = pwr.used > pwr.cap ? 'var(--danger)' : '#fff';
  const eng = getBuilderStats(state);
  $('ui-eng').textContent = `${eng.free}/${eng.total}`;
  $('ui-army').textContent = `${getArmyUsed(state)}/${getArmyCap(state)}`;
  $('badge-tribute').style.display = (state.tributeReg >= 10 || state.tributeHel >= 10 || (state.tributeXeno || 0) >= 1) ? 'block' : 'none';

  // Objective tracker
  const box = $('mission-box');
  const tBox = $('threat-box');
  if (session.mode !== 'city') {
    box.style.display = 'none';
    if (tBox) tBox.style.display = 'none';
    return;
  }
  box.style.display = 'block';
  const o = currentObjective();
  if (!o) {
    const hi = (state.warp && state.warp.highest) || 0;
    $('m-tag').textContent = '🏆 CAMPAIGN COMPLETE • ENDLESS WARP MASTERY';
    $('m-desc').textContent = hi > 0 ? `Archon Krall defeated • Highest Warp Tier: T${hi}` : 'Archon Krall defeated! Launch Uncharted Sector Warp Raids in Act 3!';
    $('m-rew').textContent = ''; $('btn-claim-m').style.display = 'none'; box.classList.remove('done');
  } else {
    const done = objectiveDone(), ch = CHAPTERS.find(c => c.id === o.chapter);
    $('m-tag').textContent = `📡 ${ch ? ch.title.toUpperCase() : 'OBJECTIVE'} • ${state.story.objIdx + 1}/${OBJECTIVES.length}`;
    $('m-desc').textContent = o.text;
    $('m-rew').textContent = 'Reward: ' + Object.entries(o.reward).map(([k, v]) => `+${v}${RESOURCES[k].icon}`).join(' ');
    $('btn-claim-m').style.display = done ? 'inline-flex' : 'none';
    box.classList.toggle('done', done);
  }

  // Alien Threat Meter & Intercept Raid button
  if (tBox && state.defense) {
    tBox.style.display = 'block';
    const now = Date.now();
    const shieldRem = Math.max(0, Math.ceil(((state.defense.shieldUntil || 0) - now) / 1000));
    const threat = Math.round(state.defense.threat || 0);
    const nextW = (state.defense.wave || 0) + 1;
    if (shieldRem > 0) {
      const m = Math.floor(shieldRem / 60), s = shieldRem % 60;
      $('threat-lbl').innerHTML = `🛡️ SHIELD GRACE • <strong id="threat-val">${m}:${s < 10 ? '0' : ''}${s}</strong>`;
      $('threat-fill').style.width = '100%';
      $('threat-fill').className = 'threat-fill shield';
    } else {
      $('threat-lbl').innerHTML = `👾 XYLAR THREAT (W${nextW}) • <strong id="threat-val">${threat}%</strong>`;
      $('threat-fill').style.width = `${threat}%`;
      $('threat-fill').className = 'threat-fill';
    }
    tBox.classList.toggle('high', shieldRem === 0 && threat >= 80);
  }
}

// ---------------------------------------------------------------------------
// Shop / Army / Hero Exo-Suit / Lab (Human + Alien Tech) / Galaxy / Logs
// ---------------------------------------------------------------------------
function costsHtml(d) {
  return `${d.costReg ? `<span style="color:var(--gold)">⛏ ${d.costReg}</span>` : ''}
    ${d.costHel ? `<span style="color:var(--helium)">⚗ ${d.costHel}</span>` : ''}
    ${d.costXeno ? `<span style="color:var(--xeno)">💠 ${d.costXeno}</span>` : ''}
    ${d.pwrUse ? `<span style="color:var(--green)">⚡ -${d.pwrUse}</span>` : ''}
    ${d.pwrGen ? `<span style="color:var(--green)">⚡ +${d.pwrGen}</span>` : ''}
    ${d.time ? `<span style="color:var(--muted)">⏱ ${d.time}s</span>` : ''}`;
}

function renderShop() {
  const tabs = $('shop-tabs'); tabs.innerHTML = '';
  DEPTS.forEach(d => {
    const btn = document.createElement('button');
    btn.className = `tab-btn ${activeDept === d.id ? 'active' : ''}`; btn.textContent = d.name;
    btn.onclick = () => { activeDept = d.id; SFX.click(); renderShop(); };
    tabs.appendChild(btn);
  });
  const grid = $('shop-cards'); grid.innerHTML = '';
  Object.entries(BDEF).forEach(([key, d]) => {
    if (d.dept !== activeDept || key === 'hq') return;
    const cur = countB(state, key), why = placementBlocker(key);
    const card = document.createElement('div'); card.className = 'card';
    card.innerHTML = `
      <div><div class="card-h"><span>${d.icon} ${d.name}</span><span style="font-size:11px; color:var(--muted)">${cur}/${d.max}</span></div>
      <div class="card-d">${d.desc}</div></div>
      <div><div class="costs" style="margin-bottom:8px;">${costsHtml(d)}</div>
      <button class="btn btn-sm btn-cyan" style="width:100%; justify-content:center;" ${why ? 'disabled' : ''}>${why || 'Place in Base'}</button></div>`;
    card.querySelector('button').onclick = () => { closeModal('modal-shop'); startPlacing(key); };
    grid.appendChild(card);
  });
}

function renderArmyModal() {
  const used = getArmyUsed(state), cap = getArmyCap(state);
  $('m-army-cap').textContent = `${used} / ${cap}`;

  const banner = $('army-hero-banner');
  const padBuilt = hasHeroPad(state);
  const suit = getHeroStats(state);
  if (padBuilt) {
    banner.innerHTML = `
      <div>
        <div style="font-weight:900; font-size:13px; color:#fff;">🦾 Commander Vance — <span style="color:${suit.color}">${suit.name} (Lv.${suit.lvl})</span></div>
        <div style="font-size:11px; color:var(--muted); margin-top:2px;">HP ${suit.hp} • DMG ${suit.dmg} • Ability: ⚡ Orbital Overdrive (+${suit.overdrive.shield} shield, ${Math.round((suit.overdrive.fireMult - 1) * 100)}% fire rate)</div>
      </div>
      <button class="btn btn-sm btn-cyan" id="btn-open-hero-from-army">Exo-Suit Armory</button>`;
    banner.querySelector('#btn-open-hero-from-army').onclick = () => { closeModal('modal-army'); openModal('modal-hero'); };
  } else {
    banner.innerHTML = `
      <div>
        <div style="font-weight:800; font-size:13px; color:#cbd5e1;">🦾 Commander Vance Hero Unit (Locked)</div>
        <div style="font-size:11px; color:var(--muted); margin-top:2px;">Build a <strong>Hero Pad</strong> (Military Shop, requires HQ Lv.2) to deploy Vance into raids with Orbital Overdrive.</div>
      </div>`;
  }

  const grid = $('army-cards'); grid.innerHTML = '';
  const hasBar = countB(state, 'barracks') > 0, hq = getHqLvl(state);
  Object.entries(TROOPS).forEach(([key, t]) => {
    const lvl = state.troopLvl[key] || 1;
    const techBonus = key === 'phase' ? Math.max(0, getAlienTechLvl(state, 'phaseTroopers') - 1) : 0;
    const mult = 1 + (lvl - 1 + techBonus) * 0.25;
    const needTech = t.reqTech && getAlienTechLvl(state, t.reqTech) < 1;
    const locked = !hasBar || hq < t.reqHq || needTech;
    const full = used + t.space > cap, afford = state.hel >= t.costHel;
    const card = document.createElement('div'); card.className = `card ${t.phaseWalk ? 'alien-card' : ''}`;
    card.innerHTML = `
      <div><div class="card-h"><span>${t.icon} ${t.name} <small style="color:var(--gem)">Lv.${lvl}</small></span><span style="color:var(--gold)">x${state.army[key] || 0}</span></div>
      <div class="card-d">${t.desc}</div>
      <div style="font-size:11px; color:#cbd5e1; margin-top:4px;">HP: ${Math.round(t.hp * mult)} • DMG: ${Math.round(t.dmg * mult)} • Space: ${t.space}</div></div>
      <div><div class="costs" style="margin-bottom:8px;"><span style="color:var(--helium)">⚗ ${t.costHel} Helium-3</span></div>
      <button class="btn btn-sm btn-purple" style="width:100%; justify-content:center;" ${locked || full || !afford ? 'disabled' : ''}>
      ${!hasBar ? 'Build Barracks' : needTech ? 'Research Phase Troopers' : hq < t.reqHq ? `Need HQ Lv.${t.reqHq}` : full ? 'Camps Full' : !afford ? 'Need Helium-3' : 'Train Unit'}</button></div>`;
    card.querySelector('button').onclick = () => {
      state.hel -= t.costHel; state.army[key] = (state.army[key] || 0) + 1;
      SFX.build(); updateHUD(); renderArmyModal();
    };
    grid.appendChild(card);
  });
}

function renderHeroModal() {
  const body = $('hero-body');
  const padBuilt = hasHeroPad(state);
  const cur = getHeroStats(state);
  const next = cur.lvl < 5 ? HERO_SUIT[cur.lvl + 1] : null;
  const canUp = padBuilt && next && state.xeno >= next.costXeno;

  body.innerHTML = `
    <div class="hero-header">
      <canvas id="hero-portrait" width="160" height="160"></canvas>
      <div style="flex:1; min-width:0;">
        <div style="font-size:11px; font-weight:800; color:var(--xeno); letter-spacing:0.8px; text-transform:uppercase;">EXO-SUIT MK.${cur.lvl} / 5</div>
        <div style="font-size:17px; font-weight:900; color:${cur.color}; margin-top:2px;">${cur.name}</div>
        <div style="font-size:12px; color:var(--muted); margin-top:4px;">Persistent Hero Unit — deploys in planetary raids &amp; actively defends your Lunar Base.</div>
      </div>
    </div>
    <div class="hero-stats-grid">
      <div class="hero-stat"><span class="lbl">Armor HP</span><strong>${cur.hp}${next ? ` <small>→ ${next.hp}</small>` : ''}</strong></div>
      <div class="hero-stat"><span class="lbl">Pulse DMG</span><strong>${cur.dmg}${next ? ` <small>→ ${next.dmg}</small>` : ''}</strong></div>
      <div class="hero-stat"><span class="lbl">Range</span><strong>${cur.range}${next ? ` <small>→ ${next.range}</small>` : ''}</strong></div>
      <div class="hero-stat"><span class="lbl">Speed</span><strong>${cur.speed.toFixed(2)}${next ? ` <small>→ ${next.speed.toFixed(2)}</small>` : ''}</strong></div>
    </div>
    <div class="overdrive-card">
      <div style="font-weight:900; font-size:13px; color:var(--xeno);">⚡ Active Ability: Orbital Overdrive (Raids &amp; Base Defense)</div>
      <div style="font-size:12px; color:#cbd5e1; margin-top:4px; line-height:1.45;">
        Surrounds Commander Vance and nearby allies (radius <strong>${cur.overdrive.radius}</strong> tiles) with a <strong>+${cur.overdrive.shield}</strong> energy shield,
        <strong>+${Math.round((cur.overdrive.fireMult - 1) * 100)}%</strong> fire rate, and <strong>+${Math.round((cur.overdrive.speedMult - 1) * 100)}%</strong> speed for <strong>${cur.overdrive.duration}s</strong>
        (supercharges base turrets on defense!).
      </div>
    </div>
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-top:4px;">
      <div style="font-size:12px; color:var(--muted);">Available Xeno-Cores: <strong style="color:var(--xeno)">💠 ${Math.floor(state.xeno)}</strong></div>
      ${next
        ? `<button class="btn btn-cyan" id="btn-upgrade-hero" ${canUp ? '' : 'disabled'}>${!padBuilt ? 'Build Hero Pad First' : `⬆️ Upgrade to Lv.${next.lvl} (${next.costXeno}💠)`}</button>`
        : `<span style="color:var(--green); font-weight:900; font-size:13px;">★ APEX EXO-SUIT MAXED</span>`}
    </div>`;

  const upBtn = body.querySelector('#btn-upgrade-hero');
  if (upBtn) {
    upBtn.onclick = () => { if (upgradeHeroSuit()) renderHeroModal(); };
  }
}

function renderLabModal() {
  const tabs = $('lab-tabs'); tabs.innerHTML = '';
  [
    { id: 'human', label: '🔬 Human Tech (Helium-3)' },
    { id: 'alien', label: '💠 Alien Tech (Xeno-Cores)' }
  ].forEach(tb => {
    const b = document.createElement('button');
    b.className = `tab-btn ${activeLabTab === tb.id ? 'active' : ''}`;
    b.textContent = tb.label;
    b.onclick = () => { activeLabTab = tb.id; SFX.click(); renderLabModal(); };
    tabs.appendChild(b);
  });

  const grid = $('lab-cards'); grid.innerHTML = '';
  if (activeLabTab === 'human') {
    Object.entries(TROOPS).forEach(([key, t]) => {
      if (t.reqTech && getAlienTechLvl(state, t.reqTech) < 1) return;
      const lvl = state.troopLvl[key] || 1, cost = Math.round(250 * Math.pow(1.8, lvl - 1)), maxed = lvl >= 5, afford = state.hel >= cost;
      const card = document.createElement('div'); card.className = 'card';
      card.innerHTML = `
        <div><div class="card-h"><span>${t.icon} ${t.name}</span><span style="color:var(--gem)">Lv.${lvl} → ${maxed ? 'MAX' : lvl + 1}</span></div>
        <div class="card-d">Permanently boosts ${t.name} HP &amp; damage by +25%.</div></div>
        <div><div class="costs" style="margin-bottom:8px;"><span style="color:var(--helium)">⚗ ${cost} Helium-3</span></div>
        <button class="btn btn-sm btn-cyan" style="width:100%; justify-content:center;" ${maxed || !afford ? 'disabled' : ''}>${maxed ? 'Max Level' : !afford ? 'Need Helium-3' : 'Research Upgrade'}</button></div>`;
      card.querySelector('button').onclick = () => {
        state.hel -= cost; state.troopLvl[key] = lvl + 1; addXP(35);
        SFX.upgrade(); toast(`${t.name} upgraded to Lv.${lvl + 1}!`); updateHUD(); renderLabModal(); saveGame();
      };
      grid.appendChild(card);
    });
  } else {
    Object.values(ALIEN_TECH).forEach(tech => {
      const lvl = getAlienTechLvl(state, tech.id);
      const maxed = lvl >= tech.maxLvl;
      const cost = maxed ? 0 : tech.costs[lvl];
      const afford = state.xeno >= cost;
      const card = document.createElement('div'); card.className = 'card alien-card';
      card.innerHTML = `
        <div>
          <div class="card-h"><span>${tech.icon} ${tech.name}</span><span style="color:var(--xeno)">Lv.${lvl}/${tech.maxLvl}</span></div>
          <div class="card-d">${tech.desc}</div>
          <div style="font-size:11px; color:var(--xeno); font-weight:700; margin-top:6px;">${tech.effect(lvl)}</div>
        </div>
        <div>
          <div class="costs" style="margin-bottom:8px;">${maxed ? '<span style="color:var(--green)">★ FULLY REVERSE-ENGINEERED</span>' : `<span style="color:var(--xeno)">💠 ${cost} Xeno-Cores</span>`}</div>
          <button class="btn btn-sm btn-cyan" style="width:100%; justify-content:center;" ${maxed || !afford ? 'disabled' : ''}>
            ${maxed ? 'Max Level' : !afford ? `Need ${cost} Xeno-Cores` : lvl === 0 ? 'Reverse-Engineer' : `Upgrade to Lv.${lvl + 1}`}
          </button>
        </div>`;
      card.querySelector('button').onclick = () => {
        if (researchAlienTech(tech.id)) renderLabModal();
      };
      grid.appendChild(card);
    });
  }
}

function renderGalaxyModal() {
  const banner = $('tribute-banner');
  const tr = Math.floor(state.tributeReg || 0), th = Math.floor(state.tributeHel || 0), tx = Math.floor(state.tributeXeno || 0);
  if (tr >= 5 || th >= 5 || tx >= 1) {
    banner.style.display = 'flex';
    $('tribute-text').textContent = `Galactic Tribute Ready: +${tr}⛏  +${th}⚗${tx > 0 ? `  +${tx}💠` : ''}`;
  } else banner.style.display = 'none';

  const hq = getHqLvl(state);
  const spLvl = getStarportLvl(state);
  const gateBuilt = hasJumpgate(state);
  const xenoMult = getXenoYieldMult(state);
  const citadelWon = !!(state.planets.xylar_citadel && state.planets.xylar_citadel.stars >= 1);

  // 3-Act tabs + Commanders (Leaderboard & Async PvP) tab
  const tabs = $('galaxy-tabs'); tabs.innerHTML = '';
  GALAXY_ACTS.forEach(a => {
    const actPlanets = PLANETS.filter(p => p.act === a.id);
    const doneCnt = actPlanets.filter(p => state.planets[p.id] && state.planets[p.id].stars >= 1).length;
    const btn = document.createElement('button');
    btn.className = `tab-btn ${activeGalaxyAct === a.id ? 'active' : ''}`;
    btn.dataset.act = String(a.id);
    btn.textContent = `${a.name} (${doneCnt}/${actPlanets.length})`;
    btn.onclick = () => { activeGalaxyAct = a.id; SFX.click(); renderGalaxyModal(); };
    tabs.appendChild(btn);
  });
  const cmdTab = document.createElement('button');
  cmdTab.className = `tab-btn ${activeGalaxyAct === 'commanders' ? 'active' : ''}`;
  cmdTab.dataset.act = 'commanders';
  cmdTab.textContent = '🏆 Commanders (PvP)';
  cmdTab.onclick = () => { activeGalaxyAct = 'commanders'; SFX.click(); renderGalaxyModal(); };
  tabs.appendChild(cmdTab);

  const actBanner = $('galaxy-act-banner');
  const warpWrap = $('warp-sector-card');
  const cmdWrap = $('galaxy-commanders');
  const grid = $('galaxy-cards');

  if (activeGalaxyAct === 'commanders') {
    actBanner.innerHTML = '';
    warpWrap.style.display = 'none';
    grid.innerHTML = '';
    cmdWrap.style.display = 'flex';
    renderCommandersHub(cmdWrap, 'modal-galaxy');
    return;
  }
  cmdWrap.style.display = 'none';

  // Act status banner (plus Victory Debrief Banner once Xylar Homeworld Citadel is defeated!)
  const curAct = GALAXY_ACTS.find(a => a.id === activeGalaxyAct) || GALAXY_ACTS[0];
  const actUnlocked = activeGalaxyAct === 1 || (activeGalaxyAct === 2 && hq >= 3 && spLvl >= 1) || (activeGalaxyAct === 3 && hq >= 4 && gateBuilt);
  actBanner.innerHTML = `
    ${citadelWon ? `<div class="victory-debrief">🏆 <strong>CAMPAIGN VICTORY DEBRIEF</strong> — Archon Krall &amp; the Xylar Homeworld Citadel have fallen! Endless Warp Mastery is unlocked.</div>` : ''}
    <div class="atlas-banner ${actUnlocked ? 'unlocked' : 'locked'}">
      <div>
        <div style="font-weight:900; font-size:13px; color:#fff;">${curAct.name} <span class="atlas-pill">${curAct.badge}</span></div>
        <div style="font-size:11.5px; color:var(--muted); margin-top:2px;">${curAct.desc}</div>
      </div>
      <span style="font-size:11px; font-weight:800; color:${actUnlocked ? 'var(--green)' : 'var(--gold)'};">
        ${actUnlocked ? '✅ SECTOR ONLINE' : activeGalaxyAct === 2 ? '🔒 Need HQ Lv.3 + Starport' : '🔒 Need HQ Lv.4 + Quantum Jumpgate'}
      </span>
    </div>`;

  // Act 3: Endless "Uncharted Sector" Procedural Warp Raid Card
  if (activeGalaxyAct === 3) {
    const highest = (state.warp && state.warp.highest) || 0;
    const clears = (state.warp && state.warp.clears) || 0;
    const maxSelectable = highest + 1;
    selectedWarpTier = Math.max(1, Math.min(maxSelectable, selectedWarpTier || maxSelectable));
    const estXeno = Math.round((14 + selectedWarpTier * 6) * xenoMult);
    const estReg = 1600 + selectedWarpTier * 620;
    const estHel = 1300 + selectedWarpTier * 500;
    const canWarp = hq >= 4 && gateBuilt;

    warpWrap.style.display = 'block';
    warpWrap.innerHTML = `
      <div class="warp-card">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px;">
          <div>
            <div style="font-size:11px; font-weight:900; color:var(--xeno); letter-spacing:0.7px; text-transform:uppercase;">🌀 ENDLESS PROCEDURAL ENDGAME</div>
            <div style="font-size:16px; font-weight:900; color:#fff; margin-top:2px;">Uncharted Sector Warp Raid</div>
            <div style="font-size:11.5px; color:#cbd5e1; margin-top:2px;">Generates a fresh randomized alien base &amp; biome with scaling difficulty and escalating Xeno-Core rewards.</div>
          </div>
          <div style="text-align:right;">
            <div style="font-size:11px; color:var(--muted);">Highest Warp Tier</div>
            <div style="font-size:18px; font-weight:900; color:var(--gold);" id="warp-highest-val">${highest > 0 ? `Tier ${highest}` : 'Uncharted'}</div>
            <div style="font-size:10.5px; color:var(--xeno);">${clears} Warp Clear${clears === 1 ? '' : 's'}</div>
          </div>
        </div>
        <div class="warp-controls">
          <div style="display:flex; align-items:center; gap:6px;">
            <button class="btn btn-sm" id="btn-warp-prev" ${selectedWarpTier <= 1 ? 'disabled' : ''}>◀</button>
            <span style="font-size:12.5px; font-weight:900; color:#fff; min-width:86px; text-align:center;">Warp Tier ${selectedWarpTier}</span>
            <button class="btn btn-sm" id="btn-warp-next" ${selectedWarpTier >= maxSelectable ? 'disabled' : ''}>▶</button>
          </div>
          <div style="font-size:11.5px; color:#cbd5e1;">
            Est. Rewards: <strong style="color:var(--xeno)">+${estXeno}💠</strong> • <strong style="color:var(--gold)">${estReg}⛏</strong> • <strong style="color:var(--helium)">${estHel}⚗</strong>
          </div>
          <button class="btn btn-sm btn-purple" id="btn-launch-warp" ${canWarp ? '' : 'disabled'}>
            ${!gateBuilt ? '🔒 Build Quantum Jumpgate' : hq < 4 ? '🔒 Need HQ Lv.4' : `🌀 WARP TO TIER ${selectedWarpTier}`}
          </button>
        </div>
      </div>`;
    const prevB = warpWrap.querySelector('#btn-warp-prev');
    const nextB = warpWrap.querySelector('#btn-warp-next');
    if (prevB) prevB.onclick = () => { selectedWarpTier = Math.max(1, selectedWarpTier - 1); SFX.click(); renderGalaxyModal(); };
    if (nextB) nextB.onclick = () => { selectedWarpTier = Math.min(maxSelectable, selectedWarpTier + 1); SFX.click(); renderGalaxyModal(); };
    warpWrap.querySelector('#btn-launch-warp').onclick = () => {
      if (totalArmy(state) === 0 && !hasHeroPad(state)) return toast('Train troops in your Space Barracks or build a Hero Pad first!', 'var(--danger)');
      closeModal('modal-galaxy');
      startWarpRaid(selectedWarpTier);
    };
  } else {
    warpWrap.style.display = 'none';
  }

  // Planet cards for the selected Act
  grid.innerHTML = '';
  PLANETS.filter(p => p.act === activeGalaxyAct).forEach(p => {
    const rec = state.planets[p.id] || { stars: 0 };
    const needPort = (p.reqStarport || 0) > spLvl;
    const needGate = !!p.reqJumpgate && !gateBuilt;
    const needHq = hq < p.reqHq;
    const locked = needPort || needGate || needHq;
    const xenoRew = Math.round((p.xeno || 0) * xenoMult);
    const starsHtml = [1, 2, 3].map(i => `<span class="${rec.stars >= i ? 'lit' : ''}">★</span>`).join('');
    const tribParts = [`+${p.tribReg}⛏`, `+${p.tribHel}⚗`];
    if (p.tribXeno) tribParts.push(`+${p.tribXeno}💠`);

    const lockText = needGate ? 'Build Quantum Jumpgate' : needPort ? 'Build Starport First' : needHq ? `Need HQ Lv.${p.reqHq}` : '';
    const ctaText = lockText || (p.boss ? '💀 ASSAULT CITADEL' : p.lunar ? '⚔️ RAID LUNAR OUTPOST' : p.act === 3 ? '🌀 WARP & RAID SECTOR' : '🚀 RAID PLANET');

    const card = document.createElement('div');
    card.className = `planet-card ${rec.stars >= 1 ? 'conquered' : ''} ${p.boss ? 'boss-card' : ''}`;
    card.innerHTML = `
      <div style="display:flex; align-items:center; gap:10px;"><div class="p-orb" style="background:${p.orb}"></div>
      <div><div style="font-weight:900; font-size:14px; color:#fff;">${p.name}</div><div style="font-size:11px; color:${p.boss ? 'var(--danger)' : 'var(--gold)'}; font-weight:700;">${p.tier}</div></div></div>
      ${p.hazard ? `<div style="font-size:10.5px; color:var(--gem); font-weight:700;">🌍 ${p.hazard}</div>` : ''}
      <div style="display:flex; justify-content:space-between; align-items:center;"><div class="stars" style="font-size:16px;">${starsHtml}</div>
      <span style="font-size:11px; color:var(--muted);">Loot: ${p.lootReg}⛏ / ${p.lootHel}⚗</span></div>
      <div style="font-size:11px; color:${rec.stars >= 1 ? 'var(--green)' : 'var(--muted)'};">
        ${rec.stars >= 1 ? `✅ Colony Active (${tribParts.join(' ')}/m)` : `First Conquest: +${xenoRew}💠 • Tribute ${tribParts.join(' ')}/m`}
      </div>
      <button class="btn btn-sm ${p.boss ? 'btn-purple' : 'btn-danger'}" style="width:100%; justify-content:center;" ${locked ? 'disabled' : ''}>${ctaText}</button>`;
    card.querySelector('button').onclick = () => {
      if (totalArmy(state) === 0 && !hasHeroPad(state)) return toast('Train troops in your Space Barracks or build a Hero Pad first!', 'var(--danger)');
      closeModal('modal-galaxy'); startPlanetRaid(p);
    };
    grid.appendChild(card);
  });
}

// ---------------------------------------------------------------------------
// Galactic Leaderboard & Async PvP Rival Bases Hub (shared by Modal + Atlas)
// ---------------------------------------------------------------------------
function escHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const LB_SORTS = [
  { id: 'powerScore',  label: '⚡ Power Score' },
  { id: 'warpHighest', label: '🌀 Warp Tier' },
  { id: 'totalStars',  label: '★ Campaign Stars' },
  { id: 'pvpWins',     label: '⚔️ PvP Wins' }
];

let lbReqToken = 0;
async function renderCommandersHub(container, modalToClose) {
  if (!container) return;
  const token = ++lbReqToken;
  const fallbackName = (cloud.user && cloud.user.displayName) || 'Cmdr. Vance';
  const myProf = getCommanderProfile(state, fallbackName);
  const myUid = cloud.user ? cloud.user.uid : null;

  container.innerHTML = `
    <div class="lb-subtabs">
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button class="tab-btn ${activeLbTab === 'leaderboard' ? 'active' : ''}" data-lbtab="leaderboard">🏆 Top 25 Leaderboard</button>
        <button class="tab-btn ${activeLbTab === 'pvp' ? 'active' : ''}" data-lbtab="pvp">⚔️ Rival Bases (PvP)</button>
      </div>
      <button class="btn btn-sm" data-lb-refresh title="Refresh live data">🔄 Refresh</button>
    </div>
    <div class="lb-my-card">
      <div>
        <div style="font-size:10.5px; color:var(--xeno); font-weight:800; letter-spacing:0.6px; text-transform:uppercase;">YOUR COMMANDER PROFILE</div>
        <div style="font-size:15px; font-weight:900; color:#fff; margin-top:2px;">${escHtml(myProf.commanderName)} <span class="atlas-pill" data-my-rank>${myUid ? 'Syncing Rank...' : 'Guest • Local'}</span></div>
      </div>
      <div class="lb-my-stats">
        <span>⚡ <strong>${myProf.powerScore.toLocaleString()}</strong></span>
        <span>🏛️ HQ <strong>${myProf.hqLevel}</strong></span>
        <span>🌀 T<strong>${myProf.warpHighest}</strong></span>
        <span>★ <strong>${myProf.totalStars}</strong></span>
        <span>⚔️ <strong>${myProf.pvpWins}</strong>W</span>
      </div>
    </div>
    <div class="lb-content"><div class="lb-loading">Scanning Galactic Relay...</div></div>`;

  container.querySelectorAll('[data-lbtab]').forEach(btn => {
    btn.onclick = () => {
      activeLbTab = btn.dataset.lbtab;
      SFX.click();
      renderCommandersHub(container, modalToClose);
    };
  });
  container.querySelector('[data-lb-refresh]').onclick = () => {
    SFX.click();
    renderCommandersHub(container, modalToClose);
  };

  const content = container.querySelector('.lb-content');
  const rankBadge = container.querySelector('[data-my-rank]');

  if (activeLbTab === 'leaderboard') {
    const sortBar = document.createElement('div');
    sortBar.className = 'lb-sort-bar';
    LB_SORTS.forEach(s => {
      const b = document.createElement('button');
      b.className = `btn btn-sm ${activeLbSort === s.id ? 'btn-cyan' : ''}`;
      b.dataset.sort = s.id;
      b.textContent = s.label;
      b.onclick = () => {
        activeLbSort = s.id;
        SFX.click();
        renderCommandersHub(container, modalToClose);
      };
      sortBar.appendChild(b);
    });
    content.innerHTML = '';
    content.appendChild(sortBar);

    const listWrap = document.createElement('div');
    listWrap.innerHTML = '<div class="lb-loading">Fetching top 25 commanders...</div>';
    content.appendChild(listWrap);

    const res = await fetchLeaderboard(activeLbSort, 25);
    if (token !== lbReqToken) return;

    if (!res.ok || res.offline) {
      if (rankBadge) rankBadge.textContent = 'Offline • Personal Best';
      listWrap.innerHTML = `
        <div class="cloud-status-row offline">
          <strong>📴 Offline / Galactic Relay Unavailable</strong>
          <span>Showing your local personal best stats. Sign in while online to compete on the global Top 25 Leaderboard.</span>
        </div>
        <div class="lb-table-wrap">
          <table class="lb-table">
            <thead><tr><th>#</th><th>Commander</th><th>HQ</th><th>Warp</th><th>Stars</th><th>PvP</th><th>Power</th></tr></thead>
            <tbody>
              <tr class="me">
                <td>—</td>
                <td><strong>${escHtml(myProf.commanderName)}</strong> <small>(You)</small></td>
                <td>Lv.${myProf.hqLevel}</td>
                <td>T${myProf.warpHighest}</td>
                <td>★${myProf.totalStars}</td>
                <td>${myProf.pvpWins}</td>
                <td style="color:var(--gold); font-weight:900;">${myProf.powerScore.toLocaleString()}</td>
              </tr>
            </tbody>
          </table>
        </div>`;
      return;
    }

    const entries = res.entries;
    const myIdx = myUid ? entries.findIndex(e => e.uid === myUid) : -1;
    if (rankBadge) {
      rankBadge.textContent = myIdx >= 0 ? `Rank #${myIdx + 1}` : (myUid ? 'Outside Top 25' : 'Guest • Sign in to Rank');
    }

    if (entries.length === 0) {
      listWrap.innerHTML = `
        <div class="cloud-status-row">
          <strong>🌌 Leaderboard Ready — Claim Rank #1!</strong>
          <span>No commanders have published scores yet. Sign in via Account / Cloud Sync to post your colony to the Galactic Leaderboard.</span>
        </div>`;
      return;
    }

    const rowsHtml = entries.map((e, i) => {
      const isMe = myUid && e.uid === myUid;
      const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`;
      return `
        <tr class="${isMe ? 'me' : ''}">
          <td style="font-weight:900;">${medal}</td>
          <td><strong>${escHtml(e.commanderName)}</strong>${isMe ? ' <span class="you-tag">YOU</span>' : ''}</td>
          <td>Lv.${e.hqLevel}</td>
          <td>T${e.warpHighest}</td>
          <td>★${e.totalStars}</td>
          <td>${e.pvpWins}</td>
          <td style="color:var(--gold); font-weight:900;">${e.powerScore.toLocaleString()}</td>
        </tr>`;
    }).join('');

    listWrap.innerHTML = `
      <div class="lb-table-wrap">
        <table class="lb-table">
          <thead><tr><th>Rank</th><th>Commander</th><th>HQ</th><th>Warp</th><th>Stars</th><th>PvP</th><th>Power</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>`;
  } else {
    // Rival Bases (Async PvP)
    content.innerHTML = '<div class="lb-loading">Scanning rival lunar fortifications...</div>';
    const res = await fetchPvpBases(20);
    if (token !== lbReqToken) return;
    if (rankBadge) rankBadge.textContent = res.offline ? 'Offline • NPC Rivals' : `${res.realCount} Live + NPC Rivals`;

    const xenoMult = getXenoYieldMult(state);
    content.innerHTML = `
      <div class="cloud-status-row ${res.offline ? 'offline' : ''}">
        <strong>⚔️ Asynchronous PvP Base Raids</strong>
        <span>${res.offline
          ? 'Offline mode: raid built-in NPC Rival Commander fortifications to earn Xeno-Cores and PvP Wins.'
          : 'Scout and raid snapshots of rival commanders\' actual lunar bases. Defending colonies are never damaged.'}</span>
      </div>
      <div class="grid-cards" data-pvp-grid></div>`;

    const pGrid = content.querySelector('[data-pvp-grid]');
    res.bases.forEach(rival => {
      const bList = Array.isArray(rival.buildings) ? rival.buildings : [];
      const turrets = bList.filter(b => ['laser', 'mortar', 'railgun'].includes(b.type)).length;
      const walls = bList.filter(b => b.type === 'wall').length;
      const hqL = Math.max(1, Math.min(5, Number(rival.hqLevel) || 1));
      const estReg = 480 + hqL * 260 + turrets * 45;
      const estHel = 360 + hqL * 210 + turrets * 35;
      const estXeno = Math.round((8 + hqL * 4 + Math.min(10, turrets)) * xenoMult);

      const card = document.createElement('div');
      card.className = `planet-card ${rival.isNpc ? '' : 'pvp-live-card'}`;
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
          <div>
            <div style="font-weight:900; font-size:14px; color:#fff;">${rival.isNpc ? '🤖' : '👨‍🚀'} ${escHtml(rival.commanderName)}</div>
            <div style="font-size:11px; color:${rival.isNpc ? 'var(--gold)' : 'var(--xeno)'}; font-weight:700;">${escHtml(rival.callsignTag || 'Rival Commander')}</div>
          </div>
          <span class="atlas-pill">HQ Lv.${hqL}</span>
        </div>
        <div style="font-size:11px; color:#cbd5e1;">
          ⚡ Power: <strong>${(rival.powerScore || 0).toLocaleString()}</strong> • 🔫 ${turrets} Turrets • 🧱 ${walls} Walls
        </div>
        <div style="font-size:11px; color:var(--muted);">
          Est. Bounty: <strong style="color:var(--gold)">${estReg}⛏</strong> • <strong style="color:var(--helium)">${estHel}⚗</strong> • <strong style="color:var(--xeno)">+${estXeno}💠</strong>
        </div>
        <button class="btn btn-sm btn-danger" style="width:100%; justify-content:center;" data-raid-rival="${escHtml(rival.uid)}">⚔️ Scout &amp; Raid</button>`;
      card.querySelector('button').onclick = () => {
        if (totalArmy(state) === 0 && !hasHeroPad(state)) return toast('Train troops in your Space Barracks or build a Hero Pad first!', 'var(--danger)');
        if (modalToClose) closeModal(modalToClose);
        startPvpRaid(rival);
      };
      pGrid.appendChild(card);
    });
  }
}

function renderLogs() {
  const body = $('logs-body'); body.innerHTML = '';
  LORE.forEach((l, i) => {
    const el = document.createElement('div');
    const open = i < (state.story.logs || 0);
    el.className = `log-entry ${open ? '' : 'locked'}`;
    el.innerHTML = open ? `<div class="log-title">${l.title}</div><div class="log-text">${l.text}</div>`
                        : `<div class="log-title">Log ${String(i + 1).padStart(2, '0')} — ENCRYPTED</div><div class="log-text">Excavate more Alien Relics to decrypt.</div>`;
    body.appendChild(el);
  });
}

// ---------------------------------------------------------------------------
// Account, Cloud Sync & Manual JSON Save Export/Import Modal
// ---------------------------------------------------------------------------
function fmtTime(ms) {
  if (!ms) return 'Never';
  try { return new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch (_) { return new Date(ms).toISOString(); }
}

const CLOUD_BADGES = {
  guest:      { ico: '☁️', cls: '',           text: 'Guest Mode • Local Save' },
  connecting: { ico: '☁️', cls: '',           text: 'Connecting to Cloud...' },
  synced:     { ico: '☁️', cls: 'btn-green',  text: 'Cloud Synced' },
  syncing:    { ico: '🔄', cls: 'btn-cyan',   text: 'Syncing Colony...' },
  conflict:   { ico: '⚠️', cls: 'btn-gold',   text: 'Cloud Conflict — Action Needed' },
  offline:    { ico: '📴', cls: '',           text: 'Offline • Guest Local Save' },
  error:      { ico: '⚠️', cls: 'btn-danger', text: 'Cloud Sync Error' }
};

export function syncCloudBadges() {
  const b = CLOUD_BADGES[cloud.status] || CLOUD_BADGES.guest;
  const hudBtn = $('btn-account');
  if (hudBtn) {
    hudBtn.textContent = b.ico;
    hudBtn.className = `btn btn-sm ${b.cls}`.trim();
    hudBtn.title = cloud.user ? `${cloud.user.displayName} • ${b.text}` : `Account / Cloud Sync (${b.text})`;
  }
  const pill = $('title-cloud-status');
  if (pill) {
    pill.textContent = cloud.user ? `☁️ ${cloud.user.displayName} • ${b.text}` : b.text;
    pill.className = `title-cloud-pill ${cloud.status}`;
  }
  if ($('modal-account') && $('modal-account').classList.contains('open')) {
    renderAccountModal();
  }
}

function appendManualBackupSection(body) {
  const rm = !!(state.settings && state.settings.reducedMotion);
  const wrap = document.createElement('div');
  wrap.className = 'backup-section';
  wrap.innerHTML = `
    <div class="auth-divider"><span>ACCESSIBILITY &amp; MOTION</span></div>
    <label class="motion-toggle-row">
      <span>🎞️ <strong>Reduced Motion</strong> <small style="color:var(--muted); display:block;">Disables screen shake, building bounce, and victory confetti.</small></span>
      <input type="checkbox" id="chk-reduced-motion" ${rm ? 'checked' : ''}>
    </label>
    <div class="auth-divider"><span>MANUAL SAVE BACKUP (JSON)</span></div>
    <div style="font-size:11.5px; color:var(--muted);">Export your colony as JSON (or paste a JSON / LCSAVE code to restore).</div>
    <textarea id="save-json-box" class="auth-input save-textarea" rows="3" placeholder="Click Export JSON or paste a Lunar Clash save JSON / LCSAVE code here..."></textarea>
    <div id="backup-msg"></div>
    <div style="display:flex; gap:8px; flex-wrap:wrap;">
      <button type="button" class="btn btn-sm btn-cyan" id="btn-export-json" style="flex:1; justify-content:center;">📋 Export JSON</button>
      <button type="button" class="btn btn-sm btn-green" id="btn-import-json" style="flex:1; justify-content:center;">📥 Import Save</button>
      <button type="button" class="btn btn-sm" id="btn-download-json" title="Download backup .json file">⬇️</button>
    </div>`;
  body.appendChild(wrap);

  wrap.querySelector('#chk-reduced-motion').onchange = e => {
    state.settings.reducedMotion = !!e.target.checked;
    syncUtilityButtons();
    saveGame(true);
    toast(state.settings.reducedMotion ? '🧊 Reduced Motion enabled' : '🎞️ Full Motion & Juice enabled', 'var(--gem)');
  };

  const box = wrap.querySelector('#save-json-box');
  const msgEl = wrap.querySelector('#backup-msg');
  const showBackupMsg = (text, ok) => {
    msgEl.className = `auth-msg ${ok ? 'ok' : 'err'}`;
    msgEl.textContent = text;
  };

  wrap.querySelector('#btn-export-json').onclick = async () => {
    const json = exportSaveJson();
    box.value = json;
    box.focus(); box.select();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(json);
      showBackupMsg('Save JSON exported & copied to clipboard!', true);
    } catch (_) {
      showBackupMsg('Save JSON generated below — copy and store it safely.', true);
    }
    SFX.click();
  };

  wrap.querySelector('#btn-import-json').onclick = async () => {
    const res = importSave(box.value);
    if (!res.ok) {
      SFX.error();
      showBackupMsg(res.error, false);
      return;
    }
    SFX.upgrade();
    if (cloud.user && cloud.ready && !cloud.offline) syncNow(true).catch(() => {});
    renderAccountModal('Colony save imported & restored!', 'ok');
    toast('📥 Colony save imported cleanly!', 'var(--green)');
  };

  wrap.querySelector('#btn-download-json').onclick = () => {
    const json = exportSaveJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `lunar-clash-save-hq${getHqLvl(state)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showBackupMsg('Downloaded backup .json file.', true);
    SFX.click();
  };
}

function renderAccountModal(msg = '', msgType = '') {
  const body = $('account-body');
  if (!body) return;
  const b = CLOUD_BADGES[cloud.status] || CLOUD_BADGES.guest;

  // 1. Conflict Resolution View (both Cloud and Local saves exist and differ)
  if (cloud.pendingConflict) {
    const { cloudDoc, localMeta } = cloud.pendingConflict;
    body.innerHTML = `
      <div class="cloud-status-row conflict">
        <strong>⚠️ Save Conflict Detected</strong>
        <span>Both a Cloud City and a Local City were found. Choose which colony to keep:</span>
      </div>
      <div class="conflict-grid">
        <div class="card alien-card">
          <div>
            <div class="card-h"><span>☁️ Cloud City</span><span style="color:var(--xeno)">HQ Lv.${cloudDoc.hqLevel}</span></div>
            <div class="card-d">Last saved:<br><strong>${fmtTime(cloudDoc.savedAt)}</strong></div>
          </div>
          <button class="btn btn-sm btn-cyan" id="btn-choose-cloud" style="width:100%; justify-content:center;">Load Cloud City</button>
        </div>
        <div class="card">
          <div>
            <div class="card-h"><span>💾 Local City</span><span style="color:var(--gold)">HQ Lv.${localMeta.hqLevel}</span></div>
            <div class="card-d">Last saved:<br><strong>${fmtTime(localMeta.savedAt)}</strong></div>
          </div>
          <button class="btn btn-sm btn-gold" id="btn-choose-local" style="width:100%; justify-content:center;">Keep &amp; Upload Local City</button>
        </div>
      </div>`;
    body.querySelector('#btn-choose-cloud').onclick = async () => {
      await resolveConflict('cloud');
      closeModal('modal-account');
    };
    body.querySelector('#btn-choose-local').onclick = async () => {
      await resolveConflict('local');
      renderAccountModal('Local colony uploaded to cloud!', 'ok');
    };
    return;
  }

  // 2. Signed-In Commander View
  if (cloud.user) {
    const prof = getCommanderProfile(state, cloud.user.displayName);
    body.innerHTML = `
      <div class="cloud-profile">
        <div class="cloud-avatar">👨‍🚀</div>
        <div style="flex:1; min-width:0;">
          <div style="font-weight:900; font-size:15px; color:#fff; overflow:hidden; text-overflow:ellipsis;">${escHtml(prof.commanderName)}</div>
          <div style="font-size:12px; color:var(--muted); overflow:hidden; text-overflow:ellipsis;">${escHtml(cloud.user.email || 'Connected Account')}</div>
          <div style="margin-top:6px; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
            <span class="cloud-badge ${cloud.status}">${b.ico} ${b.text}</span>
            <span style="font-size:11px; color:var(--muted);">Last sync: ${fmtTime(cloud.lastSyncedAt)}</span>
          </div>
        </div>
      </div>
      <form id="callsign-form" class="callsign-row">
        <input type="text" id="callsign-input" class="auth-input" maxlength="24" minlength="2" placeholder="Public Commander Callsign" value="${escHtml(prof.commanderName)}">
        <button type="submit" class="btn btn-sm btn-gold" id="btn-save-callsign">Save Callsign</button>
      </form>
      ${msg || cloud.error ? `<div class="auth-msg ${msgType || (cloud.error ? 'err' : 'ok')}">${msg || cloud.error}</div>` : ''}
      <div style="font-size:12px; color:var(--muted); line-height:1.45;">
        Private colony syncs to <code>saves/${cloud.user.uid.slice(0, 8)}…</code>. Public rank (⚡ ${prof.powerScore.toLocaleString()}) &amp; sanitized PvP layout publish to the Galactic Leaderboard.
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn btn-cyan" id="btn-cloud-sync-now" style="flex:1; justify-content:center;" ${cloud.offline ? 'disabled' : ''}>🔄 Sync Now</button>
        <button class="btn btn-danger" id="btn-cloud-signout" style="justify-content:center;">Sign Out</button>
      </div>`;
    body.querySelector('#callsign-form').onsubmit = async e => {
      e.preventDefault();
      const val = body.querySelector('#callsign-input').value;
      const res = await updateCommanderCallsign(val);
      if (!res.ok) return renderAccountModal(res.error, 'err');
      SFX.upgrade();
      renderAccountModal(`Callsign updated to "${res.name}" & published!`, 'ok');
    };
    body.querySelector('#btn-cloud-sync-now').onclick = async () => {
      const ok = await syncNow(true);
      renderAccountModal(ok ? 'Colony & Leaderboard synced to cloud!' : (cloud.error || 'Sync failed.'), ok ? 'ok' : 'err');
    };
    body.querySelector('#btn-cloud-signout').onclick = async () => {
      await signOutCloud();
      renderAccountModal();
    };
    appendManualBackupSection(body);
    return;
  }

  // 3. Guest / Sign-In View
  const disabledAttr = cloud.offline ? 'disabled' : '';
  body.innerHTML = `
    <div class="cloud-status-row ${cloud.offline ? 'offline' : ''}">
      <strong>${cloud.offline ? '📴 Offline / Cloud Unavailable' : '👤 Playing as Guest (Local Save)'}</strong>
      <span>${cloud.offline ? 'Your colony is safely saved locally in this browser. Cloud sync will resume when online.' : 'Sign in to sync your Lunar Colony across devices and browsers.'}</span>
    </div>
    ${msg || cloud.error ? `<div class="auth-msg ${msgType || (cloud.error ? 'err' : 'ok')}">${msg || cloud.error}</div>` : ''}
    <div style="display:flex; flex-direction:column; gap:8px;">
      <button class="btn btn-green" id="btn-guest-continue" style="width:100%; justify-content:center;">Continue as Guest (Local Save)</button>
      <button class="btn btn-cyan" id="btn-google-signin" style="width:100%; justify-content:center;" ${disabledAttr}>🔵 Sign in with Google</button>
    </div>
    <div class="auth-divider"><span>OR EMAIL &amp; PASSWORD</span></div>
    <form id="auth-email-form" class="auth-form">
      <input type="email" id="auth-email" class="auth-input" placeholder="Commander email" autocomplete="email" required ${disabledAttr}>
      <input type="password" id="auth-pass" class="auth-input" placeholder="Password (6+ chars)" autocomplete="current-password" minlength="6" required ${disabledAttr}>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="submit" class="btn btn-purple" id="btn-email-signin" style="flex:1; justify-content:center;" ${disabledAttr}>Sign In</button>
        <button type="button" class="btn btn-gold" id="btn-email-signup" style="flex:1; justify-content:center;" ${disabledAttr}>Sign Up</button>
      </div>
      <button type="button" class="btn-link" id="btn-email-reset" ${disabledAttr}>Forgot Password? Send Reset Email</button>
    </form>`;

  body.querySelector('#btn-guest-continue').onclick = () => {
    SFX.click();
    closeModal('modal-account');
  };
  body.querySelector('#btn-google-signin').onclick = async () => {
    const res = await signInWithGoogle();
    if (!res.ok) renderAccountModal(res.error, 'err');
  };
  const emailEl = body.querySelector('#auth-email');
  const passEl = body.querySelector('#auth-pass');
  body.querySelector('#auth-email-form').onsubmit = async e => {
    e.preventDefault();
    const res = await signInWithEmail(emailEl.value, passEl.value);
    if (!res.ok) renderAccountModal(res.error, 'err');
  };
  body.querySelector('#btn-email-signup').onclick = async () => {
    if (!emailEl.value || !passEl.value) return renderAccountModal('Enter both email and password to sign up.', 'err');
    const res = await signUpWithEmail(emailEl.value, passEl.value);
    if (!res.ok) renderAccountModal(res.error, 'err');
  };
  body.querySelector('#btn-email-reset').onclick = async () => {
    const res = await sendPasswordReset(emailEl.value);
    renderAccountModal(res.ok ? 'Password reset email sent! Check your inbox.' : res.error, res.ok ? 'ok' : 'err');
  };
  appendManualBackupSection(body);
}

// ---------------------------------------------------------------------------
// Action bar (selected building / obstacle) and placement banner
// ---------------------------------------------------------------------------
let barSig = '';
function setButtons(defs) {
  const sig = defs.map(d => d.label + (d.disabled ? '!' : '')).join('|');
  if (sig === barSig) return;
  barSig = sig;
  const wrap = $('ab-buttons'); wrap.innerHTML = '';
  defs.forEach(d => {
    const el = document.createElement('button');
    el.className = `btn btn-sm ${d.cls || ''}`; el.textContent = d.label; el.disabled = !!d.disabled;
    el.onclick = () => { d.fn(); showActionBar(); updateHUD(); };
    wrap.appendChild(el);
  });
}

export function showActionBar() {
  const bar = $('action-bar');
  if (!session.selectedId || session.mode !== 'city' || session.dialogueOpen) { bar.style.display = 'none'; barSig = ''; return; }
  const now = Date.now();

  if (session.selectedKind === 'obstacle') {
    const o = state.obstacles.find(x => x.id === session.selectedId);
    if (!o) { bar.style.display = 'none'; return; }
    const def = OBSTACLES[o.kind], rem = Math.max(0, Math.ceil((o.clearEnd - now) / 1000));
    bar.style.display = 'flex';
    $('ab-title').textContent = `${def.icon} ${def.name}`;
    const cost = Object.entries(def.cost).map(([k, v]) => `${v}${RESOURCES[k].icon}`).join(' ');
    const rew = Object.entries(def.reward).map(([k, [a, b]]) => `${a}-${b}${RESOURCES[k].icon}`).join(' ');
    $('ab-sub').textContent = rem > 0 ? `Engineer working... ${rem}s remaining` : `${def.desc}  Salvage: ${rew}`;
    setButtons(rem > 0
      ? [{ label: '⚡ Rush (1💠)', cls: 'btn-cyan', fn: () => rushClear(o) }]
      : [{ label: `🛠️ ${o.kind === 'relic' ? 'Excavate' : 'Clear'} (${cost})`, cls: 'btn-green', fn: () => startClear(o) }]);
    return;
  }

  const b = state.buildings.find(x => x.id === session.selectedId);
  if (!b) { bar.style.display = 'none'; return; }
  const d = BDEF[b.type], rem = Math.max(0, Math.ceil((b.buildEnd - now) / 1000));
  bar.style.display = 'flex';
  $('ab-title').textContent = `${d.icon} ${buildingLabel(b.type, b.level)} (Lv.${b.level})`;
  const wreck = b.type === 'hq' && b.level === 1;
  $('ab-sub').textContent = rem > 0 ? `${b.level > 1 ? 'Upgrading' : 'Under construction'}... ${rem}s` : wreck ? '🔥 Smoldering wreck. Upgrade to repair the hull and unlock new tech.' : d.desc;

  const defs = [];
  if (rem > 0) {
    const cost = rushCost(b.buildEnd - now);
    defs.push({ label: `⚡ Rush (${cost}💠)`, cls: 'btn-cyan', fn: () => rushBuild(b) });
  } else {
    if (b.stored >= 1) defs.push({ label: `✨ Collect (${Math.floor(b.stored)})`, cls: 'btn-green', fn: () => collectBuilding(b) });
    if (b.type === 'barracks' || b.type === 'camp') defs.push({ label: '🪖 Train Troops', cls: 'btn-purple', fn: () => openModal('modal-army') });
    if (b.type === 'heropad') defs.push({ label: `🦾 Exo-Suit (Lv.${getHeroStats(state).lvl})`, cls: 'btn-gold', fn: () => openModal('modal-hero') });
    if (b.type === 'lab') defs.push({ label: '🔬 Research Lab', cls: 'btn-cyan', fn: () => openModal('modal-lab') });
    if (b.type === 'starport') defs.push({ label: '🌌 Galactic Atlas', cls: 'btn-gold', fn: () => { activeGalaxyAct = getHqLvl(state) >= 3 ? 2 : 1; openModal('modal-galaxy'); } });
    if (b.type === 'jumpgate') defs.push({ label: '🌀 Deep Space & Warp', cls: 'btn-purple', fn: () => { activeGalaxyAct = 3; openModal('modal-galaxy'); } });
    const u = upgradeInfo(b);
    if (u) defs.push({
      label: u.needHq ? `Need HQ Lv.${b.level + 1}` : `${wreck ? '🔧 Repair' : '⬆️ Upgrade'} (${u.reg}⛏ ${u.hel}⚗${u.xeno ? ` ${u.xeno}💠` : ''})`,
      cls: 'btn-cyan', disabled: u.needHq, fn: () => startUpgrade(b)
    });
    if (b.type !== 'hq') defs.push({ label: '✥ Move', fn: () => startMoving(b.id) });
  }
  setButtons(defs);
}

function refreshPlacementBanner() {
  const type = session.placingType;
  const on = type || session.movingBuildingId;
  $('place-banner').style.display = on ? 'flex' : 'none';
  $('place-text').textContent = type ? `Tap a green tile to place ${BDEF[type].name}` : 'Tap a green tile to move building';
}

// ---------------------------------------------------------------------------
// Raid HUD & Home-Base Defense Wave HUD
// ---------------------------------------------------------------------------
const CITY_HUD = ['hud-tl', 'hud-bl', 'hud-br', 'hud-tc'];

function renderRaidTray() {
  const raid = session.raid; if (!raid) return;
  const wrap = $('raid-troop-cards'); wrap.innerHTML = '';

  if (raid.heroReady || raid.hero) {
    const suit = getHeroStats(state);
    const hBtn = document.createElement('button');
    hBtn.className = `t-card hero-card ${raid.selectedTroop === 'hero' ? 'active' : ''}`;
    hBtn.disabled = !raid.heroReady;
    const status = raid.heroReady ? 'READY' : (raid.hero && raid.hero.hp > 0 ? 'IN BATTLE' : 'EVAC');
    hBtn.innerHTML = `<span>🦾 Vance <small>Lv.${suit.lvl}</small></span><span class="t-cnt">${status}</span>`;
    hBtn.onclick = () => selectTroop('hero');
    wrap.appendChild(hBtn);

    if (raid.hero && raid.hero.hp > 0) {
      const odBtn = document.createElement('button');
      const active = raid.hero.overdriveTimer > 0;
      const ready = raid.overdriveCd <= 0;
      odBtn.id = 'btn-orbital-overdrive';
      odBtn.className = `t-card overdrive-btn ${ready ? 'ready' : active ? 'active' : ''}`;
      odBtn.disabled = !ready;
      odBtn.innerHTML = ready
        ? '<span>⚡ ORBITAL OVERDRIVE</span>'
        : active
          ? `<span>⚡ OVERDRIVE ${Math.ceil(raid.hero.overdriveTimer)}s</span>`
          : `<span>⚡ RECHARGE ${Math.ceil(raid.overdriveCd)}s</span>`;
      odBtn.onclick = () => triggerOrbitalOverdrive();
      wrap.appendChild(odBtn);
    }
  }

  Object.entries(TROOPS).forEach(([k, t]) => {
    const cnt = raid.armyLeft[k] || 0;
    if (t.reqTech && cnt <= 0 && getAlienTechLvl(state, t.reqTech) < 1) return;
    const btn = document.createElement('button');
    btn.className = `t-card ${raid.selectedTroop === k ? 'active' : ''}`; btn.disabled = cnt <= 0;
    btn.innerHTML = `<span>${t.icon} ${t.name}</span><span class="t-cnt">${cnt}</span>`;
    btn.onclick = () => selectTroop(k);
    wrap.appendChild(btn);
  });
}

function updateRaidHUD() {
  const raid = session.raid; if (!raid) return;
  const m = Math.floor(raid.timer / 60), s = Math.floor(raid.timer % 60);
  $('r-timer').textContent = `${m}:${s < 10 ? '0' : ''}${s}`;
  $('r-pct').textContent = `${raid.pct || 0}%`;
  $('r-reg').textContent = `+${raid.lootReg}`; $('r-hel').textContent = `+${raid.lootHel}`;
  [1, 2, 3].forEach(i => { $(`rs${i}`).className = raid.stars >= i ? 'lit' : ''; });
}

function updateDefenseHUD() {
  const def = session.defense; if (!def) return;
  $('d-wave').textContent = `Wave ${def.waveNum}`;
  $('d-rem').textContent = `${def.remaining} / ${def.totalEnemies}`;
  const intEl = $('d-int');
  intEl.textContent = `${def.integrityPct}%`;
  intEl.style.color = def.integrityPct > 60 ? 'var(--green)' : def.integrityPct > 30 ? 'var(--gold)' : 'var(--danger)';

  const odBtn = $('btn-def-overdrive');
  if (odBtn && def.hero) {
    const alive = def.hero.hp > 0;
    const active = def.hero.overdriveTimer > 0;
    const ready = alive && def.overdriveCd <= 0;
    odBtn.disabled = !ready;
    odBtn.className = `t-card overdrive-btn ${ready ? 'ready' : active ? 'active' : ''}`;
    odBtn.innerHTML = !alive
      ? '<span>🦾 VANCE RECOVERING</span>'
      : ready
        ? '<span>⚡ ORBITAL OVERDRIVE</span>'
        : active
          ? `<span>⚡ OVERDRIVE ${Math.ceil(def.hero.overdriveTimer)}s</span>`
          : `<span>⚡ RECHARGE ${Math.ceil(def.overdriveCd)}s</span>`;
  }
}

// ---------------------------------------------------------------------------
// Dialogue box (queue + typewriter + animated portrait)
// ---------------------------------------------------------------------------
const dlg = { queue: [], lines: null, idx: 0, full: '', shown: 0, open: false, who: 'aria', blipAt: 0 };
const dlgCtx = $('dlg-portrait').getContext('2d');

export function enqueueDialogue(id) { if (DIALOGUES[id]) dlg.queue.push(id); }
function openLine() {
  const L = dlg.lines[dlg.idx], sp = SPEAKERS[L.who];
  dlg.who = L.who; dlg.full = L.text; dlg.shown = 0; dlg.blipAt = 0;
  $('dlg-name').textContent = sp.name; $('dlg-name').style.color = sp.color; $('dlg-role').textContent = sp.role;
  $('dialogue-box').classList.toggle('krall', L.who === 'krall');
  $('dlg-next').textContent = dlg.idx >= dlg.lines.length - 1 ? 'Done ✓' : 'Next ▸';
  SFX.hail();
}
function advanceDialogue() {
  if (!dlg.open) return;
  if (dlg.shown < dlg.full.length) { dlg.shown = dlg.full.length; return; }
  dlg.idx++;
  if (dlg.idx >= dlg.lines.length) closeDialogue(); else openLine();
}
function closeDialogue() {
  dlg.open = false; dlg.lines = null; session.dialogueOpen = false;
  $('dialogue-box').classList.remove('open', 'krall');
  showActionBar();
  saveGame();
}
function pumpDialogue() {
  if (dlg.open || !dlg.queue.length || !session.started || session.mode !== 'city') return;
  if ($('cutscene-canvas').style.display === 'block') return;
  dlg.lines = DIALOGUES[dlg.queue.shift()]; dlg.idx = 0; dlg.open = true; session.dialogueOpen = true;
  $('dialogue-box').classList.add('open');
  showActionBar();
  openLine();
}

let commTimer = 0, commWho = 'aria';
const commCtx = $('comm-portrait').getContext('2d');
export function showComm(who, text, secs = 8) {
  const sp = SPEAKERS[who];
  $('comm-who').textContent = sp.name; $('comm-who').style.color = sp.color; $('comm-text').textContent = text;
  const el = $('comm-bubble'); el.classList.add('show'); el.classList.toggle('krall', who === 'krall');
  commWho = who; commTimer = secs; SFX.hail();
}

export function updateUI(dt, now) {
  pumpDialogue();
  const t = now * 0.001;
  if (dlg.open) {
    if (dlg.shown < dlg.full.length) {
      dlg.shown = Math.min(dlg.full.length, dlg.shown + dt * 55);
      if (dlg.shown - dlg.blipAt > 3) { dlg.blipAt = dlg.shown; SFX.blip(); }
    }
    $('dlg-text').textContent = dlg.full.slice(0, Math.floor(dlg.shown));
    dlgCtx.clearRect(0, 0, 192, 192); drawPortrait(dlgCtx, 192, 192, dlg.who, t);
  }
  if (commTimer > 0) {
    commTimer -= dt;
    commCtx.clearRect(0, 0, 96, 96); drawPortrait(commCtx, 96, 96, commWho, t);
    if (commTimer <= 0) $('comm-bubble').classList.remove('show');
  }
  const heroPortrait = $('hero-portrait');
  if (heroPortrait && $('modal-hero').classList.contains('open')) {
    const hCtx = heroPortrait.getContext('2d');
    hCtx.clearRect(0, 0, 160, 160);
    drawPortrait(hCtx, 160, 160, 'vance', t);
  }
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------
function renderExpeditionMenu() {
  const lvl = state.hero.suitLvl || 1, suit = HERO_SUIT[lvl];
  const body = $('expedition-body');
  body.innerHTML = `<div style="font-size:12px;opacity:.85;margin-bottom:6px">Pilot <b>Commander Vance</b> in <b>${suit.name}</b> (Lv ${lvl}: ${suit.hp} HP, ${suit.dmg} DMG). Auto-harvest nodes, defeat Xylar patrols, complete the objective chain, and extract with your haul. Move with WASD / arrows or drag anywhere.</div>`;
  BIOMES.forEach(b => {
    const ok = biomeUnlocked(b);
    const row = document.createElement('div'); row.className = 'exp-biome' + (ok ? '' : ' locked');
    row.innerHTML = `<div class="orb" style="background:${b.orb}"></div><div class="info"><b>${b.name}</b><br>${ok ? 'Loot x' + (1 + 0.18 * (b.tier - 1) + 0.2 * (lvl - 1)).toFixed(2) + ' • Danger tier ' + b.tier : '🔒 Conquer ' + b.name + ' in the Galactic Atlas'}</div>`;
    const btn = document.createElement('button'); btn.className = 'btn btn-sm btn-green'; btn.textContent = ok ? '🚀 Launch' : '🔒'; btn.disabled = !ok;
    btn.dataset.biome = b.id;
    btn.onclick = () => {
      closeModal('modal-expedition');
      if (dlg.open) closeDialogue();
      startExpedition(b.id);
    };
    row.appendChild(btn); body.appendChild(row);
  });
}

export function initUI() {
  document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => closeModal(b.dataset.close); });
  $('btn-open-shop').onclick = () => openModal('modal-shop');
  $('btn-open-army').onclick = () => openModal('modal-army');
  $('btn-open-expedition').onclick = () => { renderExpeditionMenu(); openModal('modal-expedition'); };
  $('btn-open-galaxy').onclick = () => openModal('modal-galaxy');
  $('btn-logs').onclick = () => openModal('modal-logs');
  if ($('btn-leaderboard')) $('btn-leaderboard').onclick = () => openModal('modal-leaderboard');
  $('btn-account').onclick = () => openModal('modal-account');
  if ($('btn-title-account')) $('btn-title-account').onclick = () => openModal('modal-account');
  $('btn-collect-all').onclick = collectAll;
  $('btn-cancel-place').onclick = cancelPlacement;
  $('btn-end-raid').onclick = finishRaid;
  $('btn-intercept-raid').onclick = () => { if (session.mode === 'city') startDefenseWave(); };
  $('btn-end-defense').onclick = () => finishDefense(false);
  $('btn-def-overdrive').onclick = () => triggerOrbitalOverdrive();
  $('btn-return-city').onclick = () => {
    closeModal('modal-result');
    if (session.mode === 'defense') closeDefense();
    else closeRaid();
  };
  $('btn-zoom-in').onclick = () => zoomBy(1.15);
  $('btn-zoom-out').onclick = () => zoomBy(0.87);
  $('btn-recenter').onclick = recenterCamera;
  $('btn-lighting').onclick = () => {
    const next = state.settings.lighting === 'eclipse' ? 'day' : 'eclipse';
    state.settings.lighting = next;
    syncUtilityButtons();
    SFX.eclipse();
    toast(next === 'eclipse' ? '🌒 Earthshine Eclipse — glowing conduits & relics intensified' : '☀️ Lunar Day — full solar illumination', next === 'eclipse' ? '#a78bfa' : 'var(--gold)');
    saveGame();
  };
  if ($('btn-motion')) {
    $('btn-motion').onclick = () => {
      state.settings.reducedMotion = !state.settings.reducedMotion;
      syncUtilityButtons();
      SFX.click();
      toast(state.settings.reducedMotion ? '🧊 Reduced Motion ON — screen shake & bounce disabled' : '🎞️ Full Motion & Combat Juice ON', 'var(--gem)');
      saveGame(true);
    };
  }
  $('btn-mute').onclick = () => {
    SFX.setMuted(!SFX.muted); state.settings.muted = SFX.muted; SFX.init();
    syncUtilityButtons(); saveGame();
  };
  $('btn-save').onclick = () => saveGame(false);
  $('btn-reset').onclick = () => openModal('modal-reset');
  $('btn-claim-m').onclick = () => { if (claimObjective()) updateHUD(); };
  $('btn-claim-tribute').onclick = () => { claimTribute(); renderGalaxyModal(); };
  $('dialogue-box').addEventListener('click', e => { if (e.target.id !== 'dlg-skip') advanceDialogue(); });
  $('dlg-skip').onclick = e => { e.stopPropagation(); dlg.queue = []; closeDialogue(); };
  $('comm-bubble').onclick = () => { commTimer = 0; $('comm-bubble').classList.remove('show'); };
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') { cancelPlacement(); document.querySelectorAll('.modal-bg.open').forEach(m => { if (m.id !== 'modal-result') m.classList.remove('open'); }); }
    if ((e.key === ' ' || e.key === 'Enter') && dlg.open) { e.preventDefault(); advanceDialogue(); }
  });

  // Bus subscriptions
  on('toast', toast);
  on('selection', showActionBar);
  on('placement', refreshPlacementBanner);
  on('changed', () => { updateHUD(); showActionBar(); saveGame(); });
  on('dialogue', enqueueDialogue);
  on('loreUnlocked', l => { toast(`📜 Data log decrypted: ${l.title}`, 'var(--xeno)'); $('btn-logs').classList.add('new'); });

  on('raidStarted', raid => {
    if (dlg.open) closeDialogue();
    document.body.classList.add('in-combat');
    CITY_HUD.forEach(id => { $(id).style.display = 'none'; });
    $('action-bar').style.display = 'none'; $('place-banner').style.display = 'none';
    $('raid-hud-top').style.display = 'flex'; $('raid-tray').style.display = 'flex'; $('r-name').textContent = raid.planet.name;
    renderRaidTray(); updateRaidHUD();
  });
  on('raidTray', renderRaidTray);
  on('raidUpdated', updateRaidHUD);
  const CONFETTI_COLS = ['#38bdf8', '#2dd4bf', '#fbbf24', '#c084fc', '#34d399', '#f472b6'];
  let starTimers = [];
  function playVictoryCelebration(starsCount) {
    starTimers.forEach(t => clearTimeout(t));
    starTimers = [];
    const starsEl = $('res-stars');
    const conf = $('confetti-layer');
    if (conf) conf.innerHTML = '';
    const rm = !!(state.settings && state.settings.reducedMotion);

    starsEl.innerHTML = [1, 2, 3].map(i => `<span data-star="${i}" class="${rm && starsCount >= i ? 'lit' : ''}">★</span>`).join('');
    if (starsCount <= 0) return;

    if (!rm) {
      for (let i = 1; i <= starsCount; i++) {
        const tm = setTimeout(() => {
          const sp = starsEl.querySelector(`[data-star="${i}"]`);
          if (sp) { sp.classList.add('lit', 'slam'); }
          SFX.starSlam(i - 1);
        }, (i - 1) * 230 + 80);
        starTimers.push(tm);
      }
      if (conf) {
        for (let i = 0; i < 38; i++) {
          const el = document.createElement('span');
          el.className = 'confetti-piece';
          el.style.left = `${4 + Math.random() * 92}%`;
          el.style.background = CONFETTI_COLS[i % CONFETTI_COLS.length];
          el.style.animationDelay = `${(Math.random() * 0.45).toFixed(2)}s`;
          el.style.animationDuration = `${(1.3 + Math.random() * 0.9).toFixed(2)}s`;
          el.style.setProperty('--drift', `${Math.round((Math.random() - 0.5) * 90)}px`);
          conf.appendChild(el);
        }
        starTimers.push(setTimeout(() => { if (conf) conf.innerHTML = ''; }, 2400));
      }
    }
  }

  on('raidFinished', (raid, firstConq) => {
    const p = raid.planet;
    const isCitadelWin = p.id === 'xylar_citadel' && raid.stars >= 1;
    $('res-title').textContent = isCitadelWin
      ? '👑 XYLAR CITADEL DEFEATED!'
      : p.isPvp
        ? (raid.stars >= 1 ? '⚔️ PVP RAID VICTORY!' : '💥 PVP RAID ENDED')
        : p.isWarp
          ? (raid.stars >= 1 ? `🌀 WARP TIER ${p.warpTier} CLEARED!` : `🌀 WARP TIER ${p.warpTier} ENDED`)
          : (raid.stars >= 1 ? '🏆 PLANETARY VICTORY!' : '💥 RAID ENDED');
    $('res-sub').textContent = `${p.name} — ${raid.pct || 0}% destroyed`;

    let extra = '';
    if (p.isPvp && raid.stars >= 1) {
      const wins = (state.pvp && state.pvp.wins) || 1;
      extra = `<div style="margin-top:6px; color:var(--xeno); font-weight:800;">💠 PvP Bounty: +${raid.xenoAward || 0} Xeno-Cores<br><span style="color:var(--gold)">🏆 PvP Wins: ${wins} (+150 Power Score)</span><br><small style="color:var(--muted); font-weight:600;">Async snapshot raid — rival colony was not harmed.</small></div>`;
    } else if (p.isWarp && raid.stars >= 1) {
      extra = `<div style="margin-top:6px; color:var(--xeno); font-weight:800;">💠 Warp Salvage: +${raid.xenoAward || 0} Xeno-Cores${raid.warpNewBest ? `<br><span style="color:var(--gold)">🌟 NEW HIGHEST WARP TIER: TIER ${p.warpTier}!</span>` : ''}</div>`;
    } else if (isCitadelWin) {
      extra = `<div class="victory-debrief" style="margin-top:8px; text-align:left;">🏆 <strong>CAMPAIGN VICTORY DEBRIEF</strong><br>Archon Krall's flagship Citadel has fallen! +${raid.xenoAward || p.xeno}💠 Xeno-Cores earned &amp; <strong>Endless Warp Mastery</strong> unlocked!</div>`;
    } else if (firstConq) {
      extra = `<div style="margin-top:6px; color:var(--green); font-weight:800;">🌟 CONQUERED! +${raid.xenoAward || p.xeno}💠 Xeno-Cores &amp; permanent colony tribute unlocked!</div>`;
    }
    $('res-det').innerHTML = `Loot: <strong style="color:var(--gold)">+${raid.lootReg} Regolith</strong> &amp; <strong style="color:var(--helium)">+${raid.lootHel} Helium-3</strong>${extra}`;
    $('modal-result').classList.add('open');
    playVictoryCelebration(raid.stars || 0);
  });
  on('raidClosed', () => {
    document.body.classList.remove('in-combat');
    CITY_HUD.forEach(id => { $(id).style.display = 'flex'; });
    $('raid-hud-top').style.display = 'none'; $('raid-tray').style.display = 'none';
    recenterCamera(); updateHUD();
  });

  on('defenseStarted', () => {
    if (dlg.open) closeDialogue();
    document.body.classList.add('in-combat');
    CITY_HUD.forEach(id => { $(id).style.display = 'none'; });
    $('action-bar').style.display = 'none'; $('place-banner').style.display = 'none';
    $('defense-hud-top').style.display = 'flex'; $('defense-tray').style.display = 'flex';
    recenterCamera(); updateDefenseHUD();
  });
  on('defenseUpdated', updateDefenseHUD);
  on('defenseFinished', def => {
    const s = def.summary;
    if (s.victory) {
      $('res-title').textContent = `🛡️ WAVE ${s.waveNum} REPELLED!`;
      $('res-sub').textContent = `Aegis Base Held (${def.integrityPct}% Integrity) — Damaged structures auto-repaired!`;
      $('res-det').innerHTML = `Xylar Salvage Earned:<br>
        <strong style="color:var(--xeno)">+${s.rewards.xeno}💠 Xeno-Cores</strong> •
        <strong style="color:var(--gold)">+${s.rewards.reg}⛏</strong> •
        <strong style="color:var(--helium)">+${s.rewards.hel}⚗</strong>`;
      $('modal-result').classList.add('open');
      playVictoryCelebration(3);
    } else {
      $('res-title').textContent = `⚠️ BASE BREACHED (WAVE ${s.waveNum})`;
      $('res-sub').textContent = 'Emergency Orbital Shields Active (3m Grace) — All structures auto-repaired!';
      $('res-det').innerHTML = `Partial salvage lost: <strong style="color:var(--danger)">-${s.loss.reg}⛏ / -${s.loss.hel}⚗</strong><br>
        <span style="color:var(--muted)">No buildings were permanently lost. Reinforce defenses &amp; walls!</span>`;
      $('modal-result').classList.add('open');
      playVictoryCelebration(0);
    }
  });
  on('defenseClosed', () => {
    document.body.classList.remove('in-combat');
    CITY_HUD.forEach(id => { $(id).style.display = 'flex'; });
    $('defense-hud-top').style.display = 'none'; $('defense-tray').style.display = 'none';
    recenterCamera(); updateHUD();
  });

  on('cloudStatus', syncCloudBadges);
  on('cloudConflict', () => {
    syncCloudBadges();
    openModal('modal-account');
  });

  syncUtilityButtons();
  syncCloudBadges();
}
