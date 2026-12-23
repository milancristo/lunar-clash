/* ============================================================================
   story.js — "Project: Aegis" narrative layer.
   * Opening crash cutscene (animated, skippable) with captions
   * Speakers, ARIA-7 / Commander Vance / Archon Krall dialogue scripts
   * Chapter objectives (the campaign checklist) and Xylar lore logs
   * Event-driven triggers (relic dug -> Krall taunts, HQ repaired -> ...)
   Logic talks to the UI only via bus events ('dialogue', 'loreUnlocked', ...).
   ============================================================================ */
import { state, session, on, emit, notify, countB, getHqLvl, getStarportLvl, hasJumpgate, addResources, addXP } from './state.js';

// ---------------------------------------------------------------------------
// Speakers
// ---------------------------------------------------------------------------
export const SPEAKERS = {
  aria:  { name: 'ARIA-7',        role: 'Damaged Holo-Drone',      color: '#38bdf8' },
  vance: { name: 'Cmdr. Vance',   role: 'Sole Awake Survivor',     color: '#fbbf24' },
  krall: { name: 'Archon Krall',  role: 'Xylar Syndicate Warlord', color: '#c084fc' }
};

// ---------------------------------------------------------------------------
// Dialogue scripts. Each id -> array of { who, text }. Kept short, CoC-guide style.
// ---------------------------------------------------------------------------
export const DIALOGUES = {
  wake: [
    { who: 'aria',  text: 'Commander Vance... ARIA-7 online. Barely. Systems at 11%. Can you hear me?' },
    { who: 'vance', text: 'Loud and clear, ARIA. Where is everyone?' },
    { who: 'aria',  text: 'The Aegis-9 took an EMP from an unknown source and hit the Moon. Four thousand colonists are still in cryosleep, and the hull\'s life support is failing. You are the only one awake.' },
    { who: 'vance', text: 'Then we rebuild. Starting with the ship.' },
    { who: 'aria',  text: 'Affirmative. The wreck is your Command HQ now. Tap buildings to inspect them, drag to pan, pinch or scroll to zoom. First: we need power.' }
  ],
  o_solar: [
    { who: 'aria', text: 'Objective: restore power. Open the SHOP (bottom right) and build a Solar Array. The HQ reactor alone cannot run a colony.' }
  ],
  o_extractor: [
    { who: 'aria', text: 'Power is stable. Next we need alloy. A Regolith Extractor drills Regolith Alloy out of the lunar crust. Tap the floating bubble to collect.' }
  ],
  o_biodome: [
    { who: 'aria', text: 'Oxygen reserves are at 9%. A Bio-Dome produces air and houses colonists. Build one and I\'ll start waking people up.' }
  ],
  o_wrecks: [
    { who: 'aria', text: 'Crash wreckage litters the crater. Tap a piece and order an engineer to salvage it. You will recover Regolith Alloy and plasma cells. Clear three pieces.' }
  ],
  o_relic: [
    { who: 'aria', text: 'Commander, my scanners are picking up glowing objects buried around the crater. Not human. Excavate one. It may be a source of Xeno-Cores.' }
  ],
  o_refinery: [
    { who: 'aria', text: 'Helium-3 Plasma fuels troops, domes and research. Build a Helium-3 Refinery to refine it.' }
  ],
  o_laser: [
    { who: 'aria', text: 'I am detecting Xylar ships on long-range scans. We need defenses. Build a Laser Cannon. Turrets show their range ring when selected.' }
  ],
  o_hq2: [
    { who: 'aria', text: 'The Aegis-9 hull can be repaired. Upgrade Command HQ to Level 2: it will stop the smoke and fires, and unlock new technology. Every building evolves as you upgrade it.' }
  ],
  krall1: [
    { who: 'krall', text: 'Tiny creature. You dig up what belongs to the Xylar Syndicate. This Moon is our listening post. Your wreck is trespass.' },
    { who: 'aria',  text: 'That signature... Archon Krall of the Xylar Syndicate. He fired the EMP that brought us down.' },
    { who: 'krall', text: 'Leave the relics buried, or be harvested.' },
    { who: 'vance', text: 'Come and take them, Krall.' }
  ],
  krall2: [
    { who: 'krall', text: 'A toy gun. You build walls of tin against a hive that has eaten moons. Enjoy your little colony, Commander. While it lasts.' }
  ],
  hq2: [
    { who: 'aria',  text: 'Hull repaired. The fires are out and the Aegis-9 is a command center again, Commander. Long-range sensors are coming back online.' },
    { who: 'krall', text: 'Repairs? Admirable. I will enjoy breaking them.' },
    { who: 'aria',  text: 'Chapter 1 complete. You can now construct a Hero Pad to outfit your Exo-Suit with Xeno-Cores and lead planetary raids directly!' }
  ],
  heropad: [
    { who: 'aria',  text: 'Hero Pad online! Commander, your Mk.I Salvaged Exo-Frame is synced to orbital relays. Spend Xeno-Cores at the Hero Pad to upgrade its armor and reactor.' },
    { who: 'vance', text: 'And the Orbital Overdrive module?' },
    { who: 'aria',  text: 'Armed and ready. Deploy yourself during any raid — or home-base defense — and trigger Orbital Overdrive to shield allies and supercharge weapons!' }
  ],
  o_defend1: [
    { who: 'krall', text: 'You crawled out of your wreck and lit up my Moon, Commander. I am dispatching a Xylar hunter wave to erase your base.' },
    { who: 'aria',  text: 'Chapter 2 begins! Fortify with Titanium Walls and Turrets, then hit INTERCEPT on the Xylar Threat Meter to engage their wave and harvest Xeno-Cores.' }
  ],
  o_alientech: [
    { who: 'aria',  text: 'We recovered intact Xylar circuitry from the raid! Open the Research Lab and switch to the Alien Tech tab to reverse-engineer Plasma Shields, Phase Troopers, or Capacitor Overclock.' }
  ],
  o_outpost1: [
    { who: 'aria',  text: 'Long-range scans locked onto three Xylar outposts on the Dark Side of the Moon. Open the GALAXY map and strike Dark Side Relay Alpha first!' }
  ],
  o_outpost3: [
    { who: 'krall', text: 'Two lunar outposts burned... Do not dare touch my Listening Spire, insect. My Vanguard Dropships will peel your domes open!' },
    { who: 'vance', text: 'One outpost left on the Moon. Let’s shut Krall’s signal down for good.' }
  ],
  wave1_win: [
    { who: 'aria',  text: 'Defense Wave repelled! All damaged structures auto-repaired cleanly and Xeno-Core salvage has been banked.' },
    { who: 'krall', text: 'Lucky shot, survivor. Next wave I send Hover-Tanks and Dropships. Your walls will not save you.' }
  ],
  wave3_dropship: [
    { who: 'aria',  text: 'You shot down Krall’s Vanguard Dropships! Laser Cannons and Railgun Towers make short work of their air wings.' },
    { who: 'krall', text: 'Impossible! Humans cannot adapt this fast!' }
  ],
  defense_defeat: [
    { who: 'aria',  text: 'Emergency orbital shields engaged! Base structures are auto-repaired and protected from raids for 3 minutes. Reinforce your walls and turrets before the next wave.' }
  ],
  krall_outpost_fall: [
    { who: 'krall', text: 'My lunar listening relay — silenced?! You will regret drawing the Harvest Fleet’s eyes to Sol, Commander Vance.' }
  ],
  act1_complete: [
    { who: 'aria',  text: 'All three Dark Side Lunar Outposts neutralized! The Moon belongs to humanity again, Commander.' },
    { who: 'vance', text: 'Then we take the fight across the Solar System next. Mars, Europa, Titan, Ceres — we’re coming.' },
    { who: 'aria',  text: 'Act 2 is ready! Upgrade Command HQ to Level 3 and build a Starport Launchpad to open the Solar System tab in the Galactic Atlas.' }
  ],
  o_act2_start: [
    { who: 'aria',  text: 'Chapter 3: Solar System Expansion! Upgrade Command HQ to Lv.3 and construct a Starport Launchpad to reach Mars, Europa, Titan, and Ceres.' }
  ],
  solar_unlocked: [
    { who: 'aria',  text: 'Starport telemetry locked across Sol! Act 2 — Solar System is now open in the Galactic Atlas. Every world we liberate sends permanent Alloy, Helium-3, and Xeno-Core tribute.' },
    { who: 'krall', text: 'You dare leave your crater, Vance? Mars will bury you in rust, and Europa will freeze your bones!' },
    { who: 'vance', text: 'Tell your garrisons to brace for landing, Krall.' }
  ],
  o_solar_push: [
    { who: 'aria',  text: 'Mars Colony established! Now liberate Europa, Titan, and the Ceres Asteroid Belt to secure the entire Solar System.' }
  ],
  o_jumpgate: [
    { who: 'aria',  text: 'The Solar System is ours, Commander! Our scientists decoded the Jumpgate Seed. Upgrade Command HQ to Lv.4 and construct the Quantum Jumpgate in the Science & Space Shop.' }
  ],
  jumpgate_online: [
    { who: 'aria',  text: 'Quantum Jumpgate stabilized! Wormhole corridors to Kepler-186f, Obsidian Nebula, Valkyrie Ringworld, and endless Uncharted Sectors are now open in Act 3!' },
    { who: 'krall', text: 'A human Jumpgate?! How did you bend Xylar phase-space?! My Citadel fleet is mobilizing — come meet your extinction!' },
    { who: 'vance', text: 'Hold the wormhole open, ARIA. We finish this in deep space.' }
  ],
  o_deep_push: [
    { who: 'aria',  text: 'Act 3 begins! Break the Syndicate supply chain on Kepler-186f, Obsidian Nebula, and the Valkyrie Ringworld before assaulting the Citadel.' }
  ],
  o_citadel: [
    { who: 'krall', text: 'All three outer sectors... shattered. Come then, Commander Vance! Upgrade your Command HQ to Lv.5 and face my Flagship Turrets at the Xylar Homeworld Citadel!' },
    { who: 'aria',  text: 'This is the final battle of Project: Aegis. Bring your strongest Exo-Suit and Phase Troopers!' }
  ],
  citadel_victory: [
    { who: 'krall', text: 'NO! My Citadel... my flagship batteries... How can a lone survivor from a wrecked ship break the Harvest Fleet?!' },
    { who: 'vance', text: 'You ambushed the wrong colony ship, Krall. The Moon and the stars are free.' },
    { who: 'aria',  text: 'Project: Aegis Campaign COMPLETE! Archon Krall is defeated, the cryopods are waking across Sol, and Endless Uncharted Sector Warp Mastery is now yours to push as far as you can!' }
  ]
};

// ---------------------------------------------------------------------------
// Chapter objectives (Acts 1, 2 & 3 — full Project: Aegis campaign)
// ---------------------------------------------------------------------------
export const CHAPTERS = [
  { id: 1, act: 'Act 1 — The Moon',         title: 'Chapter 1: Crash Site' },
  { id: 2, act: 'Act 1 — The Moon',         title: 'Chapter 2: Counter-Offensive' },
  { id: 3, act: 'Act 2 — Solar System',     title: 'Chapter 3: Solar Reclamation' },
  { id: 4, act: 'Act 3 — Deep Space',       title: 'Chapter 4: Interstellar War' }
];
const conquered = (s, id) => !!(s.planets && s.planets[id] && s.planets[id].stars >= 1);
export const OBJECTIVES = [
  { id: 'solar',      chapter: 1, text: 'Build a Solar Array to restore power',           intro: 'o_solar',      check: s => countB(s, 'solar') >= 1,     reward: { reg: 150, hel: 80 } },
  { id: 'extractor',  chapter: 1, text: 'Build a Regolith Extractor',                     intro: 'o_extractor',  check: s => countB(s, 'extractor') >= 1, reward: { reg: 120, hel: 60 } },
  { id: 'biodome',    chapter: 1, text: 'Build a Bio-Dome to restore oxygen',             intro: 'o_biodome',    check: s => countB(s, 'biodome') >= 1,   reward: { reg: 150, hel: 80 } },
  { id: 'wrecks',     chapter: 1, text: 'Salvage 3 pieces of crash wreckage',             intro: 'o_wrecks',     check: s => (s.story.wrecks || 0) >= 3,  reward: { reg: 150, hel: 100 } },
  { id: 'relic',      chapter: 1, text: 'Excavate an Alien Relic',                        intro: 'o_relic',      check: s => (s.story.logs || 0) >= 1,    reward: { reg: 150, xeno: 6 } },
  { id: 'refinery',   chapter: 1, text: 'Build a Helium-3 Refinery',                      intro: 'o_refinery',   check: s => countB(s, 'refinery') >= 1,  reward: { reg: 200, hel: 100 } },
  { id: 'laser',      chapter: 1, text: 'Build a Laser Cannon for defense',               intro: 'o_laser',      check: s => countB(s, 'laser') >= 1,     reward: { reg: 250, hel: 150, xeno: 3 } },
  { id: 'hq2',        chapter: 1, text: 'Repair the Aegis-9: upgrade Command HQ to Lv.2', intro: 'o_hq2',        check: s => getHqLvl(s) >= 2,            reward: { reg: 400, hel: 250, xeno: 10 } },

  // Chapter 2 — Counter-Offensive (Defense Waves, Alien Tech & 3 Dark Side Lunar Outposts)
  { id: 'defend1',    chapter: 2, text: 'Survive your first Xylar Defense Wave',          intro: 'o_defend1',    check: s => ((s.defense && s.defense.wins) || 0) >= 1, reward: { reg: 350, hel: 220, xeno: 8 } },
  { id: 'alientech',  chapter: 2, text: 'Research an Alien Tech upgrade in Research Lab', intro: 'o_alientech',  check: s => Object.values(s.alienTech || {}).some(v => v >= 1), reward: { reg: 400, hel: 300, xeno: 6 } },
  { id: 'outpost1',   chapter: 2, text: 'Conquer Dark Side Relay Alpha (1/3)',            intro: 'o_outpost1',   check: s => conquered(s, 'lunar_relay'), reward: { reg: 500, hel: 350, xeno: 8 } },
  { id: 'outpost2',   chapter: 2, text: 'Conquer Tycho Xylar Foundry (2/3)',              intro: null,           check: s => conquered(s, 'lunar_pit'),   reward: { reg: 700, hel: 500, xeno: 10 } },
  { id: 'outpost3',   chapter: 2, text: "Destroy Krall's Listening Spire (3/3)",          intro: 'o_outpost3',   check: s => conquered(s, 'lunar_spire'), reward: { reg: 1100, hel: 850, xeno: 18 } },

  // Chapter 3 — Act 2 Solar System
  { id: 'hq3_port',   chapter: 3, text: 'Reach HQ Lv.3 & build Starport Launchpad',       intro: 'o_act2_start', check: s => getHqLvl(s) >= 3 && getStarportLvl(s) >= 1, reward: { reg: 900, hel: 700, xeno: 14 } },
  { id: 'mars_conq',  chapter: 3, text: 'Conquer Mars: Red Dust Foundry',                 intro: null,           check: s => conquered(s, 'mars'),        reward: { reg: 1200, hel: 950, xeno: 16 } },
  { id: 'solar_all',  chapter: 3, text: 'Conquer Europa, Titan & Ceres (4/4 Sol)',        intro: 'o_solar_push', check: s => ['mars', 'europa', 'titan', 'ceres'].every(id => conquered(s, id)), reward: { reg: 1800, hel: 1400, xeno: 28 } },

  // Chapter 4 — Act 3 Deep Space & Universe
  { id: 'jumpgate',   chapter: 4, text: 'Reach HQ Lv.4 & build the Quantum Jumpgate',     intro: 'o_jumpgate',   check: s => getHqLvl(s) >= 4 && hasJumpgate(s), reward: { reg: 2200, hel: 1800, xeno: 30 } },
  { id: 'deep_three', chapter: 4, text: 'Conquer Kepler-186f, Obsidian & Valkyrie',       intro: 'o_deep_push',  check: s => ['kepler', 'obsidian', 'valkyrie'].every(id => conquered(s, id)), reward: { reg: 3200, hel: 2600, xeno: 45 } },
  { id: 'citadel',    chapter: 4, text: 'Defeat the Xylar Homeworld Citadel (Boss)',      intro: 'o_citadel',    check: s => conquered(s, 'xylar_citadel'), reward: { reg: 5000, hel: 4500, xeno: 100 } }
];

export function currentObjective() { return OBJECTIVES[state.story.objIdx] || null; }
export function objectiveDone() { const o = currentObjective(); return !!(o && o.check(state)); }

export function claimObjective() {
  const o = currentObjective();
  if (!o || !o.check(state)) return false;
  addResources(o.reward);
  addXP(o.chapter >= 3 ? 80 : 40);
  state.story.objIdx++;
  emit('sfx', 'fanfare');
  const parts = Object.entries(o.reward).map(([k, v]) => `+${v}${k === 'reg' ? '⛏' : k === 'hel' ? '⚗' : '💠'}`);
  notify(`Objective complete! ${parts.join(' ')}`, 'var(--green)');
  if (o.id === 'outpost3') playDialogue('act1_complete');
  if (o.id === 'citadel') playDialogue('citadel_victory');
  emit('changed');
  return true;
}

// ---------------------------------------------------------------------------
// Xylar lore logs (one unlocked per excavated relic)
// ---------------------------------------------------------------------------
export const LORE = [
  { title: 'Log 01 — Listening Post', text: 'Fragmentary Xylar data: "Lunar node 7 online. The blue world below is noisy with signals. Observe. Do not engage until the Harvest Fleet arrives."' },
  { title: 'Log 02 — The Hive Doctrine', text: 'The Xylar Syndicate is not an empire but a hive of warlords. Each Archon commands a slice of the Harvest Fleet and answers only to profit and conquest.' },
  { title: 'Log 03 — Xeno-Cores', text: 'Xeno-Cores are crystallized stasis energy used to power Xylar war machines. Humans can reverse-engineer them. The Xylar know it, and they hate it.' },
  { title: 'Log 04 — Archon Krall', text: 'Krall the Unmoored holds the Sol sector. He took his title by devouring three rival warlords. His flagship, the Maw of Ash, is parked behind the Moon.' },
  { title: 'Log 05 — Dark Side Outposts', text: 'Three Xylar outposts on the lunar far side feed the listening post. Destroy them and the signal that blinded the Aegis-9 goes dark.' },
  { title: 'Log 06 — The Jumpgate Seed', text: 'Beneath the crater lies a half-buried gate seed. If humanity can finish it, the stars are within reach. So are the Xylar homeworlds.' },
  { title: 'Log 07 — Xylar Homeworld', text: 'The Citadel is the hive-mother\'s nest. Every Archon bows to her. If she falls, the Syndicate fractures.' },
  { title: 'Log 08 — Lone Survivor', text: 'Personal note: someone else survived the Aegis-9 and pulled the Commander from the wreck. ARIA\'s memory banks have been wiped of the name...' }
];

// ---------------------------------------------------------------------------
// Ambient guidance: ARIA tips and Krall taunts
// ---------------------------------------------------------------------------
const TIPS = [
  { text: 'Tap an Extractor or Refinery bubble to collect resources. Storage fills up!', when: s => countB(s, 'extractor') + countB(s, 'refinery') > 0 },
  { text: 'A Lunar Plaza boosts nearby collectors by 25%.', when: s => countB(s, 'plaza') === 0 && getHqLvl(s) >= 1 },
  { text: 'Power shortages slow production. Keep an eye on the ⚡ meter.', when: () => true },
  { text: 'An Engineering Bay adds another engineer drone, so you can build more at once.', when: s => countB(s, 'engbay') === 0 },
  { text: 'Alien relics are the only reliable source of Xeno-Cores early on. Dig them up.', when: s => s.obstacles.some(o => o.kind === 'relic') },
  { text: 'Upgraded buildings change appearance: scrap, then white modules, then alien-hybrid tech.', when: () => true },
  { text: 'Walls block ground aliens during Defense Waves, while Laser & Railgun turrets shoot down Dropships!', when: s => countB(s, 'laser') > 0 },
  { text: 'Conquered Solar System & Deep Space colonies send passive Alloy, Helium-3, and Xeno-Core tribute even while offline!', when: s => getHqLvl(s) >= 3 },
  { text: 'Once the Quantum Jumpgate is built, test your army in endless Uncharted Sector Warp Raids for escalating Xeno-Cores!', when: s => hasJumpgate(s) }
];
export function pickTip() {
  const ok = TIPS.filter(t => t.when(state));
  return ok.length ? ok[Math.floor(Math.random() * ok.length)].text : null;
}
const TAUNTS = [
  'Your little lights are visible from orbit, human.',
  'Every wall you raise is one I get to break.',
  'The Moon was ours before your ancestors had fire.',
  'I can smell your fear in the regolith, Commander.',
  'Build all you like. The Harvest Fleet is coming.'
];
export function pickTaunt() { return TAUNTS[Math.floor(Math.random() * TAUNTS.length)]; }

// ---------------------------------------------------------------------------
// Dialogue triggering (the UI owns the queue and display)
// ---------------------------------------------------------------------------
/** Play dialogue `id` (once unless `again`). */
export function playDialogue(id, again = false) {
  if (!DIALOGUES[id]) return;
  if (!again) { if (state.story.seen[id]) return; state.story.seen[id] = true; }
  emit('dialogue', id);
}

/** Called regularly from the game loop. */
export function updateStory() {
  if (!session.started || session.mode !== 'city') return;
  const o = currentObjective();
  if (o && o.intro && state.story.introSeen) playDialogue(o.intro);
}

// Event-driven triggers
on('obstacleCleared', o => {
  if (o.kind !== 'relic') return;
  const idx = state.story.logs;
  state.story.logs++;
  if (LORE[idx]) emit('loreUnlocked', LORE[idx]);
  if (idx === 0) playDialogue('krall1');
});
on('buildingDone', b => {
  if (b.type === 'laser') playDialogue('krall2');
  if (b.type === 'hq' && b.level >= 2) playDialogue('hq2');
  if (b.type === 'heropad') playDialogue('heropad');
  if ((b.type === 'hq' && b.level >= 3 && getStarportLvl(state) >= 1) || (b.type === 'starport' && getHqLvl(state) >= 3)) {
    playDialogue('solar_unlocked');
  }
  if (b.type === 'jumpgate') playDialogue('jumpgate_online');
});
on('defenseFinished', def => {
  if (def.victory) {
    if (def.waveNum === 1) playDialogue('wave1_win');
    else if (def.waveNum >= 3) playDialogue('wave3_dropship');
  } else {
    playDialogue('defense_defeat', true);
  }
});
on('planetConquered', p => {
  if (p.id === 'lunar_relay') playDialogue('krall_outpost_fall');
  if (p.id === 'xylar_citadel') playDialogue('citadel_victory');
});

// ---------------------------------------------------------------------------
// Opening cutscene: "Ambush over the Moon"
// A self-contained animated canvas sequence (~25s). Skippable (button / Esc / Space / Enter).
// ---------------------------------------------------------------------------
const CAPTIONS = [
  { t0: 0.6,  t1: 5.8,  who: null,   text: 'LUNAR ORBIT  •  Colony ship UNSC AEGIS-9  •  4,000 colonists in cryosleep' },
  { t0: 6.0,  t1: 8.6,  who: 'aria', text: 'WARNING: unidentified energy source bearing 040! Shields...' },
  { t0: 8.8,  t1: 11.5, who: 'aria', text: 'EMP! All systems failing! Engines are...' },
  { t0: 11.6, t1: 15.8, who: 'aria', text: 'Gravity well captured us. Crash trajectory locked. Impact in thirty seconds. Brace, Commander!' },
  { t0: 16.0, t1: 18.6, who: null,   text: '' },
  { t0: 21.4, t1: 25.5, who: null,   text: 'The Aegis-9 is down. One survivor stirs in the wreckage...' }
];
export const CUTSCENE_LENGTH = 26;

export class IntroCutscene {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{caption:HTMLElement, onDone:Function, loop?:boolean}} opts   loop = title-screen backdrop mode
   */
  constructor(canvas, opts) {
    this.cv = canvas; this.cx = canvas.getContext('2d');
    this.caption = opts.caption; this.onDone = opts.onDone || (() => {}); this.loop = !!opts.loop;
    this.t = 0; this.running = false; this.particles = []; this.fired = {};
    this.stars = Array.from({ length: 160 }, (_, i) => ({ x: (i * 0.618033) % 1, y: ((i * 0.381966 * 7) % 1), r: 0.4 + ((i * 37) % 10) / 8 }));
    this.craters = Array.from({ length: 26 }, (_, i) => ({ a: -2.9 + (i * 0.43) % 2.65, d: 0.12 + ((i * 53) % 100) / 130, r: 0.012 + ((i * 17) % 10) / 400 }));
    this.onKey = e => { if (!this.loop && (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter')) this.skip(); };
  }
  start() {
    this.running = true; this.t = 0; this.last = performance.now(); this.fired = {};
    window.addEventListener('keydown', this.onKey);
    this.resize(); this._resizeFn = () => this.resize(); window.addEventListener('resize', this._resizeFn);
    const loop = now => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
      this.t += dt;
      if (this.loop) { if (this.t > 5.5) { this.t = 0.6; this.particles = []; } }
      else if (this.t >= CUTSCENE_LENGTH) { this.finish(); return; }
      this.update(dt); this.draw(this.t);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.W = window.innerWidth; this.H = window.innerHeight;
    this.cv.width = this.W * dpr; this.cv.height = this.H * dpr; this.cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  stop() { this.running = false; window.removeEventListener('keydown', this.onKey); window.removeEventListener('resize', this._resizeFn); }
  skip() { if (this.running) this.finish(); }
  finish() { this.stop(); if (this.caption) this.caption.textContent = ''; this.onDone(); }

  /** One-shot sound triggers keyed to the timeline. */
  cue(name, time, fn) { if (this.t >= time && !this.fired[name]) { this.fired[name] = true; fn(); } }

  // ---- timeline-derived values ----
  zoom(t) { const k = Math.min(1, Math.max(0, (t - 10) / 9)); return 1 + 2.4 * k * k; }
  shipState(t) {
    const W = this.W, H = this.H;
    if (t < 7.6) { const k = t / 7.6; return { x: W * (0.08 + 0.52 * k), y: H * 0.34 - k * 6, a: 0.06, hit: false }; }
    const d = t - 7.6;
    return { x: W * 0.6 + d * W * 0.012 + d * d * 2, y: H * 0.34 + d * d * H * 0.0105, a: 0.06 + d * 0.11 + d * d * 0.004, hit: true };
  }

  update(dt) {
    const t = this.t, s = this.shipState(t);
    this.cue('emp', 7.5, () => emit('sfx', 'emp'));
    this.cue('alarm', 8.7, () => emit('sfx', 'alarm'));
    this.cue('crash', 18.9, () => emit('sfx', 'crash'));
    // burning-debris trail after the hit
    if (s.hit && t < 19) {
      for (let i = 0; i < 3; i++) this.particles.push({ x: s.x - Math.cos(s.a) * 90 * this.zoom(t) * 0.6, y: s.y - Math.sin(s.a) * 90 * this.zoom(t) * 0.6, vx: -60 - Math.random() * 60, vy: -30 + Math.random() * 60, r: 3 + Math.random() * 6, life: 1.2, max: 1.2, fire: Math.random() < 0.6 });
    }
    this.particles.forEach(p => { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; });
    this.particles = this.particles.filter(p => p.life > 0).slice(-420);
    // captions
    if (this.caption && !this.loop) {
      const c = CAPTIONS.find(c => t >= c.t0 && t <= c.t1);
      if (c && c.text) {
        const sp = c.who ? SPEAKERS[c.who] : null;
        this.caption.innerHTML = '';
        if (sp) { const b = document.createElement('b'); b.style.color = sp.color; b.textContent = sp.name + ': '; this.caption.appendChild(b); }
        this.caption.appendChild(document.createTextNode(c.text));
        this.caption.style.opacity = 1;
      } else this.caption.style.opacity = 0;
    }
  }

  draw(t) {
    const g = this.cx, W = this.W, H = this.H, z = this.zoom(t);
    g.fillStyle = '#02030a'; g.fillRect(0, 0, W, H);
    // stars (drift slowly)
    this.stars.forEach(s => { g.fillStyle = `rgba(226,232,240,${0.35 + 0.5 * Math.abs(Math.sin(t * 0.7 + s.x * 40))})`; g.beginPath(); g.arc(s.x * W, s.y * H * 0.8, s.r, 0, 7); g.fill(); });

    // alien mothership glow (top right), strongest around the ambush
    const amb = t > 5 && t < 13 ? 1 : 0.0;
    if (amb) {
      const gl = g.createRadialGradient(W * 0.95, H * -0.05, 5, W * 0.95, H * -0.05, W * 0.5);
      gl.addColorStop(0, 'rgba(192,132,252,0.55)'); gl.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gl; g.fillRect(0, 0, W, H);
    }

    // Moon limb (rises and grows as the ship falls)
    const R = W * 1.3 * z, top = H * 0.78 - (z - 1) * H * 0.3, cy = top + R, cxm = W * 0.5;
    const mg = g.createRadialGradient(cxm - R * 0.2, top + R * 0.05, R * 0.2, cxm, cy, R);
    mg.addColorStop(0, '#9aa3b2'); mg.addColorStop(0.6, '#5e6676'); mg.addColorStop(1, '#2a2f3b');
    g.fillStyle = mg; g.beginPath(); g.arc(cxm, cy, R, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(147,197,253,0.35)'; g.lineWidth = 3; g.beginPath(); g.arc(cxm, cy, R - 1, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); // atmosphere-less rim light
    this.craters.forEach(c => {
      const ang = -Math.PI / 2 + (c.a + 1.6) * 0.5, rr = R * (0.15 + c.d * 0.85);
      const x = cxm + Math.cos(ang * 2.4) * rr * 0.9, y = cy - Math.abs(Math.sin(ang * 2.4)) * rr * 0.98;
      if (y < top - 4) return;
      g.fillStyle = 'rgba(30,34,44,0.45)'; g.beginPath(); g.ellipse(x, y, R * c.r * 2.4, R * c.r * 0.8, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(200,210,225,0.14)'; g.lineWidth = 1.5; g.stroke();
    });

    // fire trail + smoke
    this.particles.forEach(p => {
      const a = Math.max(0, p.life / p.max);
      g.fillStyle = p.fire ? `rgba(${250 - (1 - a) * 80},${120 * a + 40},20,${a})` : `rgba(70,70,76,${a * 0.6})`;
      g.beginPath(); g.arc(p.x, p.y, p.r * (p.fire ? a : 2 - a), 0, 7); g.fill();
    });

    // EMP beam: violet beam from top-right to the ship
    const s = this.shipState(t);
    if (t > 6.3 && t < 9.2) {
      const k = Math.min(1, (t - 6.3) / 1.2), fade = t > 8.2 ? Math.max(0, 1 - (t - 8.2) / 1.0) : 1;
      const sx = W * 1.02, sy = -H * 0.02, ex = sx + (s.x - sx) * k, ey = sy + (s.y - sy) * k;
      for (let w = 3; w >= 1; w--) {
        g.strokeStyle = `rgba(${w === 1 ? '255,255,255' : '192,132,252'},${(w === 1 ? 0.95 : 0.35) * fade})`;
        g.lineWidth = w * (5 + Math.sin(t * 40) * 1.5); g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex, ey); g.stroke();
      }
      if (k >= 1) { const pr = (t - 7.5) / 0.7; for (let i = 0; i < 3; i++) { g.strokeStyle = `rgba(216,180,254,${Math.max(0, 0.8 - pr * 0.4)})`; g.lineWidth = 3; g.beginPath(); g.arc(s.x, s.y, 20 + (pr * 160 + i * 40) % 220, 0, 7); g.stroke(); } }
    }

    // the Aegis-9
    if (t < 19) this.drawShip(g, s.x, s.y, s.a, 1 + (z - 1) * 0.5, s.hit, t);

    // glitch flicker right after EMP
    if (t > 7.5 && t < 9.2) {
      for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(192,132,252,${0.08 + Math.random() * 0.12})`; g.fillRect(0, Math.random() * H, W, 2 + Math.random() * 10); }
    }
    // impact: shake + white-out + fade to black
    if (t >= 18.9 && t < 21.4) {
      const k = (t - 18.9);
      const a = k < 0.15 ? k / 0.15 : Math.max(0, 1 - (k - 0.15) / 1.0);
      g.fillStyle = `rgba(255,248,230,${a})`; g.fillRect(0, 0, W, H);
      if (k >= 1.1) { g.fillStyle = `rgba(0,0,0,${Math.min(1, (k - 1.1) / 1.0)})`; g.fillRect(0, 0, W, H); }
    }
    if (t >= 21.4) {
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      // Vance's visor boot sequence: scanline eye opening
      const k = Math.min(1, (t - 21.8) / 2.2), eye = Math.sin(k * Math.PI * 0.5);
      g.fillStyle = `rgba(56,189,248,${0.12 * eye})`; g.fillRect(0, H * 0.5 - H * 0.28 * eye, W, H * 0.56 * eye);
      g.fillStyle = `rgba(125,211,252,${0.7 * eye})`; g.font = `bold ${Math.round(Math.min(W / 28, 26))}px monospace`; g.textAlign = 'center';
      if (t > 22.2) g.fillText('VISOR ONLINE', W / 2, H * 0.5 - 12);
      if (t > 23.0) g.fillText('VITALS: 1 SURVIVOR', W / 2, H * 0.5 + 18);
      if (t > 24.0) { g.fillStyle = `rgba(251,191,36,${0.9})`; g.fillText('COMMANDER VANCE', W / 2, H * 0.5 + 52); }
    }
    // vignette + letterbox bars
    const bar = H * 0.075; g.fillStyle = '#000'; g.fillRect(0, 0, W, bar); g.fillRect(0, H - bar, W, bar);
  }

  drawShip(g, x, y, a, sc, dead, t) {
    g.save(); g.translate(x, y); g.rotate(a); g.scale(sc, sc);
    const L = 110;
    // engine plume (dies on EMP)
    if (!dead) {
      const fl = 30 + Math.sin(t * 30) * 6;
      const pg = g.createLinearGradient(-L, 0, -L - fl * 2.2, 0); pg.addColorStop(0, 'rgba(125,211,252,0.95)'); pg.addColorStop(1, 'rgba(56,189,248,0)');
      g.fillStyle = pg; g.beginPath(); g.moveTo(-L, -10); g.lineTo(-L - fl * 2.2, 0); g.lineTo(-L, 10); g.fill();
    } else if (Math.random() < 0.5) { g.fillStyle = 'rgba(255,150,40,0.9)'; g.beginPath(); g.arc(-L - 4, (Math.random() - 0.5) * 14, 5, 0, 7); g.fill(); }
    // solar fins
    g.fillStyle = '#334155'; g.beginPath(); g.moveTo(-40, -16); g.lineTo(-70, -44); g.lineTo(-20, -44); g.lineTo(0, -16); g.fill();
    g.beginPath(); g.moveTo(-40, 16); g.lineTo(-70, 44); g.lineTo(-20, 44); g.lineTo(0, 16); g.fill();
    if (dead) { g.fillStyle = '#0f172a'; g.beginPath(); g.moveTo(-70, 44); g.lineTo(-48, 44); g.lineTo(-62, 30); g.fill(); }
    // hull
    const hg = g.createLinearGradient(0, -22, 0, 22);
    hg.addColorStop(0, dead ? '#6b7280' : '#f1f5f9'); hg.addColorStop(1, dead ? '#2d333d' : '#94a3b8');
    g.fillStyle = hg; g.beginPath(); g.moveTo(-L, -16); g.lineTo(60, -22); g.quadraticCurveTo(L + 30, -10, L + 40, 0); g.quadraticCurveTo(L + 30, 10, 60, 22); g.lineTo(-L, 16); g.closePath(); g.fill();
    g.fillStyle = dead ? '#1f2937' : '#0ea5e9'; g.fillRect(-60, -3, 120, 5);              // stripe
    // windows
    for (let i = 0; i < 9; i++) { const on = !dead || (Math.sin(t * 12 + i * 5) > 0.7); g.fillStyle = on ? '#fde68a' : '#1e293b'; g.fillRect(-70 + i * 14, -12, 7, 5); }
    g.fillStyle = dead ? '#475569' : '#ef4444'; g.font = 'bold 9px monospace'; g.fillText('UNSC AEGIS-9', -62, 15);
    if (dead) { g.strokeStyle = 'rgba(250,204,21,0.8)'; g.lineWidth = 1.5; const sx = (Math.sin(t * 50) * 20); g.beginPath(); g.moveTo(sx, -20); g.lineTo(sx + 8, -6); g.lineTo(sx - 4, 4); g.stroke(); } // arcing sparks
    g.restore();
  }
}
