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
  biodome:   { dept: 'civic', name: 'Bio-Dome Housing', icon: '🌿', size: 2, hp: 340, costReg: 140, costHel: 30, time: 6, pwrUse: 2, pwrGen: 0, pop: 12, max: 6, reqHq: 1, desc: 'Pressurized habitat that produces oxygen and houses colonists.' },
  engbay:    { dept: 'civic', name: 'Engineering Bay', icon: '🛠️', size: 2, hp: 320, costReg: 220, costHel: 80, time: 10, pwrUse: 2, pwrGen: 0, builders: 1, max: 3, reqHq: 1, desc: 'Adds +1 simultaneous Engineer drone to build, upgrade and clear debris.' },
  plaza:     { dept: 'civic', name: 'Lunar Plaza', icon: '⛲', size: 2, hp: 260, costReg: 110, costHel: 20, time: 5, pwrUse: 1, pwrGen: 0, max: 4, reqHq: 1, desc: 'Colonist gathering hub. Boosts nearby collectors by +25%.' },

  extractor: { dept: 'industry', name: 'Regolith Extractor', icon: '⛏️', size: 2, hp: 290, costReg: 85, costHel: 0, time: 5, pwrUse: 2, pwrGen: 0, prodReg: 11, cap: 300, max: 5, reqHq: 1, desc: 'Drills Regolith Alloy out of the lunar crust. Tap the bubble to collect.' },
  refinery:  { dept: 'industry', name: 'Helium-3 Refinery', icon: '⚗️', size: 2, hp: 290, costReg: 100, costHel: 0, time: 5, pwrUse: 2, pwrGen: 0, prodHel: 9, cap: 260, max: 5, reqHq: 1, desc: 'Refines glowing Helium-3 Plasma for troops, domes and research.' },
  vault:     { dept: 'industry', name: 'Resource Vault', icon: '🏦', size: 2, hp: 520, costReg: 165, costHel: 55, time: 8, pwrUse: 1, pwrGen: 0, storeReg: 1600, storeHel: 1300, storeXeno: 120, max: 4, reqHq: 1, desc: 'Armored bunker raising max Regolith, Helium-3 and Xeno-Core storage.' },
  solar:     { dept: 'industry', name: 'Solar Array', icon: '☀️', size: 2, hp: 230, costReg: 80, costHel: 15, time: 5, pwrUse: 0, pwrGen: 15, max: 8, reqHq: 1, desc: 'Photovoltaic panels supplying Power to every department.' },

  barracks:  { dept: 'military', name: 'Space Barracks', icon: '🪖', size: 2, hp: 380, costReg: 160, costHel: 50, time: 8, pwrUse: 3, pwrGen: 0, max: 2, reqHq: 1, desc: 'Trains expedition troops for planetary raids.' },
  camp:      { dept: 'military', name: 'Army Camp', icon: '🚩', size: 2, hp: 320, costReg: 145, costHel: 45, time: 7, pwrUse: 2, pwrGen: 0, armyCap: 15, max: 4, reqHq: 1, desc: 'Expands army capacity (+15/lv) and stations your troops.' },
  heropad:   {
    dept: 'military', name: 'Hero Pad', icon: '🦾', size: 2, hp: 500, costReg: 300, costHel: 150, time: 18, pwrUse: 3, pwrGen: 0, max: 1, reqHq: 2,
    lvNames: ['Vance Hero Pad', 'Exo-Suit Launch Bay', 'Tactical Hero Pad', 'Xeno-Forge Hero Pad', 'Apex Overdrive Pad'],
    desc: 'Equips Commander Vance with an upgradeable Exo-Suit and deploys him into raids with Orbital Overdrive.'
  },
  laser:     { dept: 'military', name: 'Laser Cannon', icon: '🔫', size: 2, hp: 360, costReg: 140, costHel: 45, time: 7, pwrUse: 3, pwrGen: 0, range: 5.6, dmg: 20, rate: 0.65, max: 6, reqHq: 1, desc: 'Rapid-fire single-target laser turret.' },
  mortar:    { dept: 'military', name: 'Plasma Mortar', icon: '💥', size: 2, hp: 410, costReg: 260, costHel: 115, time: 14, pwrUse: 4, pwrGen: 0, range: 7.5, dmg: 48, splash: 1.85, rate: 2.3, max: 4, reqHq: 2, desc: 'Long-range splash-damage plasma artillery.' },
  railgun:   { dept: 'military', name: 'Railgun Tower', icon: '⚡', size: 2, hp: 450, costReg: 380, costHel: 190, time: 22, pwrUse: 5, pwrGen: 0, range: 8.6, dmg: 88, rate: 2.0, max: 3, reqHq: 3, desc: 'High-velocity sniper tower with massive single-target damage.' },
  wall:      { dept: 'military', name: 'Titanium Wall', icon: '🧱', size: 1, hp: 680, costReg: 35, costHel: 0, time: 0, pwrUse: 0, pwrGen: 0, max: 60, reqHq: 1, desc: 'Reinforced 1x1 barrier that auto-connects and buys crucial time for turrets.' },

  lab:       { dept: 'science', name: 'Research Lab', icon: '🔬', size: 2, hp: 380, costReg: 220, costHel: 120, time: 10, pwrUse: 3, pwrGen: 0, max: 1, reqHq: 1, desc: 'Spend Helium-3 & Xeno-Cores to research Human and reverse-engineered Alien Tech.' },
  starport:  { dept: 'science', name: 'Starport Launchpad', icon: '🚀', size: 3, hp: 560, costReg: 320, costHel: 180, time: 45, pwrUse: 4, pwrGen: 0, max: 1, reqHq: 1, desc: 'Unlocks Solar System raids (Act 2 at HQ Lv.3) and collects passive Galactic Tribute.' },
  jumpgate:  {
    dept: 'science', name: 'Quantum Jumpgate', icon: '🌀', size: 3, hp: 900, costReg: 880, costHel: 680, costXeno: 18, time: 65, pwrUse: 6, pwrGen: 0, max: 1, reqHq: 4,
    lvNames: ['Quantum Jumpgate', 'Phase-Linked Jumpgate', 'Hyper-Conduit Jumpgate', 'Interstellar Warp Ring', 'Omega Singularity Gate'],
    desc: 'Stabilizes deep-space wormholes to unlock Act 3 interstellar sectors & endless Uncharted Sector Warp Raids.'
  }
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
    hp: 660, dmg: 52, range: 3.2, speed: 2.40, rate: 0.70, color: '#38bdf8', aura: 'rgba(56,189,248,0.45)',
    overdrive: { duration: 7.5, radius: 5.2, shield: 210, fireMult: 1.60, speedMult: 1.30, cooldown: 22 }
  },
  {
    lvl: 2, name: 'Mk.II Pressurized Vanguard', costXeno: 10,
    hp: 910, dmg: 72, range: 3.4, speed: 2.55, rate: 0.64, color: '#60a5fa', aura: 'rgba(96,165,250,0.55)',
    overdrive: { duration: 8.5, radius: 5.6, shield: 300, fireMult: 1.70, speedMult: 1.34, cooldown: 20 }
  },
  {
    lvl: 3, name: 'Mk.III Titanium Aegis Rig', costXeno: 22,
    hp: 1240, dmg: 98, range: 3.6, speed: 2.70, rate: 0.58, color: '#facc15', aura: 'rgba(250,204,21,0.55)',
    overdrive: { duration: 9.5, radius: 6.2, shield: 410, fireMult: 1.80, speedMult: 1.38, cooldown: 19 }
  },
  {
    lvl: 4, name: 'Mk.IV Xeno-Core Hybrid Suit', costXeno: 38,
    hp: 1650, dmg: 134, range: 3.8, speed: 2.85, rate: 0.52, color: '#2dd4bf', aura: 'rgba(45,212,191,0.7)',
    overdrive: { duration: 10.5, radius: 6.8, shield: 550, fireMult: 1.90, speedMult: 1.44, cooldown: 17 }
  },
  {
    lvl: 5, name: 'Mk.V Apex Sovereign Exo-Suit', costXeno: 60,
    hp: 2200, dmg: 185, range: 4.1, speed: 3.05, rate: 0.46, color: '#c084fc', aura: 'rgba(192,132,252,0.85)',
    overdrive: { duration: 12.0, radius: 7.4, shield: 740, fireMult: 2.05, speedMult: 1.50, cooldown: 15 }
  }
];

// ---------- Clearable obstacles (crash debris & alien relics) ----------
// cost: what the engineer needs, time: clear seconds, reward: [min,max] ranges.
export const OBSTACLES = {
  wreck:   { name: 'Crash Wreckage',    icon: '🔩', cost: { reg: 25 }, time: 4, reward: { reg: [55, 95], hel: [20, 45] }, xp: 12,
             desc: 'Twisted hull plating from the Aegis-9. Salvage it for alloy and plasma cells.' },
  boulder: { name: 'Lunar Boulder',     icon: '🪨', cost: { reg: 35 }, time: 5, reward: { reg: [65, 110] }, xp: 12,
             desc: 'A boulder thrown up by the impact. Break it down for raw regolith.' },
  crater:  { name: 'Impact Crater',     icon: '🕳️', cost: { reg: 25 }, time: 5, reward: { reg: [45, 80], hel: [10, 30] }, xp: 12,
             desc: 'Fill and level this crater to reclaim the buildable ground.' },
  relic:   { name: 'Buried Alien Relic', icon: '🔮', cost: { hel: 45 }, time: 8, reward: { xeno: [8, 14], reg: [55, 95] }, xp: 35, lore: true,
             desc: 'Glowing Xylar technology buried in the regolith. Excavate it for Xeno-Cores and a data log.' }
};

// ---------- Offensive troops (human + reverse-engineered hybrid) ----------
export const TROOPS = {
  marine: { name: 'Astro-Marine',  icon: '👨‍🚀', space: 1, costHel: 22,  hp: 125, dmg: 19, range: 2.5, speed: 2.35, rate: 0.72, prefDef: false, flying: false, reqHq: 1, color: '#38bdf8', desc: 'Agile pulse-rifle infantry.' },
  drone:  { name: 'Recon Drone',   icon: '🛸', space: 2, costHel: 50,  hp: 155, dmg: 27, range: 2.9, speed: 3.15, rate: 0.64, prefDef: false, flying: true,  reqHq: 1, color: '#34d399', desc: 'Fast hover-drone that flies over walls.' },
  mech:   { name: 'Exo-Mech',      icon: '🤖', space: 4, costHel: 105, hp: 520, dmg: 40, range: 2.6, speed: 1.55, rate: 1.12, prefDef: true,  flying: false, reqHq: 1, color: '#fbbf24', desc: 'Armored walker that prioritizes enemy defenses.' },
  titan:  { name: 'Plasma Titan',  icon: '🦾', space: 6, costHel: 195, hp: 920, dmg: 82, range: 3.3, speed: 1.25, rate: 1.38, splash: 1.35, prefDef: false, flying: false, reqHq: 2, color: '#c084fc', desc: 'Colossal siege mech with splash plasma cannons.' },
  phase:  { name: 'Phase Trooper', icon: '👻', space: 3, costHel: 90,  hp: 290, dmg: 48, range: 3.0, speed: 2.90, rate: 0.56, critChance: 0.18, prefDef: false, flying: false, phaseWalk: true, reqHq: 2, reqTech: 'phaseTroopers', color: '#2dd4bf', desc: 'Reverse-engineered Xylar-hybrid elite that phases straight through enemy walls.' }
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

// ---------- Three-Act Galactic Atlas Metadata ----------
export const GALAXY_ACTS = [
  { id: 1, key: 'act1', name: '🌙 Act 1: The Moon',       badge: 'HQ Lv.1–2',             desc: 'Clear the 3 Xylar Dark Side Lunar Outposts to liberate Earth\'s Moon.' },
  { id: 2, key: 'act2', name: '🪐 Act 2: Solar System',   badge: 'HQ Lv.3 + Starport',    desc: 'Conquer Mars, Europa, Titan & Ceres to establish permanent tribute colonies.' },
  { id: 3, key: 'act3', name: '🌀 Act 3: Deep Space',     badge: 'HQ Lv.4–5 + Jumpgate',  desc: 'Warp across interstellar sectors, defeat the Xylar Citadel, and master endless Warp Raids.' }
];

// ---------- Randomized Biome Palettes for Endless "Uncharted Sector" Warp Raids ----------
export const WARP_BIOMES = [
  { id: 'warp_crimson',  label: 'Crimson Caldera',     biome: 'mars',     orb: 'radial-gradient(circle at 30% 30%, #fb7185, #881337)', ground1: '#5c1d24', ground2: '#421218', rim: '#9f2b38', haze: 'rgba(244,63,94,0.11)',   dustCol: 'rgba(253,164,175,0.42)' },
  { id: 'warp_cryo',     label: 'Cryo-Shard Expanse',  biome: 'europa',   orb: 'radial-gradient(circle at 30% 30%, #67e8f9, #155e75)', ground1: '#123d54', ground2: '#0c293a', rim: '#38bdf8', haze: 'rgba(56,189,248,0.10)',  dustCol: 'rgba(186,230,253,0.46)' },
  { id: 'warp_emerald',  label: 'Bio-Spore Frontier',  biome: 'kepler',   orb: 'radial-gradient(circle at 30% 30%, #34d399, #064e3b)', ground1: '#124635', ground2: '#0b2f23', rim: '#2dd4bf', haze: 'rgba(16,185,129,0.10)',  dustCol: 'rgba(110,231,183,0.44)' },
  { id: 'warp_amethyst', label: 'Amethyst Rift',       biome: 'obsidian', orb: 'radial-gradient(circle at 30% 30%, #d8b4fe, #4c1d95)', ground1: '#2e164a', ground2: '#1e0e33', rim: '#a855f7', haze: 'rgba(168,85,247,0.12)',  dustCol: 'rgba(216,180,254,0.44)' },
  { id: 'warp_amber',    label: 'Sulfur Dread-Basin',  biome: 'titan',    orb: 'radial-gradient(circle at 30% 30%, #fde047, #92400e)', ground1: '#523b14', ground2: '#3b290d', rim: '#eab308', haze: 'rgba(245,158,11,0.12)',  dustCol: 'rgba(253,224,71,0.42)' },
  { id: 'warp_ring',     label: 'Derelict Megastruct', biome: 'valkyrie', orb: 'radial-gradient(circle at 30% 30%, #93c5fd, #1e293b)', ground1: '#1e2c40', ground2: '#131d2b', rim: '#60a5fa', haze: 'rgba(96,165,250,0.09)',  dustCol: 'rgba(191,219,254,0.42)' }
];

// ---------- Three-Act Galactic Atlas Targets ----------
export const PLANETS = [
  // ===================== ACT 1 — THE MOON (HQ Lv 1–2) =====================
  {
    id: 'lunar_relay', act: 1, name: 'Dark Side Relay Alpha', tier: 'Act 1 • Lunar Outpost 1', biome: 'lunar',
    reqHq: 1, reqStarport: 0, reqJumpgate: false, lunar: true,
    orb: 'radial-gradient(circle at 30% 30%, #94a3b8, #1e293b)',
    ground1: '#232838', ground2: '#1a1f2d', rim: '#3f4966',
    hazard: 'Cratered Far-Side Regolith',
    lootReg: 420, lootHel: 320, xeno: 6, tribReg: 110, tribHel: 90, tribXeno: 0,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 1 }, { t: 'extractor', gx: 7, gy: 10, l: 1 }, { t: 'solar', gx: 14, gy: 10, l: 1 },
      { t: 'laser', gx: 10, gy: 7, l: 1 },
      { t: 'wall', gx: 9, gy: 9, l: 1 }, { t: 'wall', gx: 10, gy: 9, l: 1 }, { t: 'wall', gx: 11, gy: 9, l: 1 }, { t: 'wall', gx: 12, gy: 9, l: 1 }
    ]
  },
  {
    id: 'lunar_pit', act: 1, name: 'Tycho Xylar Foundry', tier: 'Act 1 • Lunar Outpost 2', biome: 'lunar',
    reqHq: 2, reqStarport: 0, reqJumpgate: false, lunar: true,
    orb: 'radial-gradient(circle at 30% 30%, #64748b, #0f172a)',
    ground1: '#202236', ground2: '#161828', rim: '#4c3f6b',
    hazard: 'Deep Shadow Crater Rim',
    lootReg: 680, lootHel: 520, xeno: 9, tribReg: 180, tribHel: 150, tribXeno: 1,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 2 }, { t: 'extractor', gx: 7, gy: 9, l: 2 }, { t: 'refinery', gx: 14, gy: 9, l: 2 },
      { t: 'laser', gx: 9, gy: 7, l: 2 }, { t: 'laser', gx: 12, gy: 14, l: 2 },
      { t: 'wall', gx: 9, gy: 9, l: 2 }, { t: 'wall', gx: 10, gy: 9, l: 2 }, { t: 'wall', gx: 11, gy: 9, l: 2 }, { t: 'wall', gx: 12, gy: 9, l: 2 },
      { t: 'wall', gx: 9, gy: 13, l: 2 }, { t: 'wall', gx: 10, gy: 13, l: 2 }, { t: 'wall', gx: 11, gy: 13, l: 2 }, { t: 'wall', gx: 12, gy: 13, l: 2 }
    ]
  },
  {
    id: 'lunar_spire', act: 1, name: "Krall's Listening Spire", tier: 'Act 1 • Lunar Outpost 3', biome: 'lunar',
    reqHq: 2, reqStarport: 0, reqJumpgate: false, lunar: true,
    orb: 'radial-gradient(circle at 30% 30%, #c084fc, #1e1b4b)',
    ground1: '#231b38', ground2: '#181129', rim: '#5b3c8a',
    hazard: 'EMP Comms Array Field',
    lootReg: 960, lootHel: 760, xeno: 14, tribReg: 260, tribHel: 220, tribXeno: 2,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 3 }, { t: 'vault', gx: 7, gy: 10, l: 2 }, { t: 'refinery', gx: 14, gy: 10, l: 2 },
      { t: 'laser', gx: 8, gy: 7, l: 2 }, { t: 'laser', gx: 13, gy: 7, l: 2 }, { t: 'mortar', gx: 10, gy: 14, l: 1 },
      { t: 'wall', gx: 9, gy: 9, l: 2 }, { t: 'wall', gx: 10, gy: 9, l: 2 }, { t: 'wall', gx: 11, gy: 9, l: 2 }, { t: 'wall', gx: 12, gy: 9, l: 2 }, { t: 'wall', gx: 13, gy: 9, l: 2 },
      { t: 'wall', gx: 9, gy: 13, l: 2 }, { t: 'wall', gx: 10, gy: 13, l: 2 }, { t: 'wall', gx: 11, gy: 13, l: 2 }, { t: 'wall', gx: 12, gy: 13, l: 2 }, { t: 'wall', gx: 13, gy: 13, l: 2 }
    ]
  },

  // ===================== ACT 2 — SOLAR SYSTEM (HQ Lv 3, Starport Lv 1+) =====================
  {
    id: 'mars', act: 2, name: 'Mars: Red Dust Foundry', tier: 'Act 2 • Solar System 1', biome: 'mars',
    reqHq: 3, reqStarport: 1, reqJumpgate: false,
    orb: 'radial-gradient(circle at 30% 30%, #fb923c, #9a3412)',
    ground1: '#632b18', ground2: '#4a1e10', rim: '#9a4326',
    haze: 'rgba(234,88,12,0.13)', dustCol: 'rgba(251,146,60,0.45)',
    hazard: 'Rust-Red Dust Storm Tint',
    lootReg: 1150, lootHel: 880, xeno: 14, tribReg: 320, tribHel: 240, tribXeno: 2,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 3 }, { t: 'extractor', gx: 7, gy: 10, l: 3 }, { t: 'refinery', gx: 14, gy: 10, l: 3 },
      { t: 'solar', gx: 10, gy: 6, l: 2 },
      { t: 'laser', gx: 8, gy: 7, l: 3 }, { t: 'laser', gx: 13, gy: 14, l: 3 }, { t: 'mortar', gx: 13, gy: 7, l: 2 },
      { t: 'wall', gx: 9, gy: 9, l: 2 }, { t: 'wall', gx: 10, gy: 9, l: 2 }, { t: 'wall', gx: 11, gy: 9, l: 2 }, { t: 'wall', gx: 12, gy: 9, l: 2 }, { t: 'wall', gx: 13, gy: 9, l: 2 },
      { t: 'wall', gx: 9, gy: 13, l: 2 }, { t: 'wall', gx: 10, gy: 13, l: 2 }, { t: 'wall', gx: 11, gy: 13, l: 2 }, { t: 'wall', gx: 12, gy: 13, l: 2 }, { t: 'wall', gx: 13, gy: 13, l: 2 }
    ]
  },
  {
    id: 'europa', act: 2, name: 'Europa: Cryo-Sentinel Bastion', tier: 'Act 2 • Solar System 2', biome: 'europa',
    reqHq: 3, reqStarport: 1, reqJumpgate: false,
    orb: 'radial-gradient(circle at 30% 30%, #7dd3fc, #0369a1)',
    ground1: '#153d59', ground2: '#0e2b40', rim: '#38bdf8',
    haze: 'rgba(56,189,248,0.09)', dustCol: 'rgba(186,230,253,0.48)',
    hazard: 'Cracked Glacial Blue Ice',
    lootReg: 1450, lootHel: 1150, xeno: 18, tribReg: 440, tribHel: 360, tribXeno: 3,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 3 }, { t: 'extractor', gx: 7, gy: 8, l: 3 }, { t: 'refinery', gx: 14, gy: 8, l: 3 },
      { t: 'vault', gx: 7, gy: 13, l: 3 }, { t: 'solar', gx: 14, gy: 13, l: 3 },
      { t: 'laser', gx: 9, gy: 7, l: 3 }, { t: 'laser', gx: 12, gy: 14, l: 3 }, { t: 'mortar', gx: 13, gy: 10, l: 2 },
      { t: 'wall', gx: 9, gy: 9, l: 3 }, { t: 'wall', gx: 10, gy: 9, l: 3 }, { t: 'wall', gx: 11, gy: 9, l: 3 }, { t: 'wall', gx: 12, gy: 9, l: 3 },
      { t: 'wall', gx: 9, gy: 10, l: 3 }, { t: 'wall', gx: 9, gy: 11, l: 3 }, { t: 'wall', gx: 9, gy: 12, l: 3 },
      { t: 'wall', gx: 9, gy: 13, l: 3 }, { t: 'wall', gx: 10, gy: 13, l: 3 }, { t: 'wall', gx: 11, gy: 13, l: 3 }, { t: 'wall', gx: 12, gy: 13, l: 3 }
    ]
  },
  {
    id: 'titan', act: 2, name: 'Titan: Methane Dread-Docks', tier: 'Act 2 • Solar System 3', biome: 'titan',
    reqHq: 3, reqStarport: 1, reqJumpgate: false,
    orb: 'radial-gradient(circle at 30% 30%, #fcd34d, #b45309)',
    ground1: '#523c16', ground2: '#3d2c0f', rim: '#ca8a04',
    haze: 'rgba(245,158,11,0.13)', dustCol: 'rgba(252,211,77,0.42)',
    hazard: 'Amber Methane Haze & Lakes',
    lootReg: 1850, lootHel: 1480, xeno: 22, tribReg: 580, tribHel: 480, tribXeno: 4,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 3 }, { t: 'extractor', gx: 6, gy: 10, l: 3 }, { t: 'refinery', gx: 15, gy: 10, l: 3 },
      { t: 'vault', gx: 10, gy: 6, l: 3 }, { t: 'vault', gx: 10, gy: 15, l: 3 },
      { t: 'laser', gx: 8, gy: 8, l: 3 }, { t: 'laser', gx: 13, gy: 8, l: 3 }, { t: 'laser', gx: 8, gy: 13, l: 3 },
      { t: 'mortar', gx: 13, gy: 13, l: 2 }, { t: 'railgun', gx: 10, gy: 8, l: 2 },
      { t: 'wall', gx: 9, gy: 9, l: 3 }, { t: 'wall', gx: 10, gy: 9, l: 3 }, { t: 'wall', gx: 11, gy: 9, l: 3 }, { t: 'wall', gx: 12, gy: 9, l: 3 }, { t: 'wall', gx: 13, gy: 9, l: 3 },
      { t: 'wall', gx: 9, gy: 13, l: 3 }, { t: 'wall', gx: 10, gy: 13, l: 3 }, { t: 'wall', gx: 11, gy: 13, l: 3 }, { t: 'wall', gx: 12, gy: 13, l: 3 }, { t: 'wall', gx: 13, gy: 13, l: 3 }
    ]
  },
  {
    id: 'ceres', act: 2, name: 'Ceres: Asteroid Pirate Belt', tier: 'Act 2 • Solar System 4', biome: 'ceres',
    reqHq: 3, reqStarport: 1, reqJumpgate: false,
    orb: 'radial-gradient(circle at 30% 30%, #9ca3af, #1f2937)',
    ground1: '#262933', ground2: '#1a1c24', rim: '#6b7280',
    haze: 'rgba(148,163,184,0.06)', dustCol: 'rgba(209,213,219,0.40)',
    hazard: 'Dark Basalt Asteroid Crust',
    lootReg: 2250, lootHel: 1750, xeno: 26, tribReg: 720, tribHel: 560, tribXeno: 5,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 4 }, { t: 'vault', gx: 6, gy: 8, l: 3 }, { t: 'vault', gx: 15, gy: 8, l: 3 },
      { t: 'extractor', gx: 6, gy: 14, l: 4 }, { t: 'refinery', gx: 15, gy: 14, l: 4 },
      { t: 'laser', gx: 8, gy: 10, l: 4 }, { t: 'laser', gx: 13, gy: 10, l: 4 },
      { t: 'mortar', gx: 10, gy: 7, l: 3 }, { t: 'railgun', gx: 10, gy: 14, l: 2 },
      { t: 'wall', gx: 8, gy: 8, l: 3 }, { t: 'wall', gx: 9, gy: 8, l: 3 }, { t: 'wall', gx: 12, gy: 8, l: 3 }, { t: 'wall', gx: 13, gy: 8, l: 3 },
      { t: 'wall', gx: 8, gy: 13, l: 3 }, { t: 'wall', gx: 9, gy: 13, l: 3 }, { t: 'wall', gx: 12, gy: 13, l: 3 }, { t: 'wall', gx: 13, gy: 13, l: 3 }
    ]
  },

  // ===================== ACT 3 — DEEP SPACE & UNIVERSE (HQ Lv 4–5 + Quantum Jumpgate) =====================
  {
    id: 'kepler', act: 3, name: 'Kepler-186f', tier: 'Act 3 • Deep Space 1', biome: 'kepler',
    reqHq: 4, reqStarport: 1, reqJumpgate: true,
    orb: 'radial-gradient(circle at 30% 30%, #34d399, #065f46)',
    ground1: '#144535', ground2: '#0d2e23', rim: '#10b981',
    haze: 'rgba(16,185,129,0.10)', dustCol: 'rgba(110,231,183,0.46)',
    hazard: 'Emerald Bio-Alien Spore World',
    lootReg: 2800, lootHel: 2250, xeno: 32, tribReg: 960, tribHel: 820, tribXeno: 7,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 4 }, { t: 'biodome', gx: 6, gy: 7, l: 4 }, { t: 'biodome', gx: 15, gy: 7, l: 4 },
      { t: 'extractor', gx: 6, gy: 14, l: 4 }, { t: 'refinery', gx: 15, gy: 14, l: 4 },
      { t: 'laser', gx: 8, gy: 10, l: 4 }, { t: 'laser', gx: 13, gy: 10, l: 4 },
      { t: 'mortar', gx: 10, gy: 7, l: 3 }, { t: 'mortar', gx: 10, gy: 14, l: 3 },
      { t: 'railgun', gx: 8, gy: 8, l: 3 }, { t: 'railgun', gx: 13, gy: 13, l: 3 },
      { t: 'wall', gx: 7, gy: 9, l: 4 }, { t: 'wall', gx: 7, gy: 10, l: 4 }, { t: 'wall', gx: 7, gy: 11, l: 4 }, { t: 'wall', gx: 7, gy: 12, l: 4 },
      { t: 'wall', gx: 15, gy: 9, l: 4 }, { t: 'wall', gx: 15, gy: 10, l: 4 }, { t: 'wall', gx: 15, gy: 11, l: 4 }, { t: 'wall', gx: 15, gy: 12, l: 4 }
    ]
  },
  {
    id: 'obsidian', act: 3, name: 'Obsidian Nebula', tier: 'Act 3 • Deep Space 2', biome: 'obsidian',
    reqHq: 4, reqStarport: 1, reqJumpgate: true,
    orb: 'radial-gradient(circle at 30% 30%, #c084fc, #3b0764)',
    ground1: '#2a1545', ground2: '#1a0c2e', rim: '#9333ea',
    haze: 'rgba(147,51,234,0.12)', dustCol: 'rgba(216,180,254,0.46)',
    hazard: 'Violet Crystal Lattice World',
    lootReg: 3500, lootHel: 2850, xeno: 40, tribReg: 1250, tribHel: 1050, tribXeno: 9,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 4 }, { t: 'vault', gx: 6, gy: 10, l: 4 }, { t: 'vault', gx: 15, gy: 10, l: 4 },
      { t: 'extractor', gx: 10, gy: 5, l: 4 }, { t: 'refinery', gx: 10, gy: 16, l: 4 },
      { t: 'laser', gx: 8, gy: 8, l: 4 }, { t: 'laser', gx: 13, gy: 8, l: 4 }, { t: 'laser', gx: 8, gy: 13, l: 4 }, { t: 'laser', gx: 13, gy: 13, l: 4 },
      { t: 'mortar', gx: 10, gy: 7, l: 4 }, { t: 'railgun', gx: 10, gy: 14, l: 3 },
      { t: 'wall', gx: 7, gy: 7, l: 4 }, { t: 'wall', gx: 8, gy: 7, l: 4 }, { t: 'wall', gx: 9, gy: 7, l: 4 }, { t: 'wall', gx: 12, gy: 7, l: 4 }, { t: 'wall', gx: 13, gy: 7, l: 4 }, { t: 'wall', gx: 14, gy: 7, l: 4 },
      { t: 'wall', gx: 7, gy: 15, l: 4 }, { t: 'wall', gx: 8, gy: 15, l: 4 }, { t: 'wall', gx: 9, gy: 15, l: 4 }, { t: 'wall', gx: 12, gy: 15, l: 4 }, { t: 'wall', gx: 13, gy: 15, l: 4 }, { t: 'wall', gx: 14, gy: 15, l: 4 }
    ]
  },
  {
    id: 'valkyrie', act: 3, name: 'Valkyrie Ringworld', tier: 'Act 3 • Deep Space 3', biome: 'valkyrie',
    reqHq: 4, reqStarport: 1, reqJumpgate: true,
    orb: 'radial-gradient(circle at 30% 30%, #93c5fd, #1e293b)',
    ground1: '#1f2d42', ground2: '#141e2e', rim: '#60a5fa',
    haze: 'rgba(56,189,248,0.08)', dustCol: 'rgba(147,197,253,0.44)',
    hazard: 'Metallic Megastructure Deck',
    lootReg: 4300, lootHel: 3500, xeno: 50, tribReg: 1550, tribHel: 1300, tribXeno: 12,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 5 }, { t: 'lab', gx: 6, gy: 6, l: 5 }, { t: 'vault', gx: 15, gy: 6, l: 5 },
      { t: 'extractor', gx: 6, gy: 15, l: 5 }, { t: 'refinery', gx: 15, gy: 15, l: 5 },
      { t: 'laser', gx: 8, gy: 8, l: 5 }, { t: 'laser', gx: 13, gy: 8, l: 5 }, { t: 'laser', gx: 8, gy: 13, l: 5 }, { t: 'laser', gx: 13, gy: 13, l: 5 },
      { t: 'mortar', gx: 10, gy: 7, l: 4 }, { t: 'mortar', gx: 10, gy: 14, l: 4 },
      { t: 'railgun', gx: 7, gy: 10, l: 4 }, { t: 'railgun', gx: 14, gy: 10, l: 4 },
      { t: 'wall', gx: 7, gy: 8, l: 5 }, { t: 'wall', gx: 7, gy: 9, l: 5 }, { t: 'wall', gx: 7, gy: 12, l: 5 }, { t: 'wall', gx: 7, gy: 13, l: 5 },
      { t: 'wall', gx: 15, gy: 8, l: 5 }, { t: 'wall', gx: 15, gy: 9, l: 5 }, { t: 'wall', gx: 15, gy: 12, l: 5 }, { t: 'wall', gx: 15, gy: 13, l: 5 }
    ]
  },
  {
    id: 'xylar_citadel', act: 3, name: 'Xylar Homeworld Citadel', tier: 'Act 3 • Final Boss Citadel', biome: 'citadel', boss: true,
    reqHq: 5, reqStarport: 1, reqJumpgate: true,
    orb: 'radial-gradient(circle at 30% 30%, #f43f5e, #3b0764)',
    ground1: '#330e24', ground2: '#210717', rim: '#f43f5e',
    haze: 'rgba(244,63,94,0.13)', dustCol: 'rgba(240,171,252,0.48)',
    hazard: "Archon Krall's Flagship Citadel",
    lootReg: 6200, lootHel: 5200, xeno: 80, tribReg: 2100, tribHel: 1800, tribXeno: 18,
    layout: [
      { t: 'hq', gx: 10, gy: 10, l: 5, flagship: true },
      { t: 'vault', gx: 5, gy: 10, l: 5 }, { t: 'vault', gx: 16, gy: 10, l: 5 },
      { t: 'extractor', gx: 10, gy: 5, l: 5 }, { t: 'refinery', gx: 10, gy: 16, l: 5 },
      { t: 'laser', gx: 8, gy: 8, l: 5, flagship: true }, { t: 'laser', gx: 13, gy: 8, l: 5, flagship: true },
      { t: 'laser', gx: 8, gy: 13, l: 5 }, { t: 'laser', gx: 13, gy: 13, l: 5 },
      { t: 'mortar', gx: 10, gy: 7, l: 5, flagship: true }, { t: 'mortar', gx: 10, gy: 14, l: 5 },
      { t: 'railgun', gx: 7, gy: 10, l: 5, flagship: true }, { t: 'railgun', gx: 14, gy: 10, l: 5, flagship: true },
      { t: 'wall', gx: 7, gy: 7, l: 5 }, { t: 'wall', gx: 8, gy: 7, l: 5 }, { t: 'wall', gx: 9, gy: 7, l: 5 }, { t: 'wall', gx: 12, gy: 7, l: 5 }, { t: 'wall', gx: 13, gy: 7, l: 5 }, { t: 'wall', gx: 14, gy: 7, l: 5 },
      { t: 'wall', gx: 7, gy: 15, l: 5 }, { t: 'wall', gx: 8, gy: 15, l: 5 }, { t: 'wall', gx: 9, gy: 15, l: 5 }, { t: 'wall', gx: 12, gy: 15, l: 5 }, { t: 'wall', gx: 13, gy: 15, l: 5 }, { t: 'wall', gx: 14, gy: 15, l: 5 },
      { t: 'wall', gx: 6, gy: 9, l: 5 }, { t: 'wall', gx: 6, gy: 12, l: 5 }, { t: 'wall', gx: 16, gy: 9, l: 5 }, { t: 'wall', gx: 16, gy: 12, l: 5 }
    ]
  }
];

// ---------- Async PvP Public Base Snapshot Filter & Built-In NPC Rival Commanders ----------
export const PVP_ALLOWED_TYPES = ['hq', 'laser', 'mortar', 'railgun', 'wall', 'extractor', 'refinery', 'vault', 'solar'];

export const NPC_RIVALS = [
  {
    uid: 'npc_kaelen',
    isNpc: true,
    commanderName: 'Cmdr. Kaelen',
    callsignTag: 'NPC Rival • Iron Crater',
    hqLevel: 2,
    warpHighest: 0,
    totalStars: 9,
    pvpWins: 2,
    powerScore: 2 * 1000 + 0 * 500 + 9 * 100 + 2 * 150,
    buildings: [
      { type: 'hq', lvl: 2, gx: 10, gy: 10 },
      { type: 'extractor', lvl: 2, gx: 7, gy: 10 },
      { type: 'refinery', lvl: 2, gx: 14, gy: 10 },
      { type: 'solar', lvl: 2, gx: 10, gy: 6 },
      { type: 'vault', lvl: 2, gx: 10, gy: 14 },
      { type: 'laser', lvl: 2, gx: 8, gy: 8 },
      { type: 'laser', lvl: 2, gx: 13, gy: 13 },
      { type: 'wall', lvl: 2, gx: 9, gy: 9 }, { type: 'wall', lvl: 2, gx: 10, gy: 9 }, { type: 'wall', lvl: 2, gx: 11, gy: 9 }, { type: 'wall', lvl: 2, gx: 12, gy: 9 },
      { type: 'wall', lvl: 2, gx: 9, gy: 13 }, { type: 'wall', lvl: 2, gx: 10, gy: 13 }, { type: 'wall', lvl: 2, gx: 11, gy: 13 }, { type: 'wall', lvl: 2, gx: 12, gy: 13 }
    ]
  },
  {
    uid: 'npc_lyra',
    isNpc: true,
    commanderName: 'Cmdr. Lyra',
    callsignTag: 'NPC Rival • Valkyrie Bastion',
    hqLevel: 3,
    warpHighest: 1,
    totalStars: 18,
    pvpWins: 5,
    powerScore: 3 * 1000 + 1 * 500 + 18 * 100 + 5 * 150,
    buildings: [
      { type: 'hq', lvl: 3, gx: 10, gy: 10 },
      { type: 'extractor', lvl: 3, gx: 6, gy: 10 },
      { type: 'refinery', lvl: 3, gx: 15, gy: 10 },
      { type: 'vault', lvl: 3, gx: 10, gy: 5 },
      { type: 'solar', lvl: 3, gx: 10, gy: 16 },
      { type: 'laser', lvl: 3, gx: 8, gy: 8 },
      { type: 'laser', lvl: 3, gx: 13, gy: 8 },
      { type: 'mortar', lvl: 2, gx: 8, gy: 13 },
      { type: 'railgun', lvl: 2, gx: 13, gy: 13 },
      { type: 'wall', lvl: 3, gx: 8, gy: 7 }, { type: 'wall', lvl: 3, gx: 9, gy: 7 }, { type: 'wall', lvl: 3, gx: 10, gy: 7 }, { type: 'wall', lvl: 3, gx: 11, gy: 7 }, { type: 'wall', lvl: 3, gx: 12, gy: 7 }, { type: 'wall', lvl: 3, gx: 13, gy: 7 },
      { type: 'wall', lvl: 3, gx: 8, gy: 15 }, { type: 'wall', lvl: 3, gx: 9, gy: 15 }, { type: 'wall', lvl: 3, gx: 10, gy: 15 }, { type: 'wall', lvl: 3, gx: 11, gy: 15 }, { type: 'wall', lvl: 3, gx: 12, gy: 15 }, { type: 'wall', lvl: 3, gx: 13, gy: 15 }
    ]
  },
  {
    uid: 'npc_vex',
    isNpc: true,
    commanderName: 'Cmdr. Vex',
    callsignTag: 'NPC Rival • Obsidian Vanguard',
    hqLevel: 4,
    warpHighest: 3,
    totalStars: 28,
    pvpWins: 9,
    powerScore: 4 * 1000 + 3 * 500 + 28 * 100 + 9 * 150,
    buildings: [
      { type: 'hq', lvl: 4, gx: 10, gy: 10 },
      { type: 'vault', lvl: 4, gx: 6, gy: 10 },
      { type: 'vault', lvl: 4, gx: 15, gy: 10 },
      { type: 'extractor', lvl: 4, gx: 10, gy: 5 },
      { type: 'refinery', lvl: 4, gx: 10, gy: 16 },
      { type: 'laser', lvl: 4, gx: 8, gy: 8 },
      { type: 'laser', lvl: 4, gx: 13, gy: 8 },
      { type: 'laser', lvl: 4, gx: 8, gy: 13 },
      { type: 'mortar', lvl: 3, gx: 13, gy: 13 },
      { type: 'railgun', lvl: 3, gx: 10, gy: 7 },
      { type: 'railgun', lvl: 3, gx: 10, gy: 14 },
      { type: 'wall', lvl: 4, gx: 7, gy: 7 }, { type: 'wall', lvl: 4, gx: 8, gy: 7 }, { type: 'wall', lvl: 4, gx: 9, gy: 7 }, { type: 'wall', lvl: 4, gx: 12, gy: 7 }, { type: 'wall', lvl: 4, gx: 13, gy: 7 }, { type: 'wall', lvl: 4, gx: 14, gy: 7 },
      { type: 'wall', lvl: 4, gx: 7, gy: 15 }, { type: 'wall', lvl: 4, gx: 8, gy: 15 }, { type: 'wall', lvl: 4, gx: 9, gy: 15 }, { type: 'wall', lvl: 4, gx: 12, gy: 15 }, { type: 'wall', lvl: 4, gx: 13, gy: 15 }, { type: 'wall', lvl: 4, gx: 14, gy: 15 }
    ]
  }
];

