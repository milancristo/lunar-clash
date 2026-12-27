/* ============================================================================
   expedition3d.js — "3D Surface Expedition" arcade mode (Three.js r188).
   Three.js is imported lazily via the page's importmap so the 2D city keeps
   working if the CDN is unreachable. Optional CC0 .glb models are listed in
   assets/models/manifest.json; anything unlisted/failing falls back to
   procedural low-poly meshes (zero 404 spam).
   ============================================================================ */
import { PLANETS, HERO_SUIT } from './config.js';
import { state, session, addResources, addXP, saveGame, emit, notify } from './state.js';
import { cloud, syncNow } from './cloudSave.js';

const $ = id => document.getElementById(id);

export const BIOMES = [
  { id: 'lunar', planetId: null, name: 'The Moon', tier: 1, sky: '#05070d', fog: '#0b1020', g1: '#4b5266', g2: '#3a4154', rim: '#94a3b8', sun: '#ffffff', orb: 'radial-gradient(circle at 30% 30%, #94a3b8, #1e293b)' },
  { id: 'mars', planetId: 'mars', name: 'Mars', tier: 2, sky: '#2a0f12', fog: '#40181c', g1: '#8a3a2c', g2: '#6a2a20', rim: '#fb7185', sun: '#ffd9c4', orb: 'radial-gradient(circle at 30% 30%, #fb7185, #881337)' },
  { id: 'europa', planetId: 'europa', name: 'Europa', tier: 3, sky: '#06202e', fog: '#0c3550', g1: '#4d8aa8', g2: '#356c8a', rim: '#7dd3fc', sun: '#dff4ff', orb: 'radial-gradient(circle at 30% 30%, #67e8f9, #155e75)' },
  { id: 'titan', planetId: 'titan', name: 'Titan', tier: 4, sky: '#2b1d07', fog: '#4a3410', g1: '#8a6a22', g2: '#6a5018', rim: '#fde047', sun: '#ffe9a8', orb: 'radial-gradient(circle at 30% 30%, #fde047, #92400e)' },
  { id: 'kepler', planetId: 'kepler', name: 'Kepler-186f', tier: 5, sky: '#04201a', fog: '#0a3a2e', g1: '#1f7a5a', g2: '#16604a', rim: '#2dd4bf', sun: '#d1fae5', orb: 'radial-gradient(circle at 30% 30%, #34d399, #064e3b)' }
];

export function biomeUnlocked(b) {
  if (!b.planetId) return true;
  const p = state.planets && state.planets[b.planetId];
  return !!(p && p.stars >= 1);
}

const ARENA = 34;           // half-size of the playable arena
const OBJ_STAGES = ['Reach the Supply Crate', 'Rescue the Colonist Pod', 'Defeat the Xylar Warden', 'Reach the Extraction Pad'];

let THREE = null, GLTFLoaderCls = null;
let models = { hero: null, enemies: {}, props: {} }, modelCache = {};
let X = null; // active expedition runtime

export const expedition = {
  get active() { return !!X; },
  get status() {
    if (!X) return null;
    return { stage: X.stage, hero: { x: X.hero.pos.x, z: X.hero.pos.z, hp: X.hero.hp, max: X.hero.maxHp }, collected: { ...X.loot }, nodes: X.nodes.length, enemies: X.enemies.filter(e => e.hp > 0).length, biome: X.biome.id, frames: X.frames, usingGlb: X.usingGlb };
  },
  teleport(x, z) { if (X) { X.hero.pos.x = x; X.hero.pos.z = z; } },
  nearest(kind) {
    if (!X) return null;
    let best = null, bd = 1e9;
    const list = kind === 'enemy' ? X.enemies.filter(e => e.hp > 0) : X.nodes.filter(n => n.alive && (!kind || n.kind === kind));
    list.forEach(n => { const d = Math.hypot(n.pos.x - X.hero.pos.x, n.pos.z - X.hero.pos.z); if (d < bd) { bd = d; best = n; } });
    return best ? { x: best.pos.x, z: best.pos.z, kind: best.kind } : null;
  },
  extract() { return X ? endExpedition(false) : null; }
};

// ---------------------------------------------------------------------------
// Optional drop-in GLB models
// ---------------------------------------------------------------------------
async function loadModelManifest() {
  models = { hero: null, enemies: {}, props: {} }; modelCache = {};
  let m = null;
  try {
    const r = await fetch('assets/models/manifest.json', { cache: 'no-cache' });
    if (r.ok) m = await r.json();
  } catch (e) { /* offline / missing manifest: procedural fallback */ }
  if (!m) return;
  const jobs = [];
  const clean = p => String(p).replace(/^\/+/, '').replace(/^assets\/models\//, '');
  const add = (key, p, target, tk) => {
    if (!p) return;
    jobs.push((async () => {
      try {
        if (!GLTFLoaderCls) GLTFLoaderCls = (await import('three/addons/loaders/GLTFLoader.js')).GLTFLoader;
        const g = await new GLTFLoaderCls().loadAsync('assets/models/' + clean(typeof p === 'string' ? p : p.file));
        target[tk] = { scene: g.scene, scale: (p && p.scale) || 1, y: (p && p.y) || 0 };
      } catch (e) { /* silently fall back */ }
    })());
  };
  add('hero', m.hero, models, 'hero');
  Object.entries(m.enemies || {}).forEach(([k, p]) => add(k, p, models.enemies, k));
  Object.entries(m.props || {}).forEach(([k, p]) => add(k, p, models.props, k));
  await Promise.all(jobs);
}

function cloneModel(entry) {
  const s = entry.scene.clone(true);
  s.scale.setScalar(entry.scale); s.position.y = entry.y;
  s.traverse(o => { if (o.isMesh) { o.castShadow = true; o.material = o.material.clone(); } });
  return s;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.85, metalness: 0.05, flatShading: true }, opts));
}
function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m;
}
function trackMats(group) {
  const mats = [];
  group.traverse(o => { if (o.isMesh && o.material && o.material.emissive) mats.push({ m: o.material, e: o.material.emissive.clone(), i: o.material.emissiveIntensity }); });
  return mats;
}
function flash(ent) {
  if (!ent.mats) ent.mats = trackMats(ent.mesh);
  ent.flashT = 0.07;
  ent.mats.forEach(r => { r.m.emissive.set('#ffffff'); r.m.emissiveIntensity = 1; });
}
function tickFlash(ent, dt) {
  if (ent.flashT > 0) {
    ent.flashT -= dt;
    if (ent.flashT <= 0 && ent.mats) ent.mats.forEach(r => { r.m.emissive.copy(r.e); r.m.emissiveIntensity = r.i; });
  }
}

// ---------------------------------------------------------------------------
// Procedural low-poly builders
// ---------------------------------------------------------------------------
function buildHero(suit, lvl) {
  const g = new THREE.Group();
  const trim = new THREE.Color(suit.color);
  const body = mat('#e2e8f0', { emissive: '#000000' });
  const trimM = mat(trim, { emissive: trim, emissiveIntensity: 0.35 });
  const dark = mat('#334155', { emissive: '#000000' });
  g.add(mesh(new THREE.BoxGeometry(0.7, 0.9, 0.45), body, 0, 1.05, 0));
  g.add(mesh(new THREE.BoxGeometry(0.76, 0.18, 0.5), trimM, 0, 1.3, 0));
  g.add(mesh(new THREE.BoxGeometry(0.26, 0.7, 0.28), dark, -0.19, 0.35, 0));
  g.add(mesh(new THREE.BoxGeometry(0.26, 0.7, 0.28), dark, 0.19, 0.35, 0));
  g.add(mesh(new THREE.BoxGeometry(0.2, 0.7, 0.24), body, -0.46, 1.0, 0));
  g.add(mesh(new THREE.BoxGeometry(0.2, 0.7, 0.24), body, 0.46, 1.0, 0));
  g.add(mesh(new THREE.IcosahedronGeometry(0.34, 0), body, 0, 1.78, 0));
  g.add(mesh(new THREE.BoxGeometry(0.42, 0.16, 0.12), mat('#0ea5e9', { emissive: '#38bdf8', emissiveIntensity: 0.9 }), 0, 1.8, 0.28));
  g.add(mesh(new THREE.BoxGeometry(0.5, 0.7, 0.22), trimM, 0, 1.1, -0.34)); // backpack
  for (let i = 1; i < lvl; i++) { // armor plates per suit level
    const p = mesh(new THREE.BoxGeometry(0.28, 0.14, 0.5), trimM, i % 2 ? -0.52 : 0.52, 1.42 + (i > 2 ? 0.12 : 0), 0);
    g.add(p);
  }
  if (lvl >= 4) { const halo = mesh(new THREE.TorusGeometry(0.55, 0.04, 6, 14), mat('#5eead4', { emissive: '#5eead4', emissiveIntensity: 1 }), 0, 2.3, 0); halo.rotation.x = Math.PI / 2; halo.name = 'halo'; g.add(halo); }
  g.scale.setScalar(0.9 + 0.08 * lvl);
  return g;
}

function buildNode(kind, biome) {
  const g = new THREE.Group();
  if (kind === 'reg') {
    const c = new THREE.Color(biome.g1).offsetHSL(0, 0, 0.08);
    for (let i = 0; i < 3; i++) g.add(mesh(new THREE.DodecahedronGeometry(rnd(0.45, 0.8), 0), mat(c, { emissive: '#000000' }), rnd(-0.5, 0.5), 0.45, rnd(-0.5, 0.5)));
    g.add(mesh(new THREE.OctahedronGeometry(0.22, 0), mat('#fbbf24', { emissive: '#f59e0b', emissiveIntensity: 0.7 }), 0.2, 0.95, 0.1));
  } else if (kind === 'hel') {
    g.add(mesh(new THREE.CylinderGeometry(0.9, 1.2, 0.35, 7), mat('#475569', { emissive: '#000000' }), 0, 0.18, 0));
    g.add(mesh(new THREE.ConeGeometry(0.5, 1.4, 6, 1, true), mat('#67e8f9', { emissive: '#22d3ee', emissiveIntensity: 0.8, transparent: true, opacity: 0.7, side: THREE.DoubleSide }), 0, 1.0, 0));
  } else {
    const m = mat('#a78bfa', { emissive: '#8b5cf6', emissiveIntensity: 0.9 });
    const c1 = mesh(new THREE.OctahedronGeometry(0.7, 0), m, 0, 1.0, 0); c1.scale.y = 1.7; g.add(c1);
    const c2 = mesh(new THREE.OctahedronGeometry(0.4, 0), m, 0.7, 0.5, 0.2); c2.scale.y = 1.5; g.add(c2);
    const c3 = mesh(new THREE.OctahedronGeometry(0.35, 0), m, -0.6, 0.45, -0.3); c3.scale.y = 1.4; g.add(c3);
    const l = new THREE.PointLight('#8b5cf6', 1.2, 6); l.position.y = 1; g.add(l);
  }
  return g;
}

function buildEnemy(kind) {
  const g = new THREE.Group();
  if (kind === 'skitter') {
    const m = mat('#14b8a6', { emissive: '#0d9488', emissiveIntensity: 0.4 });
    const body = mesh(new THREE.OctahedronGeometry(0.4, 0), m, 0, 0.5, 0); body.scale.set(1, 0.7, 1.4); g.add(body);
    for (let i = 0; i < 4; i++) g.add(mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), mat('#0f766e', { emissive: '#000000' }), i < 2 ? -0.3 : 0.3, 0.25, i % 2 ? 0.25 : -0.25));
  } else if (kind === 'stalker') {
    const m = mat('#7c3aed', { emissive: '#6d28d9', emissiveIntensity: 0.5 });
    g.add(mesh(new THREE.ConeGeometry(0.5, 1.6, 6), m, 0, 0.9, 0));
    g.add(mesh(new THREE.IcosahedronGeometry(0.3, 0), mat('#5eead4', { emissive: '#5eead4', emissiveIntensity: 1 }), 0, 1.8, 0));
    g.add(mesh(new THREE.BoxGeometry(0.15, 0.15, 0.8), mat('#312e81', { emissive: '#000000' }), 0.4, 1.1, 0.4));
  } else {
    const m = mat('#4c1d95', { emissive: '#7c3aed', emissiveIntensity: 0.45 });
    g.add(mesh(new THREE.IcosahedronGeometry(1.1, 0), m, 0, 1.7, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.5, 1.0, 1.3, 6), m, 0, 0.65, 0));
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.add(mesh(new THREE.ConeGeometry(0.2, 1.0, 5), mat('#5eead4', { emissive: '#2dd4bf', emissiveIntensity: 1 }), Math.cos(a) * 1.3, 2.4, Math.sin(a) * 1.3)); }
    const crown = mesh(new THREE.TorusGeometry(1.5, 0.08, 6, 20), mat('#a78bfa', { emissive: '#a78bfa', emissiveIntensity: 1 }), 0, 2.9, 0); crown.rotation.x = Math.PI / 2; g.add(crown);
  }
  return g;
}

function buildProp(kind) {
  const g = new THREE.Group();
  if (kind === 'crate') {
    g.add(mesh(new THREE.BoxGeometry(1.1, 0.9, 1.1), mat('#f59e0b', { emissive: '#b45309', emissiveIntensity: 0.5 }), 0, 0.45, 0));
    g.add(mesh(new THREE.BoxGeometry(1.2, 0.12, 1.2), mat('#1e293b'), 0, 0.9, 0));
  } else if (kind === 'pod') {
    g.add(mesh(new THREE.SphereGeometry(0.9, 8, 6), mat('#e2e8f0', { emissive: '#38bdf8', emissiveIntensity: 0.4 }), 0, 0.9, 0));
    const podRing = mesh(new THREE.TorusGeometry(0.95, 0.07, 5, 14), mat('#38bdf8', { emissive: '#38bdf8', emissiveIntensity: 1 }), 0, 0.9, 0); podRing.rotation.x = Math.PI / 2; g.add(podRing);
  } else { // pad
    const m = mesh(new THREE.CylinderGeometry(2.2, 2.4, 0.2, 16), mat('#475569', { emissive: '#22c55e', emissiveIntensity: 0.5 }), 0, 0.1, 0); g.add(m);
    const padRing = mesh(new THREE.TorusGeometry(2.0, 0.08, 5, 24), mat('#4ade80', { emissive: '#4ade80', emissiveIntensity: 1 }), 0, 0.3, 0); padRing.rotation.x = Math.PI / 2; g.add(padRing);
    g.add(mesh(new THREE.CylinderGeometry(0.1, 0.1, 6, 5), mat('#4ade80', { emissive: '#4ade80', emissiveIntensity: 1, transparent: true, opacity: 0.45 }), 0, 3, 0));
  }
  return g;
}

function buildTerrain(biome, scene) {
  const ground = mesh(new THREE.PlaneGeometry(ARENA * 2 + 30, ARENA * 2 + 30, 28, 28), mat(biome.g1), 0, 0, 0);
  ground.rotation.x = -Math.PI / 2; ground.castShadow = false;
  const pos = ground.geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, (Math.sin(i * 12.9898) * 43758.5453 % 1) * 0.18);
  ground.geometry.computeVertexNormals();
  scene.add(ground);
  // craters
  for (let i = 0; i < 14; i++) {
    const r = rnd(1.5, 3.8), x = rnd(-ARENA, ARENA), z = rnd(-ARENA, ARENA);
    const c = mesh(new THREE.CylinderGeometry(r, r * 0.8, 0.12, 12), mat(biome.g2), x, 0.04, z); c.castShadow = false; scene.add(c);
    const rim = mesh(new THREE.TorusGeometry(r, 0.18, 4, 14), mat(biome.rim, { roughness: 1 }), x, 0.1, z); rim.rotation.x = Math.PI / 2; scene.add(rim);
  }
  // perimeter cliffs
  for (let i = 0; i < 60; i++) {
    const a = i / 60 * Math.PI * 2, d = ARENA + 3 + rnd(0, 4);
    const h = rnd(2, 6), w = rnd(2.2, 4);
    const cl = mesh(new THREE.ConeGeometry(w, h, 5), mat(new THREE.Color(biome.g2).offsetHSL(0, 0, rnd(-0.05, 0.05))), Math.cos(a) * d * 1.0, h / 2, Math.sin(a) * d);
    cl.rotation.y = rnd(0, 6); scene.add(cl);
  }
  // glowing alien spires
  for (let i = 0; i < 6; i++) {
    const a = rnd(0, Math.PI * 2), d = rnd(14, ARENA - 4);
    const sp = new THREE.Group();
    sp.add(mesh(new THREE.ConeGeometry(0.6, 4, 5), mat('#312e81', { emissive: '#5eead4', emissiveIntensity: 0.6 }), 0, 2, 0));
    sp.add(mesh(new THREE.OctahedronGeometry(0.35, 0), mat('#5eead4', { emissive: '#5eead4', emissiveIntensity: 1.2 }), 0, 4.4, 0));
    sp.position.set(Math.cos(a) * d, 0, Math.sin(a) * d); sp.userData.spire = true; scene.add(sp);
  }
  // crashed Aegis-9 debris
  const deb = new THREE.Group();
  const hull = mesh(new THREE.BoxGeometry(4, 0.8, 1.6), mat('#94a3b8'), 0, 0.5, 0); hull.rotation.z = 0.2; deb.add(hull);
  const wing = mesh(new THREE.BoxGeometry(1.4, 0.4, 3), mat('#64748b'), 1.6, 0.3, 1); wing.rotation.y = 0.5; deb.add(wing);
  const eng = mesh(new THREE.CylinderGeometry(0.6, 0.6, 2.2, 7), mat('#cbd5e1'), -1.8, 0.6, -0.8); eng.rotation.z = Math.PI / 2.3; deb.add(eng);
  deb.add(mesh(new THREE.BoxGeometry(0.2, 1.2, 0.2), mat('#ef4444', { emissive: '#ef4444', emissiveIntensity: 0.9 }), 0.4, 1.1, 0.2));
  deb.position.set(-ARENA * 0.55, 0, ARENA * 0.35); scene.add(deb);
  // laser fences (glowing posts + beam) around the extraction side
  for (let i = 0; i < 6; i++) {
    const x = 12 + i * 3.2, z = -ARENA + 6;
    scene.add(mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.6, 5), mat('#334155'), x, 0.8, z));
    if (i < 5) { const b = mesh(new THREE.BoxGeometry(3.2, 0.05, 0.05), mat('#f43f5e', { emissive: '#f43f5e', emissiveIntensity: 1.4 }), x + 1.6, 1.3, z); b.castShadow = false; scene.add(b); }
  }
}

// ---------------------------------------------------------------------------
// DOM overlay: floating text & input
// ---------------------------------------------------------------------------
function floatText(text, wx, wy, wz, color = '#fff') {
  const el = document.createElement('div');
  el.className = 'exp-float'; el.textContent = text; el.style.color = color;
  $('expedition-root').appendChild(el);
  X.floats.push({ el, x: wx, y: wy, z: wz, t: 0 });
}
function project(x, y, z) {
  const v = new THREE.Vector3(x, y, z).project(X.camera);
  return { x: (v.x * 0.5 + 0.5) * X.w, y: (-v.y * 0.5 + 0.5) * X.h };
}

function bindInput() {
  const root = $('expedition-root'), stick = $('exp-stick'), knob = $('exp-knob');
  const keys = X.keys;
  const kd = e => { const k = e.key.toLowerCase(); if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { keys.add(k); e.preventDefault(); } };
  const ku = e => keys.delete(e.key.toLowerCase());
  const blur = () => keys.clear();
  let ptr = null, ox = 0, oy = 0;
  const pd = e => {
    if (e.target.closest && e.target.closest('button')) return;
    ptr = e.pointerId; ox = e.clientX; oy = e.clientY;
    stick.style.display = 'block'; stick.style.left = ox + 'px'; stick.style.top = oy + 'px';
    knob.style.transform = 'translate(0,0)';
    try { root.setPointerCapture(ptr); } catch (_) { /* synthetic pointer */ }
  };
  const pm = e => {
    if (e.pointerId !== ptr) return;
    let dx = e.clientX - ox, dy = e.clientY - oy; const d = Math.hypot(dx, dy), max = 45;
    if (d > max) { dx = dx / d * max; dy = dy / d * max; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    X.stick.x = dx / max; X.stick.y = dy / max;
  };
  const pu = e => {
    if (e.pointerId !== ptr) return;
    ptr = null; X.stick.x = 0; X.stick.y = 0; stick.style.display = 'none';
  };
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku); window.addEventListener('blur', blur);
  root.addEventListener('pointerdown', pd); root.addEventListener('pointermove', pm);
  root.addEventListener('pointerup', pu); root.addEventListener('pointercancel', pu);
  const rs = () => resize();
  window.addEventListener('resize', rs);
  X.unbind = () => {
    window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); window.removeEventListener('blur', blur);
    root.removeEventListener('pointerdown', pd); root.removeEventListener('pointermove', pm);
    root.removeEventListener('pointerup', pu); root.removeEventListener('pointercancel', pu);
    window.removeEventListener('resize', rs); stick.style.display = 'none';
  };
}

function resize() {
  if (!X) return;
  X.w = window.innerWidth; X.h = window.innerHeight;
  X.renderer.setSize(X.w, X.h, false);
  X.camera.aspect = X.w / X.h; X.camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------------------
// Start / end
// ---------------------------------------------------------------------------
export async function startExpedition(biomeId = 'lunar') {
  if (X || session.mode !== 'city') return false;
  const biome = BIOMES.find(b => b.id === biomeId) || BIOMES[0];
  if (!biomeUnlocked(biome)) { notify('🔒 Conquer ' + biome.name + ' in the Galactic Atlas first.', 'var(--red)'); return false; }
  session.mode = 'expedition'; // pause the city immediately (also blocks double launches)
  try {
    if (!THREE) THREE = await import('three');
  } catch (e) {
    session.mode = 'city';
    notify('⚠️ 3D engine could not be downloaded (offline?). The 2D city is unaffected.', 'var(--red)');
    return false;
  }
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    session.mode = 'city';
    notify('⚠️ WebGL is unavailable on this device.', 'var(--red)');
    return false;
  }
  await loadModelManifest();
  if (session.mode !== 'expedition') { renderer.dispose(); return false; }

  const lvl = clamp(state.hero.suitLvl || 1, 1, 5), suit = HERO_SUIT[lvl];
  const wrap = $('exp-canvas-wrap'); wrap.innerHTML = '';
  wrap.appendChild(renderer.domElement);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // r188: PCFSoftShadowMap was removed
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(biome.sky);
  scene.fog = new THREE.Fog(biome.fog, 40, 95);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 200);
  const sun = new THREE.DirectionalLight(biome.sun, 2.4);
  sun.position.set(18, 30, 12); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 90 });
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(biome.rim, biome.g2, 0.9));
  buildTerrain(biome, scene);

  const tierMult = 1 + 0.18 * (biome.tier - 1) + 0.2 * (lvl - 1);
  const heroMesh = buildHero(suit, lvl);
  let usingGlb = false;
  if (models.hero) { const gm = cloneModel(models.hero); heroMesh.clear(); heroMesh.add(gm); usingGlb = true; }
  scene.add(heroMesh);
  const ring = mesh(new THREE.RingGeometry(suit.range * 0.9 - 0.08, suit.range * 0.9, 48), new THREE.MeshBasicMaterial({ color: suit.color, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; ring.castShadow = false; ring.receiveShadow = false; scene.add(ring);
  const arrow = mesh(new THREE.ConeGeometry(0.28, 0.8, 4), new THREE.MeshBasicMaterial({ color: '#facc15' }), 0, 2.6, 0);
  arrow.castShadow = false; scene.add(arrow);

  X = {
    biome, lvl, suit, renderer, scene, camera, sun, heroMesh, ring, arrow, tierMult, usingGlb,
    hero: { pos: new THREE.Vector3(0, 0, 0), hp: suit.hp, maxHp: suit.hp, face: 0, atkT: 0, hitT: 0, mesh: heroMesh, flashT: 0 },
    nodes: [], enemies: [], orbs: [], parts: [], floats: [], props: [],
    keys: new Set(), stick: { x: 0, y: 0 },
    loot: { reg: 0, hel: 0, xeno: 0 }, stage: 0, kills: 0, shake: 0, wardenSpawned: false,
    t: 0, last: performance.now(), raf: 0, frames: 0, w: 1, h: 1, ended: false, swing: null
  };
  X.hero.mats = trackMats(heroMesh);

  // Resource nodes
  const spawnNode = (kind, hp, y) => {
    const n = { kind, hp, maxHp: hp, alive: true, respawn: 0, flashT: 0, pos: new THREE.Vector3(rnd(-ARENA + 4, ARENA - 4), 0, rnd(-ARENA + 4, ARENA - 4)) };
    if (n.pos.length() < 5) n.pos.x += 7;
    const prop = models.props && models.props[{ reg: 'regolith', hel: 'helium', xeno: 'xeno' }[kind]];
    n.mesh = prop ? cloneModel(prop) : buildNode(kind, biome);
    n.mesh.position.copy(n.pos); n.mesh.rotation.y = rnd(0, 6); scene.add(n.mesh);
    n.ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.1, 24, 1, 0, 0.01), new THREE.MeshBasicMaterial({ color: '#5eead4', side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
    n.ringMesh.rotation.x = -Math.PI / 2; n.ringMesh.position.set(n.pos.x, 0.08, n.pos.z); n.ringMesh.visible = false; scene.add(n.ringMesh);
    X.nodes.push(n);
  };
  for (let i = 0; i < 9; i++) spawnNode('reg', 40);
  for (let i = 0; i < 5; i++) spawnNode('hel', 55);
  for (let i = 0; i < 4; i++) spawnNode('xeno', 70);
  // Guarantee early harvest within reach of the start.
  X.nodes[0].pos.set(4, 0, 2); X.nodes[0].mesh.position.copy(X.nodes[0].pos); X.nodes[0].ringMesh.position.set(4, 0.08, 2);

  for (let i = 0; i < 6; i++) spawnEnemy(i % 3 === 2 ? 'stalker' : 'skitter');

  // Objective chain: crate → pod → warden → pad
  const place = (kind, x, z) => {
    const m = (models.props && models.props[kind]) ? cloneModel(models.props[kind]) : buildProp(kind);
    m.position.set(x, 0, z); scene.add(m); return { kind, pos: new THREE.Vector3(x, 0, z), mesh: m };
  };
  X.props = [place('crate', 14, 12), place('pod', -16, 14), null, place('pad', 22, -24)];
  X.props[2] = { kind: 'warden', pos: new THREE.Vector3(-10, 0, -20), mesh: null };
  X.props[3].mesh.visible = false;

  bindInput();
  resize();
  $('expedition-root').classList.add('open');
  $('exp-obj').textContent = '🎯 ' + OBJ_STAGES[0];
  updateCounters();
  X.last = performance.now();
  X.raf = requestAnimationFrame(loop);
  window.__lunar && (window.__lunar.expedition = expedition);
  notify('🪐 ARIA-7: Surface expedition started on ' + biome.name + '. Harvest nodes and stay alive, Commander.', 'var(--green)');
  return true;
}

function spawnEnemy(kind, boss = false) {
  const biome = X.biome, scale = X.tierMult;
  const spec = boss ? { hp: 420, spd: 2.0, dmg: 16, range: 2.2, rate: 1.0, r: 1.5 }
    : kind === 'skitter' ? { hp: 30, spd: 3.6, dmg: 5, range: 1.0, rate: 0.8, r: 0.6 }
      : { hp: 66, spd: 1.8, dmg: 9, range: 7.5, rate: 1.7, r: 0.7 };
  const e = Object.assign({ kind: boss ? 'warden' : kind, boss, alive: true, flashT: 0, atkT: rnd(0, 1), respawn: 0, pos: new THREE.Vector3() }, spec);
  e.hp = Math.round(spec.hp * scale); e.maxHp = e.hp; e.dmg = Math.round(spec.dmg * (1 + 0.1 * (biome.tier - 1)));
  const a = rnd(0, Math.PI * 2), d = boss ? 6 : rnd(14, ARENA - 5);
  if (boss) e.pos.set(X.props[2].pos.x, 0, X.props[2].pos.z);
  else e.pos.set(Math.cos(a) * d, 0, Math.sin(a) * d);
  const glb = models.enemies && models.enemies[e.kind];
  e.mesh = glb ? cloneModel(glb) : buildEnemy(e.kind);
  e.mesh.position.copy(e.pos); X.scene.add(e.mesh); X.enemies.push(e);
  return e;
}

// ---------------------------------------------------------------------------
// Game loop
// ---------------------------------------------------------------------------
function burst(x, y, z, color, n = 8, spd = 4) {
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), new THREE.MeshBasicMaterial({ color }));
    m.position.set(x, y, z); X.scene.add(m);
    const a = rnd(0, Math.PI * 2), u = rnd(0.4, 1);
    X.parts.push({ m, vx: Math.cos(a) * spd * u, vy: rnd(2, 5), vz: Math.sin(a) * spd * u, life: 0.55 });
  }
}
function addShake(v) { if (!(state.settings && state.settings.reducedMotion)) X.shake = Math.min(0.6, X.shake + v); }

function dropLoot(x, z, kind, amount) {
  X.loot[kind] += amount;
  const color = kind === 'reg' ? '#fbbf24' : kind === 'hel' ? '#22d3ee' : '#a78bfa';
  const n = Math.min(5, 1 + Math.floor(amount / 8));
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 4), new THREE.MeshBasicMaterial({ color }));
    m.position.set(x, 0.6, z); X.scene.add(m);
    X.orbs.push({ m, kind, t: 0, delay: i * 0.06, sx: x, sz: z, ox: rnd(-1.2, 1.2), oz: rnd(-1.2, 1.2) });
  }
  floatText('+' + amount + (kind === 'reg' ? ' ⛏️' : kind === 'hel' ? ' 🧪' : ' 💠'), x, 1.6, z, color);
  updateCounters(kind);
}

function updateCounters(bumpKind) {
  $('exp-reg').textContent = '⛏️ ' + X.loot.reg; $('exp-hel').textContent = '🧪 ' + X.loot.hel; $('exp-xeno').textContent = '💠 ' + X.loot.xeno;
  if (bumpKind) { const el = $('exp-' + bumpKind); el.classList.add('bump'); setTimeout(() => el && el.classList.remove('bump'), 140); }
}

function damageEnemy(e, dmg, fromX, fromZ) {
  e.hp -= dmg; flash(e); addShake(e.boss ? 0.12 : 0.05);
  floatText('-' + Math.round(dmg), e.pos.x, 2.4, e.pos.z, '#fef08a');
  burst(e.pos.x, 1, e.pos.z, '#c4b5fd', 5);
  const dx = e.pos.x - fromX, dz = e.pos.z - fromZ, d = Math.hypot(dx, dz) || 1;
  e.pos.x += dx / d * (e.boss ? 0.1 : 0.45); e.pos.z += dz / d * (e.boss ? 0.1 : 0.45);
  if (e.hp <= 0) {
    e.alive = false; X.kills++; X.scene.remove(e.mesh);
    burst(e.pos.x, 1, e.pos.z, '#5eead4', 14, 6); addShake(e.boss ? 0.5 : 0.1);
    const m = X.tierMult;
    if (e.boss) { dropLoot(e.pos.x, e.pos.z, 'xeno', Math.round(5 * m)); dropLoot(e.pos.x + 1, e.pos.z, 'reg', Math.round(120 * m)); dropLoot(e.pos.x, e.pos.z + 1, 'hel', Math.round(70 * m)); }
    else if (e.kind === 'stalker') { dropLoot(e.pos.x, e.pos.z, 'hel', Math.round(12 * m)); if (Math.random() < 0.35) dropLoot(e.pos.x, e.pos.z, 'xeno', 1); }
    else dropLoot(e.pos.x, e.pos.z, 'reg', Math.round(8 * m));
    if (!e.boss) e.respawn = 9;
  }
}

function damageNode(n, dmg) {
  n.hp -= dmg; flash(n); burst(n.pos.x, 0.8, n.pos.z, n.kind === 'reg' ? '#fbbf24' : n.kind === 'hel' ? '#22d3ee' : '#a78bfa', 4, 3);
  if (n.hp <= 0) {
    n.alive = false; n.respawn = 12; n.mesh.visible = false; n.ringMesh.visible = true; addShake(0.06);
    const m = X.tierMult;
    if (n.kind === 'reg') dropLoot(n.pos.x, n.pos.z, 'reg', Math.round(26 * m));
    else if (n.kind === 'hel') dropLoot(n.pos.x, n.pos.z, 'hel', Math.round(18 * m));
    else dropLoot(n.pos.x, n.pos.z, 'xeno', Math.max(1, Math.round(2 * m * 0.7)));
  }
}

function advanceStage() {
  X.stage++;
  const m = X.tierMult;
  if (X.stage === 1) { dropLoot(X.props[0].pos.x, X.props[0].pos.z, 'reg', Math.round(80 * m)); X.props[0].mesh.visible = false; notify('📦 Supply Crate secured!', 'var(--gem)'); }
  else if (X.stage === 2) { dropLoot(X.props[1].pos.x, X.props[1].pos.z, 'xeno', Math.round(3 * m)); X.props[1].mesh.visible = false; notify('🧑‍🚀 Colonist rescued — a Xylar Warden approaches!', 'var(--gem)'); X.warden = spawnEnemy('warden', true); X.wardenSpawned = true; }
  else if (X.stage === 3) { X.props[3].mesh.visible = true; notify('🛰️ Warden down. Extraction Pad online!', 'var(--green)'); }
  else if (X.stage === 4) { endExpedition(true); return; }
  $('exp-obj').textContent = '🎯 ' + OBJ_STAGES[Math.min(X.stage, 3)];
}

function loop(now) {
  if (!X) return;
  X.raf = requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - X.last) / 1000); X.last = now; X.t += dt; X.frames++;
  const H = X.hero, suit = X.suit;

  // --- Movement
  let ix = 0, iz = 0; const k = X.keys;
  if (k.has('a') || k.has('arrowleft')) ix -= 1; if (k.has('d') || k.has('arrowright')) ix += 1;
  if (k.has('w') || k.has('arrowup')) iz -= 1; if (k.has('s') || k.has('arrowdown')) iz += 1;
  ix += X.stick.x; iz += X.stick.y;
  const il = Math.hypot(ix, iz);
  if (il > 0.05) {
    const s = Math.min(1, il), sp = 4.6 + suit.speed * 0.9;
    H.pos.x += ix / il * s * sp * dt; H.pos.z += iz / il * s * sp * dt;
    H.face = Math.atan2(ix, iz);
  }
  H.pos.x = clamp(H.pos.x, -ARENA, ARENA); H.pos.z = clamp(H.pos.z, -ARENA, ARENA);
  X.heroMesh.position.copy(H.pos);
  X.heroMesh.rotation.y += (Math.atan2(Math.sin(H.face - X.heroMesh.rotation.y), Math.cos(H.face - X.heroMesh.rotation.y))) * Math.min(1, dt * 12);
  X.heroMesh.position.y = il > 0.05 ? Math.abs(Math.sin(X.t * 12)) * 0.1 : 0;
  const halo = X.heroMesh.getObjectByName('halo'); if (halo) halo.rotation.z += dt * 2;
  X.ring.position.x = H.pos.x; X.ring.position.z = H.pos.z; X.ring.rotation.z += dt * 0.6;
  X.ring.material.opacity = 0.35 + 0.2 * Math.sin(X.t * 4);
  tickFlash(H, dt);

  // --- Auto-combat / harvest
  const reach = suit.range * 0.9;
  H.atkT -= dt;
  if (H.atkT <= 0) {
    let target = null, td = reach, isEnemy = false;
    X.enemies.forEach(e => { if (e.alive) { const d = Math.hypot(e.pos.x - H.pos.x, e.pos.z - H.pos.z); if (d < td) { td = d; target = e; isEnemy = true; } } });
    if (!target) X.nodes.forEach(n => { if (n.alive) { const d = Math.hypot(n.pos.x - H.pos.x, n.pos.z - H.pos.z); if (d < td) { td = d; target = n; } } });
    if (target) {
      H.atkT = suit.rate * 0.75;
      H.face = Math.atan2(target.pos.x - H.pos.x, target.pos.z - H.pos.z);
      const dmg = suit.dmg * (0.9 + Math.random() * 0.2) * 0.5 * (isEnemy ? 1 : 1.2);
      // visual: plasma flail arc (close) or pulse beam
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, Math.max(0.3, td)), new THREE.MeshBasicMaterial({ color: suit.color, transparent: true, opacity: 0.9 }));
      beam.position.set((H.pos.x + target.pos.x) / 2, 1.2, (H.pos.z + target.pos.z) / 2); beam.rotation.y = H.face; X.scene.add(beam);
      X.parts.push({ m: beam, vx: 0, vy: 0, vz: 0, life: 0.12, nograv: true });
      if (isEnemy) damageEnemy(target, dmg, H.pos.x, H.pos.z); else damageNode(target, dmg);
    }
  }

  // --- Enemies
  X.enemies.forEach(e => {
    if (!e.alive) {
      if (!e.boss && e.respawn > 0) { e.respawn -= dt; if (e.respawn <= 0) { e.alive = true; e.hp = e.maxHp; const a = rnd(0, Math.PI * 2); e.pos.set(clamp(H.pos.x + Math.cos(a) * 24, -ARENA, ARENA), 0, clamp(H.pos.z + Math.sin(a) * 24, -ARENA, ARENA)); X.scene.add(e.mesh); } }
      return;
    }
    const dx = H.pos.x - e.pos.x, dz = H.pos.z - e.pos.z, d = Math.hypot(dx, dz) || 1;
    const aggro = e.boss ? 40 : 16;
    if (d < aggro && d > e.range * 0.8) { e.pos.x += dx / d * e.spd * dt; e.pos.z += dz / d * e.spd * dt; }
    e.atkT -= dt;
    if (d <= e.range && e.atkT <= 0) {
      e.atkT = e.rate; H.hp -= e.dmg; flash(H); addShake(0.08);
      floatText('-' + e.dmg, H.pos.x, 2.6, H.pos.z, '#fca5a5');
      if (e.range > 3) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 4), new THREE.MeshBasicMaterial({ color: '#c084fc' })); b.position.set(e.pos.x, 1.2, e.pos.z); X.scene.add(b); X.parts.push({ m: b, vx: dx / d * 12, vy: 0, vz: dz / d * 12, life: Math.min(0.5, d / 12), nograv: true }); }
    }
    e.mesh.position.set(e.pos.x, e.kind === 'skitter' ? Math.abs(Math.sin(X.t * 14 + e.pos.x)) * 0.12 : 0, e.pos.z);
    e.mesh.rotation.y = Math.atan2(dx, dz);
    if (e.boss) e.mesh.rotation.y += Math.sin(X.t) * 0.2;
    tickFlash(e, dt);
  });
  if (H.hp <= 0) { notify('💀 Vance\'s suit failed — emergency recall, partial haul recovered.', 'var(--red)'); endExpedition(false, 0.5); return; }
  H.hp = Math.min(H.maxHp, H.hp + dt * 2);

  // --- Nodes (respawn timers)
  X.nodes.forEach(n => {
    if (n.alive) { tickFlash(n, dt); n.mesh.rotation.y += 0; return; }
    n.respawn -= dt;
    const frac = 1 - clamp(n.respawn / 12, 0, 1);
    if (frac > 0.01) { n.ringMesh.geometry.dispose(); n.ringMesh.geometry = new THREE.RingGeometry(0.9, 1.1, 24, 1, 0, Math.PI * 2 * frac); }
    if (n.respawn <= 0) { n.alive = true; n.hp = n.maxHp; n.mesh.visible = true; n.ringMesh.visible = false; burst(n.pos.x, 0.5, n.pos.z, '#5eead4', 6, 2); }
  });

  // --- Objectives
  const stageProp = X.props[Math.min(X.stage, 3)];
  let tgt = stageProp ? stageProp.pos : null;
  if (X.stage === 2 && X.warden && X.warden.alive) tgt = X.warden.pos;
  if (X.stage === 2 && X.warden && !X.warden.alive) advanceStage();
  else if (X.stage !== 2 && stageProp && Math.hypot(stageProp.pos.x - H.pos.x, stageProp.pos.z - H.pos.z) < (X.stage === 3 ? 2.3 : 1.8)) advanceStage();
  if (!X) return;
  if (tgt) {
    const a = Math.atan2(tgt.x - H.pos.x, tgt.z - H.pos.z) + X.t * 0.0;
    X.arrow.visible = true;
    X.arrow.position.set(H.pos.x + Math.sin(a) * 2.4, 2.6 + Math.sin(X.t * 5) * 0.15, H.pos.z + Math.cos(a) * 2.4);
    X.arrow.rotation.set(Math.PI / 2, 0, 0); X.arrow.rotation.order = 'YXZ'; X.arrow.rotation.y = a;
  } else X.arrow.visible = false;
  X.props.forEach(p => { if (p && p.mesh && p.mesh.visible) p.mesh.rotation.y += dt * 0.8; });

  // --- Loot orbs (magnetic arcs into the hero → HUD counters)
  for (let i = X.orbs.length - 1; i >= 0; i--) {
    const o = X.orbs[i]; o.delay -= dt; if (o.delay > 0) continue; o.t += dt;
    const p = clamp(o.t / 0.7, 0, 1), e = p * p;
    o.m.position.set(o.sx + o.ox * (1 - e) + (H.pos.x - o.sx) * e, 0.6 + Math.sin(p * Math.PI) * 1.8 + 0.8 * e, o.sz + o.oz * (1 - e) + (H.pos.z - o.sz) * e);
    if (p >= 1) { X.scene.remove(o.m); o.m.geometry.dispose(); o.m.material.dispose(); X.orbs.splice(i, 1); updateCounters(o.kind); }
  }
  // --- Particles
  for (let i = X.parts.length - 1; i >= 0; i--) {
    const p = X.parts[i]; p.life -= dt;
    p.m.position.x += p.vx * dt; p.m.position.z += p.vz * dt;
    if (!p.nograv) { p.vy -= 14 * dt; p.m.position.y += p.vy * dt; }
    if (p.life <= 0) { X.scene.remove(p.m); p.m.geometry.dispose(); p.m.material.dispose(); X.parts.splice(i, 1); }
  }

  // --- Camera (steep 3/4 overhead) + shake
  X.shake = Math.max(0, X.shake - dt * 1.6);
  const sx = (Math.random() - 0.5) * X.shake, sz = (Math.random() - 0.5) * X.shake;
  X.camera.position.set(H.pos.x + sx, 17, H.pos.z + 12 + sz);
  X.camera.lookAt(H.pos.x, 0, H.pos.z + 0.5);
  X.sun.position.set(H.pos.x + 18, 30, H.pos.z + 12); X.sun.target.position.copy(H.pos);
  X.scene.traverse && 0;

  X.renderer.render(X.scene, X.camera);

  // --- Floating text projection
  for (let i = X.floats.length - 1; i >= 0; i--) {
    const f = X.floats[i]; f.t += dt;
    const s = project(f.x, f.y + f.t * 1.4, f.z);
    f.el.style.left = s.x + 'px'; f.el.style.top = s.y + 'px'; f.el.style.opacity = String(clamp(1.3 - f.t * 1.1, 0, 1));
    if (f.t > 1.2) { f.el.remove(); X.floats.splice(i, 1); }
  }
  // --- HUD
  $('exp-hp').style.width = (H.hp / H.maxHp * 100) + '%';
  $('exp-hptxt').textContent = Math.max(0, Math.round(H.hp)) + ' / ' + H.maxHp;
  drawMinimap(tgt);
}

function drawMinimap(tgt) {
  const c = $('exp-minimap'), g = c.getContext('2d'), S = c.width, R = S / 2;
  g.clearRect(0, 0, S, S);
  g.save(); g.beginPath(); g.arc(R, R, R - 2, 0, Math.PI * 2); g.clip();
  g.fillStyle = 'rgba(8,12,24,0.85)'; g.fillRect(0, 0, S, S);
  const sc = (R - 8) / ARENA, H = X.hero.pos;
  const P = (p, col, r) => { g.fillStyle = col; g.beginPath(); g.arc(R + (p.x - H.x) * sc * 0.9, R + (p.z - H.z) * sc * 0.9, r, 0, 7); g.fill(); };
  X.nodes.forEach(n => n.alive && P(n.pos, n.kind === 'reg' ? '#fbbf24' : n.kind === 'hel' ? '#22d3ee' : '#a78bfa', 5));
  X.enemies.forEach(e => e.alive && P(e.pos, e.boss ? '#f43f5e' : '#c026d3', e.boss ? 9 : 6));
  if (tgt) { g.strokeStyle = '#facc15'; g.lineWidth = 3; g.beginPath(); g.arc(R + (tgt.x - H.x) * sc * 0.9, R + (tgt.z - H.z) * sc * 0.9, 9, 0, 7); g.stroke(); }
  g.fillStyle = '#5eead4'; g.beginPath(); g.arc(R, R, 8, 0, 7); g.fill();
  g.restore();
}

function endExpedition(completed, mult = 1) {
  if (!X || X.ended) return null;
  X.ended = true;
  cancelAnimationFrame(X.raf);
  const loot = { reg: Math.floor(X.loot.reg * mult), hel: Math.floor(X.loot.hel * mult), xeno: Math.floor(X.loot.xeno * mult) };
  const bonus = completed ? { reg: Math.round(60 * X.tierMult), hel: Math.round(30 * X.tierMult), xeno: 2 } : { reg: 0, hel: 0, xeno: 0 };
  const total = { reg: loot.reg + bonus.reg, hel: loot.hel + bonus.hel, xeno: loot.xeno + bonus.xeno };
  const added = addResources(total) || {};
  addXP(Math.round(10 + X.kills * 3 + (completed ? 40 : 0)));
  X.unbind && X.unbind();
  X.floats.forEach(f => f.el.remove());
  X.scene.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
  });
  X.renderer.dispose();
  if (X.renderer.forceContextLoss) X.renderer.forceContextLoss();
  $('exp-canvas-wrap').innerHTML = '';
  $('expedition-root').classList.remove('open');
  const biome = X.biome, kills = X.kills;
  X = null;
  session.mode = 'city';
  saveGame(true);
  emit('changed');
  try { if (cloud.user) syncNow(); } catch (e) { /* guest */ }
  const a = (added.reg || 0), h = (added.hel || 0), x = (added.xeno || 0);
  notify(`🛰️ ARIA-7 debrief: ${completed ? 'Mission complete' : 'Expedition ended'} on ${biome.name} — ${kills} Xylar down. Banked ⛏️${a} 🧪${h} 💠${x}.`, 'var(--green)');
  return { added, total };
}

export function initExpedition() {
  const b = $('exp-exit'); if (b) b.onclick = () => endExpedition(false);
  window.__lunar && (window.__lunar.expedition = expedition);
}
