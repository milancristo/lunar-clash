/* ============================================================================
   config.js — all static game data (no logic that touches game state).
   Buildings, obstacles, troops, planets. Later milestones extend this file
   with alien units, hero stats and universe data.
   ============================================================================ */

// ---------- Grid / projection constants ----------
export const GRID = 24;          // city is GRID x GRID tiles
export const TILE_W = 54;        // iso tile width in px (at zoom 1)
export const TILE_H = 27;        // iso tile height in px

// ---------- Save constants ----------
export const SAVE_KEY = 'lunar_clash_save';
export const SAVE_VERSION = 3;
export const LEGACY_SAVE_KEYS = ['lunar_clash_city_v2'];

// ---------- 3-resource economy ----------
export const RESOURCES = {
  reg:  { name: 'Regolith Alloy',  short: 'Regolith',  icon: '⛏️', color: '#fbbf24' },
  hel:  { name: 'Helium-3 Plasma', short: 'Helium-3',  icon: '⚗️', color: '#c084fc' },
  xeno: { name: 'Xeno-Cores',      short: 'Xeno-Core', icon: '💠', color: '#2dd4bf' }
};

// ---------- Visual evolution tiers ----------
// Lv1 = makeshift salvaged scrap, Lv2-3 = pressurized white lunar modules,
// Lv4-5 = sleek glowing alien-hybrid megastructures.
export function tierForLevel(level) { return level <= 1 ? 1 : level <= 3 ? 2 : 3; }
export const TIER_NAMES = { 1: 'Salvaged', 2: 'Pressurized', 3: 'Alien-Hybrid' };

export const DEPTS = [
  { id: 'civic',    name: '🏙️ Civic & Housing' },
  { id: 'industry', name: '⚡ Industry & Power' },
  { id: 'military', name: '🛡️ Military & Defense' },
  { id: 'science',  name: '🚀 Science & Space' }
];

// ---------- Buildings ----------
// size = footprint in tiles, hp = base hit points, time = build seconds,
// pwrUse/pwrGen = power per level, reqHq = Command HQ level needed.
export const BDEF = {
  hq: {
    dept: 'civic', name: 'Command HQ', icon: '🏛️', size: 3, hp: 900, costReg: 0, costHel: 0, time: 12,
    pwrUse: 0, pwrGen: 10, max: 1, reqHq: 1,
    lvNames: ['Crashed Aegis-9 Hull', 'Repaired Command Module', 'Pressurized Command Center', 'Alien-Hybrid Command Spire', 'Xylar-Hybrid Citadel'],
    desc: 'The wreck of the UNSC Aegis-9. Repair and upgrade it to unlock tech, storage and the stars.'
  },
  biodome:   { dept: 'civic', name: 'Bio-Dome Housing', icon: '🌿', size: 2, hp: 320, costReg: 160, costHel: 40, time: 6, pwrUse: 2, pwrGen: 0, pop: 12, max: 6, reqHq: 1, desc: 'Pressurized habitat that produces oxygen and houses colonists.' },
  engbay:    { dept: 'civic', name: 'Engineering Bay', icon: '🛠️', size: 2, hp: 300, costReg: 260, costHel: 100, time: 8, pwrUse: 2, pwrGen: 0, builders: 1, max: 3, reqHq: 1, desc: 'Adds +1 simultaneous Engineer drone to build, upgrade and clear debris.' },
  plaza:     { dept: 'civic', name: 'Lunar Plaza', icon: '⛲', size: 2, hp: 240, costReg: 120, costHel: 20, time: 4, pwrUse: 1, pwrGen: 0, max: 4, reqHq: 1, desc: 'Colonist gathering hub. Boosts nearby collectors by +25%.' },

  extractor: { dept: 'industry', name: 'Regolith Extractor', icon: '⛏️', size: 2, hp: 280, costReg: 100, costHel: 0, time: 5, pwrUse: 2, pwrGen: 0, prodReg: 9, cap: 260, max: 5, reqHq: 1, desc: 'Drills Regolith Alloy out of the lunar crust. Tap the bubble to collect.' },
  refinery:  { dept: 'industry', name: 'Helium-3 Refinery', icon: '⚗️', size: 2, hp: 280, costReg: 120, costHel: 0, time: 5, pwrUse: 2, pwrGen: 0, prodHel: 7, cap: 220, max: 5, reqHq: 1, desc: 'Refines glowing Helium-3 Plasma for troops, domes and research.' },
  vault:     { dept: 'industry', name: 'Resource Vault', icon: '🏦', size: 2, hp: 480, costReg: 180, costHel: 60, time: 7, pwrUse: 1, pwrGen: 0, storeReg: 1500, storeHel: 1200, storeXeno: 100, max: 4, reqHq: 1, desc: 'Armored bunker raising max Regolith, Helium-3 and Xeno-Core storage.' },
  solar:     { dept: 'industry', name: 'Solar Array', icon: '☀️', size: 2, hp: 220, costReg: 90, costHel: 20, time: 4, pwrUse: 0, pwrGen: 14, max: 8, reqHq: 1, desc: 'Photovoltaic panels supplying Power to every department.' },

  barracks:  { dept: 'military', name: 'Space Barracks', icon: '🪖', size: 2, hp: 360, costReg: 180, costHel: 60, time: 7, pwrUse: 3, pwrGen: 0, max: 2, reqHq: 1, desc: 'Trains expedition troops for planetary raids.' },
  camp:      { dept: 'military', name: 'Army Camp', icon: '🚩', size: 2, hp: 300, costReg: 160, costHel: 50, time: 6, pwrUse: 2, pwrGen: 0, armyCap: 15, max: 4, reqHq: 1, desc: 'Expands army capacity (+15/lv) and stations your troops.' },
  heropad:   {
    dept: 'military', name: 'Hero Pad', icon: '🦾', size: 2, hp: 460, costReg: 350, costHel: 180, time: 10, pwrUse: 3, pwrGen: 0, max: 1, reqHq: 2,
    lvNames: ['Vance Hero Pad', 'Exo-Suit Launch Bay', 'Tactical Hero Pad', 'Xeno-Forge Hero Pad', 'Apex Overdrive Pad'],
    desc: 'Equips Commander Vance with an upgradeable Exo-Suit and deploys him into raids with Orbital Overdrive.'
  },
  laser:     { dept: 'military', name: 'Laser Cannon', icon: '🔫', size: 2, hp: 340, costReg: 150, costHel: 50, time: 6, pwrUse: 3, pwrGen: 0, range: 5.5, dmg: 22, rate: 0.65, max: 6, reqHq: 1, desc: 'Rapid-fire single-target laser turret.' },
  mortar:    { dept: 'military', name: 'Plasma Mortar', icon: '💥', size: 2, hp: 380, costReg: 280, costHel: 120, time: 9, pwrUse: 4, pwrGen: 0, range: 7.5, dmg: 52, splash: 1.8, rate: 2.2, max: 4, reqHq: 2, desc: 'Long-range splash-damage plasma artillery.' },
  railgun:   { dept: 'military', name: 'Railgun Tower', icon: '⚡', size: 2, hp: 420, costReg: 400, costHel: 200, time: 11, pwrUse: 5, pwrGen: 0, range: 8.5, dmg: 95, rate: 1.9, max: 3, reqHq: 3, desc: 'High-velocity sniper tower with massive single-target damage.' },
  wall:      { dept: 'military', name: 'Titanium Wall', icon: '🧱', size: 1, hp: 460, costReg: 35, costHel: 0, time: 0, pwrUse: 0, pwrGen: 0, max: 60, reqHq: 1, desc: '1x1 barrier that auto-connects to adjacent walls.' },

  lab:       { dept: 'science', name: 'Research Lab', icon: '🔬', size: 2, hp: 360, costReg: 240, costHel: 140, time: 8, pwrUse: 3, pwrGen: 0, max: 1, reqHq: 1, desc: 'Spend Helium-3 to permanently upgrade troop HP & damage.' },
  starport:  { dept: 'science', name: 'Starport Launchpad', icon: '🚀', size: 3, hp: 500, costReg: 260, costHel: 140, time: 9, pwrUse: 4, pwrGen: 0, max: 1, reqHq: 1, desc: 'Unlocks Galaxy Map raids and collects passive Galactic Tribute.' }
};

/** Display name of a building at its current level (tier-aware). */
export function buildingLabel(type, level) {
  const d = BDEF[type];
  if (d.lvNames) return d.lvNames[Math.min(level, d.lvNames.length) - 1];
  return `${TIER_NAMES[tierForLevel(level)]} ${d.name}`;
}

// ---------- Commander Vance Exo-Suit (Lv 1-5, upgraded with Xeno-Cores) ----------
export const HERO_SUIT = [
  null, // 1-indexed
  {
    lvl: 1, name: 'Mk.I Salvaged Exo-Frame', costXeno: 0,
    hp: 620, dmg: 48, range: 3.1, speed: 2.35, rate: 0.72, color: '#38bdf8', aura: 'rgba(56,189,248,0.45)',
    overdrive: { duration: 7.0, radius: 5.0, shield: 180, fireMult: 1.55, speedMult: 1.28, cooldown: 24 }
  },
  {
    lvl: 2, name: 'Mk.II Pressurized Vanguard', costXeno: 12,
    hp: 860, dmg: 68, range: 3.3, speed: 2.50, rate: 0.66, color: '#60a5fa', aura: 'rgba(96,165,250,0.55)',
    overdrive: { duration: 8.0, radius: 5.5, shield: 260, fireMult: 1.65, speedMult: 1.32, cooldown: 22 }
  },
  {
    lvl: 3, name: 'Mk.III Titanium Aegis Rig', costXeno: 24,
    hp: 1180, dmg: 94, range: 3.5, speed: 2.65, rate: 0.60, color: '#facc15', aura: 'rgba(250,204,21,0.55)',
    overdrive: { duration: 9.0, radius: 6.0, shield: 360, fireMult: 1.75, speedMult: 1.36, cooldown: 20 }
  },
  {
    lvl: 4, name: 'Mk.IV Xeno-Core Hybrid Suit', costXeno: 40,
    hp: 1580, dmg: 128, range: 3.8, speed: 2.80, rate: 0.54, color: '#2dd4bf', aura: 'rgba(45,212,191,0.7)',
    overdrive: { duration: 10.0, radius: 6.6, shield: 500, fireMult: 1.85, speedMult: 1.42, cooldown: 18 }
  },
  {
    lvl: 5, name: 'Mk.V Apex Sovereign Exo-Suit', costXeno: 65,
    hp: 2100, dmg: 175, range: 4.1, speed: 3.00, rate: 0.48, color: '#c084fc', aura: 'rgba(192,132,252,0.85)',
    overdrive: { duration: 11.5, radius: 7.2, shield: 680, fireMult: 2.00, speedMult: 1.48, cooldown: 16 }
  }
];

// ---------- Clearable obstacles (crash debris & alien relics) ----------
// cost: what the engineer needs, time: clear seconds, reward: [min,max] ranges.
export const OBSTACLES = {
  wreck:   { name: 'Crash Wreckage',    icon: '🔩', cost: { reg: 40 }, time: 4, reward: { reg: [35, 70], hel: [10, 30] }, xp: 10,
             desc: 'Twisted hull plating from the Aegis-9. Salvage it for alloy and plasma cells.' },
  boulder: { name: 'Lunar Boulder',     icon: '🪨', cost: { reg: 50 }, time: 6, reward: { reg: [45, 90] }, xp: 10,
             desc: 'A boulder thrown up by the impact. Break it down for raw regolith.' },
  crater:  { name: 'Impact Crater',     icon: '🕳️', cost: { reg: 30 }, time: 5, reward: { reg: [30, 60], hel: [0, 20] }, xp: 10,
             desc: 'Fill and level this crater to reclaim the buildable ground.' },
  relic:   { name: 'Buried Alien Relic', icon: '🔮', cost: { hel: 60 }, time: 9, reward: { xeno: [6, 12], reg: [30, 60] }, xp: 35, lore: true,
             desc: 'Glowing Xylar technology buried in the regolith. Excavate it for Xeno-Cores and a data log.' }
};

// ---------- Offensive troops (human + reverse-engineered hybrid) ----------
export const TROOPS = {
  marine: { name: 'Astro-Marine',  icon: '👨‍🚀', space: 1, costHel: 25,  hp: 110, dmg: 18, range: 2.4, speed: 2.3, rate: 0.75, prefDef: false, flying: false, reqHq: 1, color: '#38bdf8', desc: 'Agile pulse-rifle infantry.' },
  drone:  { name: 'Recon Drone',   icon: '🛸', space: 2, costHel: 55,  hp: 140, dmg: 26, range: 2.8, speed: 3.1, rate: 0.65, prefDef: false, flying: true,  reqHq: 1, color: '#34d399', desc: 'Fast hover-drone that flies over walls.' },
  mech:   { name: 'Exo-Mech',      icon: '🤖', space: 4, costHel: 110, hp: 460, dmg: 38, range: 2.6, speed: 1.5, rate: 1.15, prefDef: true,  flying: false, reqHq: 1, color: '#fbbf24', desc: 'Armored walker that prioritizes enemy defenses.' },
  titan:  { name: 'Plasma Titan',  icon: '🦾', space: 6, costHel: 210, hp: 850, dmg: 78, range: 3.2, speed: 1.2, rate: 1.40, splash: 1.3, prefDef: false, flying: false, reqHq: 2, color: '#c084fc', desc: 'Colossal siege mech with splash plasma cannons.' },
  phase:  { name: 'Phase Trooper', icon: '👻', space: 3, costHel: 95,  hp: 260, dmg: 44, range: 2.9, speed: 2.85, rate: 0.58, prefDef: false, flying: false, phaseWalk: true, reqHq: 2, reqTech: 'phaseTroopers', color: '#2dd4bf', desc: 'Reverse-engineered Xylar-hybrid elite that phases straight through enemy walls.' }
};

// ---------- Xylar Syndicate alien enemies (home-base Defense Waves) ----------
export const ALIEN_UNITS = {
  skitter:   { name: 'Skitter Drone',    icon: '🕷️', hp: 95,  dmg: 14, range: 1.3, speed: 2.95, rate: 0.62, prefDef: false, flying: false, color: '#2dd4bf', accent: '#a855f7', desc: 'Fast Xylar swarm drone targeting nearby structures.' },
  stalker:   { name: 'Plasma Stalker',   icon: '👾', hp: 195, dmg: 26, range: 3.3, speed: 1.95, rate: 0.95, prefDef: false, flying: false, bonusWall: 1.65, color: '#a855f7', accent: '#f43f5e', desc: 'Ranged Xylar infantry that melts walls and turrets from medium distance.' },
  hovertank: { name: 'Xylar Hover-Tank', icon: '🛸', hp: 560, dmg: 48, range: 3.6, speed: 1.35, rate: 1.45, prefDef: true,  flying: false, splash: 1.2, color: '#7c3aed', accent: '#2dd4bf', desc: 'Heavy armored siege hover-tank prioritizing defense turrets.' },
  dropship:  { name: 'Vanguard Dropship', icon: '☄️', hp: 420, dmg: 38, range: 3.0, speed: 2.25, rate: 1.05, prefHqRes: true, flying: true, color: '#c084fc', accent: '#5eead4', minWave: 3, desc: 'Flying alien gunship (Wave 3+) that bypasses walls to strike HQ & resource buildings.' }
};

// ---------- Reverse-engineered Alien Tech (Research Lab -> Xeno-Core powered) ----------
export const ALIEN_TECH = {
  shields: {
    id: 'shields', name: 'Aegis Plasma Shields', icon: '🛡️', maxLvl: 3, costs: [8, 16, 28],
    desc: 'Adds regenerating energy shield HP to Command HQ and all defense turrets during Defense Waves.',
    effect: lvl => lvl === 0 ? 'Not researched' : `+${Math.round((0.20 + lvl * 0.15) * 100)}% max HP energy shields (auto-regen)`
  },
  phaseTroopers: {
    id: 'phaseTroopers', name: 'Phase Troopers', icon: '👻', maxLvl: 3, costs: [10, 20, 34],
    desc: 'Unlocks trainable elite Phase Troopers that phase straight through enemy walls. Higher levels boost their stats.',
    effect: lvl => lvl === 0 ? 'Unlocks Phase Troopers in Barracks' : `Unlocked • +${(lvl - 1) * 25}% Phase Trooper HP & DMG`
  },
  capacitor: {
    id: 'capacitor', name: 'Xeno-Capacitor Overclock', icon: '⚡', maxLvl: 3, costs: [9, 18, 30],
    desc: 'Supercharges all home-base defense turret fire rates and converts beams into teal plasma tracers.',
    effect: lvl => lvl === 0 ? 'Not researched' : `+${lvl * 18}% turret fire rate & teal plasma tracers`
  },
  siphon: {
    id: 'siphon', name: 'Relic Siphon', icon: '💠', maxLvl: 3, costs: [10, 20, 32],
    desc: 'Extracts extra Xeno-Cores from every Defense Wave victory and planetary conquest.',
    effect: lvl => lvl === 0 ? 'Not researched' : `+${lvl * 35}% Xeno-Core yield from raids & defenses`
  }
};

// ---------- Planets & Lunar Outposts (raid targets). Reworked into 3-Act Galactic Atlas in Milestone 4. ----------
export const PLANETS = [
  {
    id: 'lunar_relay', name: 'Dark Side Relay Alpha', tier: 'Act 1 • Lunar Outpost 1', reqHq: 1, lunar: true,
    orb: 'radial-gradient(circle at 30% 30%, #94a3b8, #1e293b)',
    ground1: '#232838', ground2: '#1a1f2d', rim: '#3f4966',
    lootReg: 420, lootHel: 320, xeno: 6, tribReg: 110, tribHel: 90,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 1 }, { t: 'extractor', gx: 7, gy: 10, l: 1 }, { t: 'solar', gx: 14, gy: 10, l: 1 },
      { t: 'laser', gx: 10, gy: 7, l: 1 },
      { t: 'wall', gx: 9, gy: 9, l: 1 }, { t: 'wall', gx: 10, gy: 9, l: 1 }, { t: 'wall', gx: 11, gy: 9, l: 1 }, { t: 'wall', gx: 12, gy: 9, l: 1 }
    ]
  },
  {
    id: 'lunar_pit', name: 'Tycho Xylar Foundry', tier: 'Act 1 • Lunar Outpost 2', reqHq: 2, lunar: true,
    orb: 'radial-gradient(circle at 30% 30%, #64748b, #0f172a)',
    ground1: '#202236', ground2: '#161828', rim: '#4c3f6b',
    lootReg: 680, lootHel: 520, xeno: 9, tribReg: 180, tribHel: 150,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 2 }, { t: 'extractor', gx: 7, gy: 9, l: 2 }, { t: 'refinery', gx: 14, gy: 9, l: 2 },
      { t: 'laser', gx: 9, gy: 7, l: 2 }, { t: 'laser', gx: 12, gy: 14, l: 2 },
      { t: 'wall', gx: 9, gy: 9, l: 2 }, { t: 'wall', gx: 10, gy: 9, l: 2 }, { t: 'wall', gx: 11, gy: 9, l: 2 }, { t: 'wall', gx: 12, gy: 9, l: 2 },
      { t: 'wall', gx: 9, gy: 13, l: 2 }, { t: 'wall', gx: 10, gy: 13, l: 2 }, { t: 'wall', gx: 11, gy: 13, l: 2 }, { t: 'wall', gx: 12, gy: 13, l: 2 }
    ]
  },
  {
    id: 'lunar_spire', name: "Krall's Listening Spire", tier: 'Act 1 • Lunar Outpost 3', reqHq: 2, lunar: true,
    orb: 'radial-gradient(circle at 30% 30%, #c084fc, #1e1b4b)',
    ground1: '#231b38', ground2: '#181129', rim: '#5b3c8a',
    lootReg: 960, lootHel: 760, xeno: 14, tribReg: 260, tribHel: 220,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 3 }, { t: 'vault', gx: 7, gy: 10, l: 2 }, { t: 'refinery', gx: 14, gy: 10, l: 2 },
      { t: 'laser', gx: 8, gy: 7, l: 2 }, { t: 'laser', gx: 13, gy: 7, l: 2 }, { t: 'mortar', gx: 10, gy: 14, l: 1 },
      { t: 'wall', gx: 9, gy: 9, l: 2 }, { t: 'wall', gx: 10, gy: 9, l: 2 }, { t: 'wall', gx: 11, gy: 9, l: 2 }, { t: 'wall', gx: 12, gy: 9, l: 2 }, { t: 'wall', gx: 13, gy: 9, l: 2 },
      { t: 'wall', gx: 9, gy: 13, l: 2 }, { t: 'wall', gx: 10, gy: 13, l: 2 }, { t: 'wall', gx: 11, gy: 13, l: 2 }, { t: 'wall', gx: 12, gy: 13, l: 2 }, { t: 'wall', gx: 13, gy: 13, l: 2 }
    ]
  },
  {
    id: 'mars', name: 'Mars Outpost', tier: 'Act 2 • Tier 1', reqHq: 2,
    orb: 'radial-gradient(circle at 30% 30%, #fb923c, #9a3412)',
    ground1: '#5c2818', ground2: '#471e12', rim: '#7c3620',
    lootReg: 550, lootHel: 420, xeno: 5, tribReg: 180, tribHel: 140,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 1 }, { t: 'extractor', gx: 7, gy: 10, l: 1 }, { t: 'refinery', gx: 14, gy: 10, l: 1 },
      { t: 'laser', gx: 10, gy: 7, l: 1 }, { t: 'laser', gx: 10, gy: 14, l: 1 },
      { t: 'wall', gx: 9, gy: 9, l: 1 }, { t: 'wall', gx: 10, gy: 9, l: 1 }, { t: 'wall', gx: 11, gy: 9, l: 1 }, { t: 'wall', gx: 12, gy: 9, l: 1 }, { t: 'wall', gx: 13, gy: 9, l: 1 },
      { t: 'wall', gx: 9, gy: 13, l: 1 }, { t: 'wall', gx: 10, gy: 13, l: 1 }, { t: 'wall', gx: 11, gy: 13, l: 1 }, { t: 'wall', gx: 12, gy: 13, l: 1 }, { t: 'wall', gx: 13, gy: 13, l: 1 }
    ]
  },
  {
    id: 'europa', name: 'Europa Ice Bastion', tier: 'Tier 2 • Medium', reqHq: 1,
    orb: 'radial-gradient(circle at 30% 30%, #7dd3fc, #0369a1)',
    ground1: '#153a52', ground2: '#0f2b3d', rim: '#256085',
    lootReg: 950, lootHel: 750, xeno: 9, tribReg: 320, tribHel: 260,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 2 }, { t: 'extractor', gx: 7, gy: 8, l: 2 }, { t: 'refinery', gx: 14, gy: 8, l: 2 },
      { t: 'vault', gx: 7, gy: 13, l: 2 }, { t: 'solar', gx: 14, gy: 13, l: 2 },
      { t: 'laser', gx: 9, gy: 7, l: 2 }, { t: 'laser', gx: 12, gy: 14, l: 2 }, { t: 'mortar', gx: 13, gy: 10, l: 1 },
      { t: 'wall', gx: 9, gy: 9, l: 2 }, { t: 'wall', gx: 10, gy: 9, l: 2 }, { t: 'wall', gx: 11, gy: 9, l: 2 }, { t: 'wall', gx: 12, gy: 9, l: 2 },
      { t: 'wall', gx: 9, gy: 10, l: 2 }, { t: 'wall', gx: 9, gy: 11, l: 2 }, { t: 'wall', gx: 9, gy: 12, l: 2 },
      { t: 'wall', gx: 9, gy: 13, l: 2 }, { t: 'wall', gx: 10, gy: 13, l: 2 }, { t: 'wall', gx: 11, gy: 13, l: 2 }, { t: 'wall', gx: 12, gy: 13, l: 2 }
    ]
  },
  {
    id: 'titan', name: 'Titan Methane Docks', tier: 'Tier 3 • Hard', reqHq: 2,
    orb: 'radial-gradient(circle at 30% 30%, #fcd34d, #b45309)',
    ground1: '#4d3a18', ground2: '#3b2c11', rim: '#6e5424',
    lootReg: 1500, lootHel: 1200, xeno: 12, tribReg: 520, tribHel: 440,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 3 }, { t: 'extractor', gx: 6, gy: 10, l: 3 }, { t: 'refinery', gx: 15, gy: 10, l: 3 },
      { t: 'vault', gx: 10, gy: 6, l: 3 }, { t: 'vault', gx: 10, gy: 15, l: 3 },
      { t: 'laser', gx: 8, gy: 8, l: 3 }, { t: 'laser', gx: 13, gy: 8, l: 3 }, { t: 'laser', gx: 8, gy: 13, l: 3 },
      { t: 'mortar', gx: 13, gy: 13, l: 2 }, { t: 'railgun', gx: 10, gy: 8, l: 1 },
      { t: 'wall', gx: 9, gy: 9, l: 3 }, { t: 'wall', gx: 10, gy: 9, l: 3 }, { t: 'wall', gx: 11, gy: 9, l: 3 }, { t: 'wall', gx: 12, gy: 9, l: 3 }, { t: 'wall', gx: 13, gy: 9, l: 3 },
      { t: 'wall', gx: 9, gy: 13, l: 3 }, { t: 'wall', gx: 10, gy: 13, l: 3 }, { t: 'wall', gx: 11, gy: 13, l: 3 }, { t: 'wall', gx: 12, gy: 13, l: 3 }, { t: 'wall', gx: 13, gy: 13, l: 3 }
    ]
  },
  {
    id: 'kepler', name: 'Kepler-186f Colony', tier: 'Tier 4 • Very Hard', reqHq: 2,
    orb: 'radial-gradient(circle at 30% 30%, #34d399, #065f46)',
    ground1: '#144233', ground2: '#0e3025', rim: '#1e634c',
    lootReg: 2400, lootHel: 1900, xeno: 17, tribReg: 800, tribHel: 680,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 4 }, { t: 'biodome', gx: 6, gy: 7, l: 3 }, { t: 'biodome', gx: 15, gy: 7, l: 3 },
      { t: 'extractor', gx: 6, gy: 14, l: 4 }, { t: 'refinery', gx: 15, gy: 14, l: 4 },
      { t: 'laser', gx: 8, gy: 10, l: 4 }, { t: 'laser', gx: 13, gy: 10, l: 4 },
      { t: 'mortar', gx: 10, gy: 7, l: 3 }, { t: 'mortar', gx: 10, gy: 14, l: 3 },
      { t: 'railgun', gx: 8, gy: 8, l: 2 }, { t: 'railgun', gx: 13, gy: 13, l: 2 },
      { t: 'wall', gx: 7, gy: 9, l: 4 }, { t: 'wall', gx: 7, gy: 10, l: 4 }, { t: 'wall', gx: 7, gy: 11, l: 4 }, { t: 'wall', gx: 7, gy: 12, l: 4 },
      { t: 'wall', gx: 15, gy: 9, l: 4 }, { t: 'wall', gx: 15, gy: 10, l: 4 }, { t: 'wall', gx: 15, gy: 11, l: 4 }, { t: 'wall', gx: 15, gy: 12, l: 4 }
    ]
  },
  {
    id: 'obsidian', name: 'Obsidian Prime Citadel', tier: 'Tier 5 • Boss', reqHq: 3,
    orb: 'radial-gradient(circle at 30% 30%, #f43f5e, #4c0519)',
    ground1: '#3b111c', ground2: '#290a12', rim: '#611b2d',
    lootReg: 4200, lootHel: 3500, xeno: 27, tribReg: 1400, tribHel: 1200,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 5 }, { t: 'vault', gx: 6, gy: 10, l: 5 }, { t: 'vault', gx: 15, gy: 10, l: 5 },
      { t: 'extractor', gx: 10, gy: 5, l: 5 }, { t: 'refinery', gx: 10, gy: 16, l: 5 },
      { t: 'laser', gx: 8, gy: 8, l: 5 }, { t: 'laser', gx: 13, gy: 8, l: 5 }, { t: 'laser', gx: 8, gy: 13, l: 5 }, { t: 'laser', gx: 13, gy: 13, l: 5 },
      { t: 'mortar', gx: 10, gy: 7, l: 4 }, { t: 'mortar', gx: 10, gy: 14, l: 4 },
      { t: 'railgun', gx: 7, gy: 10, l: 3 }, { t: 'railgun', gx: 14, gy: 10, l: 3 },
      { t: 'wall', gx: 7, gy: 7, l: 5 }, { t: 'wall', gx: 8, gy: 7, l: 5 }, { t: 'wall', gx: 9, gy: 7, l: 5 }, { t: 'wall', gx: 12, gy: 7, l: 5 }, { t: 'wall', gx: 13, gy: 7, l: 5 }, { t: 'wall', gx: 14, gy: 7, l: 5 },
      { t: 'wall', gx: 7, gy: 15, l: 5 }, { t: 'wall', gx: 8, gy: 15, l: 5 }, { t: 'wall', gx: 9, gy: 15, l: 5 }, { t: 'wall', gx: 12, gy: 15, l: 5 }, { t: 'wall', gx: 13, gy: 15, l: 5 }, { t: 'wall', gx: 14, gy: 15, l: 5 }
    ]
  }
];

