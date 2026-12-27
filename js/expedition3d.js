/* ============================================================================
   expedition3d.js — "3D Surface Expedition" arcade mode (Three.js r188).
   - 60 FPS optimized: 1 HemisphereLight + 1 DirectionalLight (zero PointLights),
     contact-shadow planes, shared geometries/materials, frozen static matrices,
     and Fast/High quality toggle persisted in localStorage.
   - Real CC0 KayKit Space Base Bits (.gltf) loaded asynchronously via
     GLTFLoader from assets/models/manifest.json with bounding-box grounding
     and instant procedural fallbacks (zero 404 spam).
   ============================================================================ */
import { HERO_SUIT } from './config.js';
import { state, session, addResources, addXP, saveGame, emit, notify } from './state.js';
import { cloud, syncNow } from './cloudSave.js';

const $ = id => document.getElementById(id);
const QUAL_KEY = 'lunar_exp_quality';

export const BIOMES = [
  { id: 'lunar', planetId: null, name: 'The Moon', tier: 1, sky: '#0c1222', fog: '#141c30', g1: '#566076', g2: '#3f485c', rim: '#cbd5e1', path: '#8692aa', sun: '#fff8ec', orb: 'radial-gradient(circle at 30% 30%, #94a3b8, #1e293b)' },
  { id: 'mars', planetId: 'mars', name: 'Mars', tier: 2, sky: '#2e1214', fog: '#4a1d20', g1: '#9b4432', g2: '#742e21', rim: '#fda4af', path: '#c97254', sun: '#ffe4cc', orb: 'radial-gradient(circle at 30% 30%, #fb7185, #881337)' },
  { id: 'europa', planetId: 'europa', name: 'Europa', tier: 3, sky: '#072233', fog: '#0e3a56', g1: '#5596b8', g2: '#3a7496', rim: '#bae6fd', path: '#8ecae6', sun: '#e8f8ff', orb: 'radial-gradient(circle at 30% 30%, #67e8f9, #155e75)' },
  { id: 'titan', planetId: 'titan', name: 'Titan', tier: 4, sky: '#2c1e08', fog: '#4d3612', g1: '#987528', g2: '#72561a', rim: '#fef08a', path: '#c9a64c', sun: '#fff0bd', orb: 'radial-gradient(circle at 30% 30%, #fde047, #92400e)' },
  { id: 'kepler', planetId: 'kepler', name: 'Kepler-186f', tier: 5, sky: '#05241d', fog: '#0c4033', g1: '#268a68', g2: '#1a684e', rim: '#5eead4', path: '#50b592', sun: '#dcffe9', orb: 'radial-gradient(circle at 30% 30%, #34d399, #064e3b)' }
];

export function biomeUnlocked(b) {
  if (!b.planetId) return true;
  const p = state.planets && state.planets[b.planetId];
  return !!(p && p.stars >= 1);
}

const ARENA = 34;
const OBJ_STAGES = ['Reach the Supply Crate', 'Rescue the Colonist Pod', 'Defeat the Xylar Warden', 'Reach the Extraction Pad'];

let THREE = null, GLTFLoaderCls = null;
let modelLoadPromise = null;
let models = { hero: null, enemies: {}, props: {} };
let X = null;

function getQuality() {
  try { return localStorage.getItem(QUAL_KEY) === 'high' ? 'high' : 'fast'; } catch (_) { return 'fast'; }
}
function setQuality(q) {
  try { localStorage.setItem(QUAL_KEY, q); } catch (_) {}
  updateQualityBtn(q);
  if (X) applyQuality(q);
}
function updateQualityBtn(q = getQuality()) {
  const b = $('exp-quality'); if (!b) return;
  b.textContent = q === 'high' ? '✨ High' : '⚡ Fast';
  b.classList.toggle('high', q === 'high');
}
function applyQuality(q) {
  if (!X) return;
  const high = q === 'high';
  X.quality = q;
  X.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 1.5 : 1.25));
  X.renderer.shadowMap.enabled = high;
  if (X.sun) X.sun.castShadow = high;
  X.renderer.shadowMap.needsUpdate = high;
  resize();
}

export const expedition = {
  get active() { return !!X; },
  get status() {
    if (!X) return null;
    return {
      stage: X.stage,
      hero: { x: X.hero.pos.x, z: X.hero.pos.z, hp: X.hero.hp, max: X.hero.maxHp },
      collected: { ...X.loot },
      nodes: X.nodes.length,
      enemies: X.enemies.filter(e => e.hp > 0).length,
      biome: X.biome.id,
      frames: X.frames,
      quality: X.quality,
      loadedModels: Object.keys(models.props).length
    };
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
// Async CC0 glTF / GLB model loader (normalized bounding-box + min.y = 0)
// ---------------------------------------------------------------------------
function normalizeModel(rawScene, entry) {
  const root = new THREE.Group();
  rawScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rawScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const scale = entry.size ? (entry.size / maxDim) : (entry.scale || 1);
  rawScene.scale.setScalar(scale);
  rawScene.position.set(-center.x * scale, -box.min.y * scale + (entry.y || 0), -center.z * scale);
  rawScene.traverse(o => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  root.add(rawScene);
  root.userData.isSharedTemplate = true;
  return root;
}

function loadModelManifest(onReady) {
  if (modelLoadPromise) {
    if (onReady) modelLoadPromise.then(onReady);
    return modelLoadPromise;
  }
  modelLoadPromise = (async () => {
    let m = null;
    try {
      const r = await fetch('assets/models/manifest.json', { cache: 'no-cache' });
      if (r.ok) m = await r.json();
    } catch (_) { return; }
    if (!m) return;
    const clean = p => String(p).replace(/^\/+/, '').replace(/^assets\/models\//, '');
    const entries = [];
    if (m.hero) entries.push(['hero', m.hero, models, 'hero']);
    Object.entries(m.enemies || {}).forEach(([k, p]) => p && entries.push([k, p, models.enemies, k]));
    Object.entries(m.props || {}).forEach(([k, p]) => p && entries.push([k, p, models.props, k]));
    if (!entries.length) return;
    try {
      if (!GLTFLoaderCls) GLTFLoaderCls = (await import('three/addons/loaders/GLTFLoader.js')).GLTFLoader;
    } catch (_) { return; }
    const loader = new GLTFLoaderCls();
    await Promise.all(entries.map(async ([, p, target, tk]) => {
      const cfg = typeof p === 'string' ? { file: p } : p;
      try {
        const g = await loader.loadAsync('assets/models/' + clean(cfg.file));
        target[tk] = normalizeModel(g.scene, cfg);
      } catch (_) { /* keep procedural fallback */ }
    }));
  })();
  if (onReady) modelLoadPromise.then(onReady);
  return modelLoadPromise;
}

function cloneModel(template, cloneMats = false, scaleMult = 1) {
  const s = template.clone(true);
  if (scaleMult !== 1) s.scale.setScalar(scaleMult);
  s.traverse(o => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      if (cloneMats && o.material) {
        o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
      }
      o.userData.sharedGeo = true;
      if (!cloneMats) o.userData.sharedMat = true;
    }
  });
  return s;
}

// ---------------------------------------------------------------------------
// Helpers & shared textures / contact shadows / additive glow sprites
// ---------------------------------------------------------------------------
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function freezeStatic(obj) {
  obj.updateMatrix();
  obj.matrixAutoUpdate = false;
  obj.traverse(c => { c.updateMatrix(); c.matrixAutoUpdate = false; });
  return obj;
}

function makeContactShadowTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(0,0,0,0.58)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.30)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

function makeGlowTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

function makeGroundTextures(biome) {
  const S = 512;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d');
  const bc = document.createElement('canvas'); bc.width = 256; bc.height = 256;
  const bg = bc.getContext('2d');

  g.fillStyle = biome.g1; g.fillRect(0, 0, S, S);
  bg.fillStyle = '#808080'; bg.fillRect(0, 0, 256, 256);

  // Seamless deterministic noise + pebbles
  let seed = biome.tier * 9187;
  const sr = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  // Soft mottled patches (wrapped seamlessly)
  for (let i = 0; i < 65; i++) {
    const x = sr() * S, y = sr() * S, r = 18 + sr() * 52;
    const col = sr() > 0.5 ? biome.g2 : biome.rim;
    const alpha = 0.08 + sr() * 0.12;
    for (let ox = -S; ox <= S; ox += S) {
      for (let oy = -S; oy <= S; oy += S) {
        if (x + ox + r < 0 || x + ox - r > S || y + oy + r < 0 || y + oy - r > S) continue;
        g.globalAlpha = alpha; g.fillStyle = col;
        g.beginPath(); g.arc(x + ox, y + oy, r, 0, Math.PI * 2); g.fill();
      }
    }
  }
  g.globalAlpha = 1;

  // Crisp micro-craters with dark interior + lit rim
  for (let i = 0; i < 26; i++) {
    const x = sr() * S, y = sr() * S, r = 8 + sr() * 22;
    for (let ox = -S; ox <= S; ox += S) {
      for (let oy = -S; oy <= S; oy += S) {
        const cx = x + ox, cy = y + oy;
        if (cx + r + 4 < 0 || cx - r - 4 > S || cy + r + 4 < 0 || cy - r - 4 > S) continue;
        g.fillStyle = 'rgba(0,0,0,0.24)'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
        g.strokeStyle = biome.rim; g.globalAlpha = 0.28; g.lineWidth = 2.2;
        g.beginPath(); g.arc(cx - 1.2, cy - 1.2, r + 0.8, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = 1;
        bg.fillStyle = '#525252'; bg.beginPath(); bg.arc(cx * 0.5, cy * 0.5, r * 0.5, 0, Math.PI * 2); bg.fill();
        bg.strokeStyle = '#b4b4b4'; bg.lineWidth = 1.5; bg.beginPath(); bg.arc(cx * 0.5, cy * 0.5, r * 0.5 + 0.6, 0, Math.PI * 2); bg.stroke();
      }
    }
  }

  // Fine regolith grain & pebbles
  for (let i = 0; i < 900; i++) {
    const x = sr() * S, y = sr() * S, r = 0.8 + sr() * 2.2;
    g.fillStyle = sr() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.18)';
    g.fillRect(x, y, r, r);
    if (i < 420) {
      bg.fillStyle = sr() > 0.5 ? '#9c9c9c' : '#646464';
      bg.fillRect(x * 0.5, y * 0.5, r * 0.6, r * 0.6);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(16, 16);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bump = new THREE.CanvasTexture(bc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(16, 16);
  return { map, bump };
}

function makeRoverPathTexture(biome, waypoints) {
  const S = 1024;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const g = c.getContext('2d');
  const span = ARENA * 2 + 12;
  const toUV = (wx, wz) => [(wx / span + 0.5) * S, (wz / span + 0.5) * S];

  const drawCurve = (pts, width, strokeStyle, dash = []) => {
    g.save();
    g.strokeStyle = strokeStyle;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.setLineDash(dash);
    g.beginPath();
    const [x0, y0] = toUV(pts[0][0], pts[0][1]);
    g.moveTo(x0, y0);
    for (let i = 1; i < pts.length - 1; i++) {
      const [xc, yc] = toUV(pts[i][0], pts[i][1]);
      const [xn, yn] = toUV(pts[i + 1][0], pts[i + 1][1]);
      g.quadraticCurveTo(xc, yc, (xc + xn) * 0.5, (yc + yn) * 0.5);
    }
    const [xl, yl] = toUV(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    g.lineTo(xl, yl);
    g.stroke();
    g.restore();
  };

  // Soft compacted dust road
  g.globalAlpha = 0.42; drawCurve(waypoints, 54, biome.path);
  g.globalAlpha = 0.28; drawCurve(waypoints, 34, '#e2e8f0');
  // Twin rover wheel ruts
  g.globalAlpha = 0.32;
  drawCurve(waypoints.map(([x, z]) => [x + 0.65, z - 0.55]), 6, '#0f172a', [10, 8]);
  drawCurve(waypoints.map(([x, z]) => [x - 0.65, z + 0.55]), 6, '#0f172a', [10, 8]);

  // Cleared pads around key waypoints
  waypoints.forEach(([wx, wz], idx) => {
    const [u, v] = toUV(wx, wz);
    g.globalAlpha = 0.34;
    g.fillStyle = biome.path;
    g.beginPath(); g.arc(u, v, idx === 0 || idx === waypoints.length - 1 ? 46 : 34, 0, Math.PI * 2); g.fill();
  });
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeContactShadow(radius) {
  const m = new THREE.Mesh(X.shared.shadowGeo, X.shared.shadowMat);
  m.rotation.x = -Math.PI / 2;
  m.scale.set(radius * 2, radius * 2, 1);
  m.position.y = 0.04;
  m.userData.sharedGeo = true;
  m.userData.sharedMat = true;
  return m;
}

function makeGlowSprite(color, scale = 1.6, opacity = 0.72) {
  const mat = new THREE.SpriteMaterial({
    map: X.shared.glowTex, color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const s = new THREE.Sprite(mat);
  s.scale.set(scale, scale, 1);
  return s;
}

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.78, metalness: 0.12, flatShading: true }, opts));
}
function mesh(geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
function trackMats(group) {
  const mats = [];
  group.traverse(o => {
    if (o.isMesh && o.material && o.material.emissive && !o.userData.sharedMat) {
      mats.push({ m: o.material, e: o.material.emissive.clone(), i: o.material.emissiveIntensity });
    }
  });
  return mats;
}
function flash(ent) {
  if (!ent.mats || !ent.mats.length) ent.mats = trackMats(ent.mesh);
  ent.flashT = 0.07;
  ent.mats.forEach(r => { r.m.emissive.set('#ffffff'); r.m.emissiveIntensity = 1.1; });
}
function tickFlash(ent, dt) {
  if (ent.flashT > 0) {
    ent.flashT -= dt;
    if (ent.flashT <= 0 && ent.mats) ent.mats.forEach(r => { r.m.emissive.copy(r.e); r.m.emissiveIntensity = r.i; });
  }
}

// ---------------------------------------------------------------------------
// Sculpted low-poly Commander Vance + animated limbs + spinning plasma-flail
// ---------------------------------------------------------------------------
function buildHero(suit, lvl) {
  const g = new THREE.Group();
  const trim = new THREE.Color(suit.color);
  const armor = mat('#f1f5f9', { roughness: 0.45, metalness: 0.35, emissive: '#000000' });
  const slate = mat('#1e293b', { roughness: 0.65, metalness: 0.25, emissive: '#000000' });
  const trimM = mat(trim, { roughness: 0.35, metalness: 0.4, emissive: trim, emissiveIntensity: 0.45 });
  const visorM = mat('#38bdf8', { roughness: 0.15, metalness: 0.6, emissive: '#38bdf8', emissiveIntensity: 1.25 });

  // Torso (chamfered hex chest + waist + chest reactor core)
  const body = new THREE.Group(); body.name = 'body';
  body.add(mesh(new THREE.CylinderGeometry(0.36, 0.27, 0.72, 6), armor, 0, 1.08, 0));
  body.add(mesh(new THREE.CylinderGeometry(0.39, 0.35, 0.22, 6), trimM, 0, 1.32, 0));
  body.add(mesh(new THREE.CylinderGeometry(0.26, 0.24, 0.2, 6), slate, 0, 0.68, 0));
  body.add(mesh(new THREE.OctahedronGeometry(0.11, 0), visorM, 0, 1.2, 0.32));

  // Rounded visor helmet + brow crest
  const head = new THREE.Group(); head.position.set(0, 1.72, 0);
  head.add(mesh(new THREE.SphereGeometry(0.32, 10, 8), armor, 0, 0, 0));
  const visor = mesh(new THREE.CylinderGeometry(0.29, 0.27, 0.16, 10, 1, false, -Math.PI * 0.38, Math.PI * 0.76), visorM, 0, 0.02, 0.07);
  head.add(visor);
  head.add(mesh(new THREE.BoxGeometry(0.1, 0.1, 0.36), trimM, 0, 0.28, -0.02));
  body.add(head);

  // Dual backpack thrusters + additive glow sprites
  body.add(mesh(new THREE.BoxGeometry(0.46, 0.56, 0.22), slate, 0, 1.15, -0.32));
  [-0.14, 0.14].forEach(tx => {
    body.add(mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.38, 6), trimM, tx, 1.06, -0.44));
    const glow = makeGlowSprite(suit.color, 0.62, 0.8);
    glow.position.set(tx, 0.82, -0.45);
    body.add(glow);
  });

  // Shoulder pauldrons scaled with Exo-Suit level
  [-1, 1].forEach(side => {
    const pSize = 0.19 + 0.025 * lvl;
    const pauldron = mesh(new THREE.DodecahedronGeometry(pSize, 0), trimM, side * 0.46, 1.38, 0);
    pauldron.scale.set(1.1, 0.75, 1.2);
    body.add(pauldron);
  });

  // Articulated legs (pivoted at hip)
  const makeLeg = x => {
    const piv = new THREE.Group(); piv.position.set(x, 0.64, 0);
    piv.add(mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.42, 6), slate, 0, -0.22, 0));
    piv.add(mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.24, 6), armor, 0, -0.5, 0.04));
    return piv;
  };
  const legL = makeLeg(-0.17), legR = makeLeg(0.17);
  legL.name = 'legL'; legR.name = 'legR';
  g.add(legL, legR);

  // Articulated arms (pivoted at shoulder)
  const makeArm = x => {
    const piv = new THREE.Group(); piv.position.set(x, 1.34, 0);
    piv.add(mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.44, 6), armor, 0, -0.22, 0));
    piv.add(mesh(new THREE.SphereGeometry(0.09, 6, 5), trimM, 0, -0.46, 0.03));
    return piv;
  };
  const armL = makeArm(-0.46), armR = makeArm(0.46);
  armL.name = 'armL'; armR.name = 'armR';
  body.add(armL, armR);

  // High-tier Exo-Suit floating halo
  if (lvl >= 4) {
    const halo = mesh(new THREE.TorusGeometry(0.52, 0.04, 6, 16), mat('#5eead4', { emissive: '#5eead4', emissiveIntensity: 1.2 }), 0, 2.25, 0);
    halo.rotation.x = Math.PI / 2; halo.name = 'halo'; body.add(halo);
  }
  g.add(body);
  g.scale.setScalar(0.92 + 0.07 * lvl);
  return g;
}

function buildFlailFX(suit) {
  const reach = suit.range * 0.92;
  const g = new THREE.Group();
  // Translucent energy ribbon arc
  const ribbonMat = new THREE.MeshBasicMaterial({
    color: suit.color, transparent: true, opacity: 0.72,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false
  });
  const ribbon = new THREE.Mesh(new THREE.RingGeometry(reach * 0.45, reach * 0.98, 22, 1, -0.95, 1.9), ribbonMat);
  ribbon.rotation.x = -Math.PI / 2;
  ribbon.position.y = 1.05;
  g.add(ribbon);

  // Plasma tether + glowing flail orb at tip
  const tether = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, reach * 0.92), new THREE.MeshBasicMaterial({ color: '#e0f2fe', transparent: true, opacity: 0.85 }));
  tether.position.set(0, 1.08, reach * 0.46);
  g.add(tether);
  const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  head.position.set(0, 1.08, reach * 0.92);
  g.add(head);
  const glow = makeGlowSprite(suit.color, 1.4, 0.95);
  glow.position.set(0, 1.08, reach * 0.92);
  g.add(glow);

  g.visible = false;
  return g;
}

// ---------------------------------------------------------------------------
// Procedural fallbacks for nodes, enemies, props (zero PointLights!)
// ---------------------------------------------------------------------------
function buildNodeFallback(kind, biome) {
  const g = new THREE.Group();
  if (kind === 'reg') {
    const c = new THREE.Color(biome.g1).offsetHSL(0, 0, 0.1);
    for (let i = 0; i < 3; i++) g.add(mesh(new THREE.DodecahedronGeometry(rnd(0.45, 0.78), 0), mat(c, { emissive: '#000000' }), rnd(-0.45, 0.45), 0.42, rnd(-0.45, 0.45)));
    g.add(mesh(new THREE.OctahedronGeometry(0.24, 0), mat('#fbbf24', { emissive: '#f59e0b', emissiveIntensity: 0.95 }), 0.15, 0.9, 0.1));
  } else if (kind === 'hel') {
    g.add(mesh(new THREE.CylinderGeometry(0.85, 1.15, 0.35, 7), mat('#475569', { emissive: '#000000' }), 0, 0.18, 0));
    g.add(mesh(new THREE.ConeGeometry(0.52, 1.45, 6, 1, true), mat('#67e8f9', { emissive: '#22d3ee', emissiveIntensity: 1.0, transparent: true, opacity: 0.75, side: THREE.DoubleSide }), 0, 1.05, 0));
    const glow = makeGlowSprite('#22d3ee', 2.2, 0.6); glow.position.y = 1.1; g.add(glow);
  } else {
    const m = mat('#c084fc', { emissive: '#8b5cf6', emissiveIntensity: 1.1 });
    const c1 = mesh(new THREE.OctahedronGeometry(0.68, 0), m, 0, 1.05, 0); c1.scale.y = 1.8; g.add(c1);
    const c2 = mesh(new THREE.OctahedronGeometry(0.42, 0), m, 0.68, 0.55, 0.2); c2.scale.y = 1.5; g.add(c2);
    const c3 = mesh(new THREE.OctahedronGeometry(0.36, 0), m, -0.58, 0.48, -0.28); c3.scale.y = 1.4; g.add(c3);
    const glow = makeGlowSprite('#a78bfa', 2.8, 0.7); glow.position.y = 1.1; g.add(glow);
  }
  return g;
}

function buildEnemy(kind) {
  const g = new THREE.Group();
  if (kind === 'skitter') {
    const m = mat('#14b8a6', { emissive: '#0d9488', emissiveIntensity: 0.55 });
    const body = mesh(new THREE.OctahedronGeometry(0.42, 0), m, 0, 0.52, 0); body.scale.set(1, 0.7, 1.4); g.add(body);
    for (let i = 0; i < 4; i++) g.add(mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), mat('#0f766e', { emissive: '#000000' }), i < 2 ? -0.32 : 0.32, 0.25, i % 2 ? 0.25 : -0.25));
  } else if (kind === 'stalker') {
    const m = mat('#7c3aed', { emissive: '#6d28d9', emissiveIntensity: 0.6 });
    g.add(mesh(new THREE.ConeGeometry(0.5, 1.6, 6), m, 0, 0.9, 0));
    g.add(mesh(new THREE.IcosahedronGeometry(0.3, 0), mat('#5eead4', { emissive: '#5eead4', emissiveIntensity: 1.1 }), 0, 1.82, 0));
    g.add(mesh(new THREE.BoxGeometry(0.15, 0.15, 0.8), mat('#312e81', { emissive: '#000000' }), 0.4, 1.1, 0.4));
  } else {
    const m = mat('#4c1d95', { emissive: '#7c3aed', emissiveIntensity: 0.55 });
    g.add(mesh(new THREE.IcosahedronGeometry(1.15, 0), m, 0, 1.75, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.52, 1.05, 1.35, 6), m, 0, 0.68, 0));
    for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2;
      g.add(mesh(new THREE.ConeGeometry(0.22, 1.05, 5), mat('#5eead4', { emissive: '#2dd4bf', emissiveIntensity: 1.1 }), Math.cos(a) * 1.35, 2.45, Math.sin(a) * 1.35));
    }
    const crown = mesh(new THREE.TorusGeometry(1.55, 0.09, 6, 20), mat('#a78bfa', { emissive: '#a78bfa', emissiveIntensity: 1.2 }), 0, 2.95, 0);
    crown.rotation.x = Math.PI / 2; g.add(crown);
    const glow = makeGlowSprite('#a78bfa', 3.6, 0.65); glow.position.y = 2.0; g.add(glow);
  }
  return g;
}

function buildPropFallback(kind) {
  const g = new THREE.Group();
  if (kind === 'crate') {
    g.add(mesh(new THREE.BoxGeometry(1.15, 0.95, 1.15), mat('#f59e0b', { emissive: '#b45309', emissiveIntensity: 0.55 }), 0, 0.48, 0));
    g.add(mesh(new THREE.BoxGeometry(1.25, 0.12, 1.25), mat('#1e293b'), 0, 0.94, 0));
  } else if (kind === 'pod') {
    g.add(mesh(new THREE.SphereGeometry(0.95, 8, 6), mat('#e2e8f0', { emissive: '#38bdf8', emissiveIntensity: 0.45 }), 0, 0.95, 0));
    const podRing = mesh(new THREE.TorusGeometry(1.0, 0.07, 5, 14), mat('#38bdf8', { emissive: '#38bdf8', emissiveIntensity: 1.1 }), 0, 0.95, 0);
    podRing.rotation.x = Math.PI / 2; g.add(podRing);
  } else {
    g.add(mesh(new THREE.CylinderGeometry(2.3, 2.5, 0.22, 16), mat('#475569', { emissive: '#22c55e', emissiveIntensity: 0.45 }), 0, 0.11, 0));
    const padRing = mesh(new THREE.TorusGeometry(2.1, 0.09, 5, 24), mat('#4ade80', { emissive: '#4ade80', emissiveIntensity: 1.2 }), 0, 0.32, 0);
    padRing.rotation.x = Math.PI / 2; g.add(padRing);
  }
  return g;
}

// ---------------------------------------------------------------------------
// Dense terrain + KayKit prop slots (instant fallback + hot-swap when loaded)
// ---------------------------------------------------------------------------
function addPropSlot(key, x, z, rotY, scaleMult, shadowR, fallbackFn, glowColor) {
  const holder = new THREE.Group();
  holder.position.set(x, 0, z);
  holder.rotation.y = rotY;
  const visual = new THREE.Group();
  holder.add(visual);
  if (models.props[key]) {
    visual.add(cloneModel(models.props[key], false, scaleMult));
  } else if (fallbackFn) {
    visual.add(fallbackFn());
  }
  if (shadowR > 0) holder.add(makeContactShadow(shadowR));
  if (glowColor) {
    const sp = makeGlowSprite(glowColor, 2.2, 0.65);
    sp.position.y = 2.6;
    holder.add(sp);
  }
  X.scene.add(holder);
  freezeStatic(holder);
  X.propSlots.push({ key, holder, visual, scaleMult, swapped: !!models.props[key] });
  return holder;
}

function swapLoadedModels() {
  if (!X) return;
  // Swap static world props
  X.propSlots.forEach(s => {
    if (s.swapped || !models.props[s.key]) return;
    s.visual.clear();
    s.visual.add(cloneModel(models.props[s.key], false, s.scaleMult));
    s.swapped = true;
    freezeStatic(s.holder);
  });
  // Swap objective props (crate, pod, pad)
  X.props.forEach(p => {
    if (!p || !p.visual || p.swapped || !models.props[p.kind]) return;
    p.visual.clear();
    p.visual.add(cloneModel(models.props[p.kind], false, 1));
    p.swapped = true;
  });
  // Swap Regolith & Helium resource nodes (with cloned materials for hit-flash)
  const mapKind = { reg: 'regolith', hel: 'helium' };
  X.nodes.forEach(n => {
    const mk = mapKind[n.kind];
    if (!mk || n.swapped || !models.props[mk]) return;
    n.visual.clear();
    n.visual.add(cloneModel(models.props[mk], true, n.kind === 'reg' ? 0.95 : 0.85));
    if (n.kind === 'hel') {
      const glow = makeGlowSprite('#22d3ee', 2.2, 0.6); glow.position.y = 1.6; n.visual.add(glow);
    }
    n.mats = trackMats(n.mesh);
    n.swapped = true;
  });
  // Swap optional custom hero / enemy overrides if user adds them to manifest.json
  if (models.hero && !X.hero.swapped) {
    X.heroMesh.clear();
    X.heroMesh.add(cloneModel(models.hero, true, 1));
    X.hero.mats = trackMats(X.heroMesh);
    X.hero.swapped = true;
  }
}

function buildTerrain(biome, scene) {
  const { map, bump } = makeGroundTextures(biome);
  const groundMat = new THREE.MeshStandardMaterial({
    map, bumpMap: bump, bumpScale: 0.16, roughness: 0.92, metalness: 0.04
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(ARENA * 2 + 54, ARENA * 2 + 54, 1, 1), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(freezeStatic(ground));

  // Winding rover-track paths connecting Spawn -> Crate -> Pod -> Warden -> Extraction Pad
  const waypoints = [[0, 0], [8, 7], [14, 12], [2, 16], [-16, 14], [-18, -3], [-10, -20], [7, -23], [22, -24]];
  const pathTex = makeRoverPathTexture(biome, waypoints);
  const pathMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(ARENA * 2 + 12, ARENA * 2 + 12),
    new THREE.MeshBasicMaterial({ map: pathTex, transparent: true, depthWrite: false })
  );
  pathMesh.rotation.x = -Math.PI / 2;
  pathMesh.position.y = 0.03;
  scene.add(freezeStatic(pathMesh));

  // Dense perimeter framing: KayKit cliffs, mining ridges, and boulders so there's never an empty void
  const cliffFallback = (h, w) => {
    const m = mesh(new THREE.ConeGeometry(w, h, 5), mat(biome.g2), 0, h * 0.5, 0);
    return m;
  };
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const d = ARENA + 3.2 + (i % 3) * 1.4;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const key = i % 3 === 0 ? 'cliff' : (i % 3 === 1 ? 'ridge' : 'rockB');
    addPropSlot(key, x, z, a + rnd(-0.4, 0.4), rnd(0.95, 1.35), 2.4, () => cliffFallback(rnd(2.6, 5.2), rnd(2.2, 3.6)));
  }
  // Outer ring of tall silhouettes beyond perimeter
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 + 0.13;
    const d = ARENA + 10.5 + (i % 2) * 3;
    addPropSlot(i % 2 ? 'cliff' : 'rockB', Math.cos(a) * d, Math.sin(a) * d, a, rnd(1.3, 1.8), 0, () => cliffFallback(rnd(4.5, 7.2), rnd(3.5, 5.2)));
  }

  // Modular colony structures, tunnels, solar arrays, cargo stacks, glowing pylons & antenna clusters
  const colonyLayout = [
    ['baseA', -8, -4, 0.3, 1.0, 2.6, null],
    ['tunnel', -3.6, -4.8, 0.3, 0.9, 1.8, null],
    ['solar', -11.5, -1.5, 0.6, 1.0, 1.4, null],
    ['pylon', -5.2, -1.2, 0.2, 1.0, 0.9, '#38bdf8'],
    ['cargoStack', 5.5, -5.5, 0.8, 1.0, 1.4, null],
    ['containers', 8.5, -6.2, -0.4, 1.0, 1.5, null],
    ['baseB', 18, 4, -0.8, 1.0, 2.6, null],
    ['antenna', 21.5, 1.5, 0.4, 1.0, 1.6, '#5eead4'],
    ['pylon', 15.5, 7.5, 0, 1.0, 0.9, '#fbbf24'],
    ['baseA', -22, 20, 1.2, 0.95, 2.5, null],
    ['solar', -19, 23, 1.1, 1.0, 1.4, null],
    ['pylon', -13, 12, 0, 1.0, 0.9, '#38bdf8'],
    ['containers', -14, -14, 0.5, 1.05, 1.5, null],
    ['antenna', -17, -23, 0.9, 1.05, 1.6, '#a78bfa'],
    ['baseB', 14, -27, -0.3, 1.0, 2.6, null],
    ['pylon', 19, -20, 0, 1.0, 0.9, '#4ade80'],
    ['cargoStack', 26, -18, 0.4, 1.0, 1.4, null],
    ['solar', 25, -26, -0.6, 1.0, 1.4, null]
  ];
  const boxFallback = () => mesh(new THREE.BoxGeometry(2.2, 1.5, 2.2), mat('#64748b'), 0, 0.75, 0);
  colonyLayout.forEach(([key, x, z, rot, sc, sr, glow]) => addPropSlot(key, x, z, rot, sc, sr, boxFallback, glow));

  // Interior boulders & glowing alien spires
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.2, d = rnd(11, ARENA - 5);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (Math.hypot(x, z) < 7) continue;
    addPropSlot(i % 2 ? 'rockA' : 'rocksB', x, z, rnd(0, 6.28), rnd(0.75, 1.15), 1.3, () => mesh(new THREE.DodecahedronGeometry(0.9, 0), mat(biome.g2), 0, 0.6, 0));
  }
  const spireMat = mat('#312e81', { emissive: '#5eead4', emissiveIntensity: 0.65 });
  const spireTipMat = mat('#5eead4', { emissive: '#5eead4', emissiveIntensity: 1.25 });
  const spireGeo = new THREE.ConeGeometry(0.55, 3.8, 5);
  const spireTipGeo = new THREE.OctahedronGeometry(0.34, 0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.5, d = rnd(15, ARENA - 6);
    const sp = new THREE.Group();
    sp.add(mesh(spireGeo, spireMat, 0, 1.9, 0));
    sp.add(mesh(spireTipGeo, spireTipMat, 0, 4.2, 0));
    sp.add(makeContactShadow(1.1));
    const glow = makeGlowSprite('#5eead4', 2.4, 0.75); glow.position.y = 4.2; sp.add(glow);
    sp.position.set(Math.cos(a) * d, 0, Math.sin(a) * d);
    scene.add(freezeStatic(sp));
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
  X.tmpV.set(x, y, z).project(X.camera);
  return { x: (X.tmpV.x * 0.5 + 0.5) * X.w, y: (-X.tmpV.y * 0.5 + 0.5) * X.h };
}

function bindInput() {
  const root = $('expedition-root'), stick = $('exp-stick'), knob = $('exp-knob');
  const keys = X.keys;
  const kd = e => {
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { keys.add(k); e.preventDefault(); }
  };
  const ku = e => keys.delete(e.key.toLowerCase());
  const blur = () => keys.clear();
  let ptr = null, ox = 0, oy = 0;
  const pd = e => {
    if (e.target.closest && e.target.closest('button')) return;
    ptr = e.pointerId; ox = e.clientX; oy = e.clientY;
    stick.style.display = 'block'; stick.style.left = ox + 'px'; stick.style.top = oy + 'px';
    knob.style.transform = 'translate(0,0)';
    try { root.setPointerCapture(ptr); } catch (_) {}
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
  const root = $('expedition-root');
  X.w = root.clientWidth || window.innerWidth;
  X.h = root.clientHeight || window.innerHeight;
  X.renderer.setSize(X.w, X.h, false);
  X.camera.aspect = X.w / X.h;
  X.camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------------------
// Start / end
// ---------------------------------------------------------------------------
export async function startExpedition(biomeId = 'lunar') {
  if (X || session.mode !== 'city') return false;
  const biome = BIOMES.find(b => b.id === biomeId) || BIOMES[0];
  if (!biomeUnlocked(biome)) { notify('🔒 Conquer ' + biome.name + ' in the Galactic Atlas first.', 'var(--red)'); return false; }
  session.mode = 'expedition';
  try {
    if (!THREE) THREE = await import('three');
  } catch (_) {
    session.mode = 'city';
    notify('⚠️ 3D engine could not be downloaded (offline?). The 2D city is unaffected.', 'var(--red)');
    return false;
  }
  const quality = getQuality();
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  } catch (_) {
    session.mode = 'city';
    notify('⚠️ WebGL is unavailable on this device.', 'var(--red)');
    return false;
  }
  if (session.mode !== 'expedition') { renderer.dispose(); return false; }

  const lvl = clamp(state.hero.suitLvl || 1, 1, 5), suit = HERO_SUIT[lvl];
  const wrap = $('exp-canvas-wrap'); wrap.innerHTML = '';
  wrap.appendChild(renderer.domElement);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 1.5 : 1.25));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.shadowMap.enabled = (quality === 'high');
  renderer.shadowMap.type = THREE.BasicShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(biome.sky);
  scene.fog = new THREE.Fog(biome.fog, 36, 86);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 160);

  // STRICTLY 1 HemisphereLight + 1 DirectionalLight (zero PointLights anywhere!)
  scene.add(new THREE.HemisphereLight(biome.rim, biome.g2, 1.15));
  const sun = new THREE.DirectionalLight(biome.sun, 2.35);
  sun.position.set(18, 28, 12);
  sun.castShadow = (quality === 'high');
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 2, far: 80 });
  scene.add(sun, sun.target);

  // Shared lightweight geometries & textures
  const shared = {
    shadowTex: makeContactShadowTex(),
    glowTex: makeGlowTex(),
    shadowGeo: new THREE.PlaneGeometry(1, 1),
    partGeo: new THREE.BoxGeometry(0.13, 0.13, 0.13),
    orbGeo: new THREE.SphereGeometry(0.15, 6, 4),
    respawnGeo: new THREE.RingGeometry(0.95, 1.18, 20),
    respawnMat: new THREE.MeshBasicMaterial({ color: '#5eead4', side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
  };
  shared.shadowMat = new THREE.MeshBasicMaterial({ map: shared.shadowTex, transparent: true, depthWrite: false });

  const tierMult = 1 + 0.18 * (biome.tier - 1) + 0.2 * (lvl - 1);
  const heroMesh = buildHero(suit, lvl);
  const heroShadow = new THREE.Mesh(shared.shadowGeo, shared.shadowMat);
  heroShadow.rotation.x = -Math.PI / 2; heroShadow.scale.set(1.9, 1.9, 1); heroShadow.position.y = 0.05;
  heroShadow.userData.sharedGeo = true; heroShadow.userData.sharedMat = true;
  scene.add(heroMesh, heroShadow);

  const flailFX = buildFlailFX(suit);
  scene.add(flailFX);

  const reach = suit.range * 0.92;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(reach - 0.11, reach, 44),
    new THREE.MeshBasicMaterial({ color: suit.color, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; scene.add(ring);

  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.85, 4), new THREE.MeshBasicMaterial({ color: '#facc15' }));
  arrow.position.y = 2.7; scene.add(arrow);

  X = {
    biome, lvl, suit, quality, renderer, scene, camera, sun, shared,
    heroMesh, heroShadow, flailFX, ring, arrow, tierMult,
    hero: { pos: new THREE.Vector3(0, 0, 0), hp: suit.hp, maxHp: suit.hp, face: 0, atkT: 0, mesh: heroMesh, flashT: 0, swingT: 0, swingDir: 0, runT: 0, swapped: false },
    nodes: [], enemies: [], orbs: [], parts: [], floats: [], props: [], propSlots: [],
    keys: new Set(), stick: { x: 0, y: 0 },
    loot: { reg: 0, hel: 0, xeno: 0 }, stage: 0, kills: 0, shake: 0, wardenSpawned: false,
    t: 0, last: performance.now(), raf: 0, frames: 0, w: 1, h: 1, ended: false,
    tmpV: new THREE.Vector3()
  };
  X.hero.mats = trackMats(heroMesh);

  buildTerrain(biome, scene);

  // Resource nodes (Regolith, Helium-3, Xeno-Crystal)
  const spawnNode = (kind, hp) => {
    const pos = new THREE.Vector3(rnd(-ARENA + 4, ARENA - 4), 0, rnd(-ARENA + 4, ARENA - 4));
    if (pos.length() < 6) pos.x += 7.5;
    const holder = new THREE.Group(); holder.position.copy(pos);
    const visual = new THREE.Group(); visual.rotation.y = rnd(0, 6.28);
    holder.add(visual);
    const mk = kind === 'reg' ? 'regolith' : (kind === 'hel' ? 'helium' : null);
    let swapped = false;
    if (mk && models.props[mk]) {
      visual.add(cloneModel(models.props[mk], true, kind === 'reg' ? 0.95 : 0.85));
      if (kind === 'hel') { const glow = makeGlowSprite('#22d3ee', 2.2, 0.6); glow.position.y = 1.6; visual.add(glow); }
      swapped = true;
    } else {
      visual.add(buildNodeFallback(kind, biome));
    }
    const sh = makeContactShadow(kind === 'xeno' ? 1.25 : 1.35);
    holder.add(sh);
    scene.add(holder);

    const ringMesh = new THREE.Mesh(shared.respawnGeo, shared.respawnMat);
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.set(pos.x, 0.08, pos.z);
    ringMesh.visible = false;
    ringMesh.userData.sharedGeo = true; ringMesh.userData.sharedMat = true;
    scene.add(ringMesh);

    const n = { kind, hp, maxHp: hp, alive: true, respawn: 0, flashT: 0, pos, mesh: holder, visual, ringMesh, swapped };
    n.mats = trackMats(holder);
    X.nodes.push(n);
  };
  for (let i = 0; i < 9; i++) spawnNode('reg', 36);
  for (let i = 0; i < 5; i++) spawnNode('hel', 48);
  for (let i = 0; i < 4; i++) spawnNode('xeno', 62);
  // Guarantee an immediate harvest node right near spawn
  X.nodes[0].pos.set(4.2, 0, 2.2);
  X.nodes[0].mesh.position.copy(X.nodes[0].pos);
  X.nodes[0].ringMesh.position.set(4.2, 0.08, 2.2);

  for (let i = 0; i < 6; i++) spawnEnemy(i % 3 === 2 ? 'stalker' : 'skitter');

  // Objective chain: Supply Crate -> Colonist Pod -> Xylar Warden -> Extraction Pad
  const placeObj = (kind, x, z, shR) => {
    const holder = new THREE.Group(); holder.position.set(x, 0, z);
    const visual = new THREE.Group(); holder.add(visual);
    let swapped = false;
    if (models.props[kind]) {
      visual.add(cloneModel(models.props[kind], false, 1));
      swapped = true;
    } else {
      visual.add(buildPropFallback(kind));
    }
    holder.add(makeContactShadow(shR));
    if (kind === 'pad') {
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.28, 7.5, 8, 1, true),
        new THREE.MeshBasicMaterial({ color: '#4ade80', transparent: true, opacity: 0.42, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      beam.position.y = 3.75; holder.add(beam);
      const glow = makeGlowSprite('#4ade80', 4.0, 0.65); glow.position.y = 0.6; holder.add(glow);
    } else {
      const glow = makeGlowSprite(kind === 'crate' ? '#fbbf24' : '#38bdf8', 2.4, 0.65);
      glow.position.y = 1.4; holder.add(glow);
    }
    scene.add(holder);
    return { kind, pos: new THREE.Vector3(x, 0, z), mesh: holder, visual, swapped };
  };
  X.props = [placeObj('crate', 14, 12, 1.4), placeObj('pod', -16, 14, 2.1), null, placeObj('pad', 22, -24, 3.0)];
  X.props[2] = { kind: 'warden', pos: new THREE.Vector3(-10, 0, -20), mesh: null };
  X.props[3].mesh.visible = false;

  // Kick off non-blocking KayKit glTF load & hot-swap as soon as ready
  loadModelManifest(() => swapLoadedModels());

  bindInput();
  updateQualityBtn(quality);
  $('expedition-root').classList.add('open');
  resize();
  $('exp-obj').textContent = '🎯 ' + OBJ_STAGES[0];
  updateCounters();
  X.last = performance.now();
  X.raf = requestAnimationFrame(loop);
  if (window.__lunar) window.__lunar.expedition = expedition;
  notify('🪐 ARIA-7: Surface expedition started on ' + biome.name + '. Harvest nodes and stay alive, Commander.', 'var(--green)');
  return true;
}

function spawnEnemy(kind, boss = false) {
  const biome = X.biome, scale = X.tierMult;
  const spec = boss
    ? { hp: 400, spd: 2.3, dmg: 16, range: 2.3, rate: 1.0, shR: 1.7 }
    : kind === 'skitter'
      ? { hp: 28, spd: 4.1, dmg: 5, range: 1.05, rate: 0.78, shR: 0.7 }
      : { hp: 62, spd: 2.1, dmg: 9, range: 7.5, rate: 1.65, shR: 0.85 };
  const e = Object.assign({ kind: boss ? 'warden' : kind, boss, alive: true, flashT: 0, atkT: rnd(0, 0.8), respawn: 0, pos: new THREE.Vector3() }, spec);
  e.hp = Math.round(spec.hp * scale); e.maxHp = e.hp; e.dmg = Math.round(spec.dmg * (1 + 0.1 * (biome.tier - 1)));
  const a = rnd(0, Math.PI * 2), d = rnd(14, ARENA - 5);
  if (boss) e.pos.set(X.props[2].pos.x, 0, X.props[2].pos.z);
  else e.pos.set(Math.cos(a) * d, 0, Math.sin(a) * d);
  const glb = models.enemies && models.enemies[e.kind];
  e.mesh = glb ? cloneModel(glb, true, 1) : buildEnemy(e.kind);
  e.mesh.position.copy(e.pos);
  e.shadow = makeContactShadow(spec.shR);
  e.shadow.position.set(e.pos.x, 0.05, e.pos.z);
  X.scene.add(e.mesh, e.shadow);
  X.enemies.push(e);
  return e;
}

// ---------------------------------------------------------------------------
// Combat, particles & game loop
// ---------------------------------------------------------------------------
function burst(x, y, z, color, n = 7, spd = 4.5) {
  const mtrl = new THREE.MeshBasicMaterial({ color });
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(X.shared.partGeo, mtrl);
    m.userData.sharedGeo = true;
    m.position.set(x, y, z); X.scene.add(m);
    const a = rnd(0, Math.PI * 2), u = rnd(0.45, 1);
    X.parts.push({ m, vx: Math.cos(a) * spd * u, vy: rnd(2.2, 5.2), vz: Math.sin(a) * spd * u, life: 0.45, sharedMtrl: i > 0 });
  }
}
function addShake(v) { if (!(state.settings && state.settings.reducedMotion)) X.shake = Math.min(0.55, X.shake + v); }

function dropLoot(x, z, kind, amount) {
  X.loot[kind] += amount;
  const color = kind === 'reg' ? '#fbbf24' : kind === 'hel' ? '#22d3ee' : '#a78bfa';
  const n = Math.min(5, 1 + Math.floor(amount / 8));
  const mtrl = new THREE.MeshBasicMaterial({ color });
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(X.shared.orbGeo, mtrl);
    m.userData.sharedGeo = true;
    m.position.set(x, 0.6, z); X.scene.add(m);
    X.orbs.push({ m, kind, t: 0, delay: i * 0.05, sx: x, sz: z, ox: rnd(-1.2, 1.2), oz: rnd(-1.2, 1.2), sharedMtrl: i > 0 });
  }
  floatText('+' + amount + (kind === 'reg' ? ' ⛏️' : kind === 'hel' ? ' 🧪' : ' 💠'), x, 1.7, z, color);
  updateCounters(kind);
}

function updateCounters(bumpKind) {
  $('exp-reg').textContent = '⛏️ ' + X.loot.reg;
  $('exp-hel').textContent = '🧪 ' + X.loot.hel;
  $('exp-xeno').textContent = '💠 ' + X.loot.xeno;
  if (bumpKind) {
    const el = $('exp-' + bumpKind);
    if (el) { el.classList.add('bump'); setTimeout(() => el && el.classList.remove('bump'), 130); }
  }
}

function damageEnemy(e, dmg, fromX, fromZ) {
  e.hp -= dmg; flash(e); addShake(e.boss ? 0.1 : 0.04);
  floatText('-' + Math.round(dmg), e.pos.x, 2.4, e.pos.z, '#fef08a');
  burst(e.pos.x, 1, e.pos.z, '#c4b5fd', 5);
  const dx = e.pos.x - fromX, dz = e.pos.z - fromZ, d = Math.hypot(dx, dz) || 1;
  e.pos.x += dx / d * (e.boss ? 0.1 : 0.48); e.pos.z += dz / d * (e.boss ? 0.1 : 0.48);
  if (e.hp <= 0) {
    e.alive = false; X.kills++; e.mesh.visible = false; e.shadow.visible = false;
    burst(e.pos.x, 1, e.pos.z, '#5eead4', 12, 6); addShake(e.boss ? 0.45 : 0.09);
    const m = X.tierMult;
    if (e.boss) {
      dropLoot(e.pos.x, e.pos.z, 'xeno', Math.round(5 * m));
      dropLoot(e.pos.x + 1, e.pos.z, 'reg', Math.round(120 * m));
      dropLoot(e.pos.x, e.pos.z + 1, 'hel', Math.round(70 * m));
    } else if (e.kind === 'stalker') {
      dropLoot(e.pos.x, e.pos.z, 'hel', Math.round(12 * m));
      if (Math.random() < 0.35) dropLoot(e.pos.x, e.pos.z, 'xeno', 1);
    } else {
      dropLoot(e.pos.x, e.pos.z, 'reg', Math.round(8 * m));
    }
    if (!e.boss) e.respawn = 9;
  }
}

function damageNode(n, dmg) {
  n.hp -= dmg; flash(n);
  burst(n.pos.x, 0.8, n.pos.z, n.kind === 'reg' ? '#fbbf24' : n.kind === 'hel' ? '#22d3ee' : '#a78bfa', 4, 3.2);
  if (n.hp <= 0) {
    n.alive = false; n.respawn = 11; n.mesh.visible = false; n.ringMesh.visible = true; addShake(0.05);
    const m = X.tierMult;
    if (n.kind === 'reg') dropLoot(n.pos.x, n.pos.z, 'reg', Math.round(26 * m));
    else if (n.kind === 'hel') dropLoot(n.pos.x, n.pos.z, 'hel', Math.round(18 * m));
    else dropLoot(n.pos.x, n.pos.z, 'xeno', Math.max(1, Math.round(2 * m * 0.7)));
  }
}

function advanceStage() {
  X.stage++;
  const m = X.tierMult;
  if (X.stage === 1) {
    dropLoot(X.props[0].pos.x, X.props[0].pos.z, 'reg', Math.round(80 * m));
    X.props[0].mesh.visible = false;
    notify('📦 Supply Crate secured!', 'var(--gem)');
  } else if (X.stage === 2) {
    dropLoot(X.props[1].pos.x, X.props[1].pos.z, 'xeno', Math.round(3 * m));
    X.props[1].mesh.visible = false;
    notify('🧑‍🚀 Colonist rescued — a Xylar Warden approaches!', 'var(--gem)');
    X.warden = spawnEnemy('warden', true); X.wardenSpawned = true;
  } else if (X.stage === 3) {
    X.props[3].mesh.visible = true;
    notify('🛰️ Warden down. Extraction Pad online!', 'var(--green)');
  } else if (X.stage === 4) {
    endExpedition(true); return;
  }
  $('exp-obj').textContent = '🎯 ' + OBJ_STAGES[Math.min(X.stage, 3)];
}

function loop(now) {
  if (!X) return;
  X.raf = requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - X.last) / 1000); X.last = now; X.t += dt; X.frames++;
  const H = X.hero, suit = X.suit;

  // --- Snappy arcade movement (~1.45x faster)
  let ix = 0, iz = 0; const k = X.keys;
  if (k.has('a') || k.has('arrowleft')) ix -= 1; if (k.has('d') || k.has('arrowright')) ix += 1;
  if (k.has('w') || k.has('arrowup')) iz -= 1; if (k.has('s') || k.has('arrowdown')) iz += 1;
  ix += X.stick.x; iz += X.stick.y;
  const il = Math.hypot(ix, iz);
  const moving = il > 0.05;
  if (moving) {
    const s = Math.min(1, il), sp = (4.6 + suit.speed * 0.9) * 1.45;
    H.pos.x += (ix / il) * s * sp * dt;
    H.pos.z += (iz / il) * s * sp * dt;
    H.face = Math.atan2(ix, iz);
    H.runT += dt * 15 * s;
  }
  H.pos.x = clamp(H.pos.x, -ARENA, ARENA); H.pos.z = clamp(H.pos.z, -ARENA, ARENA);
  X.heroMesh.position.set(H.pos.x, moving ? Math.abs(Math.sin(H.runT)) * 0.11 : 0, H.pos.z);
  X.heroMesh.rotation.y += Math.atan2(Math.sin(H.face - X.heroMesh.rotation.y), Math.cos(H.face - X.heroMesh.rotation.y)) * Math.min(1, dt * 15);
  X.heroShadow.position.set(H.pos.x, 0.05, H.pos.z);

  // Articulated limb swing animation
  const legL = X.heroMesh.getObjectByName('legL'), legR = X.heroMesh.getObjectByName('legR');
  const armL = X.heroMesh.getObjectByName('armL'), armR = X.heroMesh.getObjectByName('armR');
  const swing = moving ? Math.sin(H.runT) * 0.72 : 0;
  if (legL && legR) { legL.rotation.x = swing; legR.rotation.x = -swing; }
  if (armL && armR) { armL.rotation.x = -swing * 0.8; armR.rotation.x = H.swingT > 0 ? -1.2 : swing * 0.8; }
  const halo = X.heroMesh.getObjectByName('halo'); if (halo) halo.rotation.z += dt * 2.4;

  X.ring.position.set(H.pos.x, 0.06, H.pos.z);
  X.ring.rotation.z += dt * 0.8;
  X.ring.material.opacity = 0.42 + 0.18 * Math.sin(X.t * 4.5);
  tickFlash(H, dt);

  // --- Snappy auto-combat / auto-harvest with spinning plasma-flail ribbon
  const reach = suit.range * 0.92;
  H.atkT -= dt;
  if (H.atkT <= 0) {
    let target = null, td = reach, isEnemy = false;
    X.enemies.forEach(e => { if (e.alive) { const d = Math.hypot(e.pos.x - H.pos.x, e.pos.z - H.pos.z); if (d < td) { td = d; target = e; isEnemy = true; } } });
    if (!target) X.nodes.forEach(n => { if (n.alive) { const d = Math.hypot(n.pos.x - H.pos.x, n.pos.z - H.pos.z); if (d < td) { td = d; target = n; } } });
    if (target) {
      H.atkT = suit.rate * 0.52;
      H.face = Math.atan2(target.pos.x - H.pos.x, target.pos.z - H.pos.z);
      H.swingT = 0.22;
      H.swingDir = H.face;
      const dmg = suit.dmg * (0.9 + Math.random() * 0.2) * 0.48 * (isEnemy ? 1 : 1.25);
      if (isEnemy) damageEnemy(target, dmg, H.pos.x, H.pos.z);
      else damageNode(target, dmg);
    }
  }
  if (H.swingT > 0) {
    H.swingT -= dt;
    const p = 1 - clamp(H.swingT / 0.22, 0, 1);
    X.flailFX.visible = true;
    X.flailFX.position.set(H.pos.x, 0, H.pos.z);
    X.flailFX.rotation.y = H.swingDir - 1.15 + p * 2.3;
  } else {
    X.flailFX.visible = false;
  }

  // --- Enemies
  X.enemies.forEach(e => {
    if (!e.alive) {
      if (!e.boss && e.respawn > 0) {
        e.respawn -= dt;
        if (e.respawn <= 0) {
          e.alive = true; e.hp = e.maxHp;
          const a = rnd(0, Math.PI * 2);
          e.pos.set(clamp(H.pos.x + Math.cos(a) * 24, -ARENA, ARENA), 0, clamp(H.pos.z + Math.sin(a) * 24, -ARENA, ARENA));
          e.mesh.visible = true; e.shadow.visible = true;
        }
      }
      return;
    }
    const dx = H.pos.x - e.pos.x, dz = H.pos.z - e.pos.z, d = Math.hypot(dx, dz) || 1;
    const aggro = e.boss ? 42 : 17;
    if (d < aggro && d > e.range * 0.8) { e.pos.x += dx / d * e.spd * dt; e.pos.z += dz / d * e.spd * dt; }
    e.atkT -= dt;
    if (d <= e.range && e.atkT <= 0) {
      e.atkT = e.rate; H.hp -= e.dmg; flash(H); addShake(0.07);
      floatText('-' + e.dmg, H.pos.x, 2.6, H.pos.z, '#fca5a5');
      if (e.range > 3) {
        const b = new THREE.Mesh(X.shared.orbGeo, new THREE.MeshBasicMaterial({ color: '#c084fc' }));
        b.userData.sharedGeo = true; b.position.set(e.pos.x, 1.2, e.pos.z); X.scene.add(b);
        X.parts.push({ m: b, vx: dx / d * 13, vy: 0, vz: dz / d * 13, life: Math.min(0.5, d / 13), nograv: true });
      }
    }
    e.mesh.position.set(e.pos.x, e.kind === 'skitter' ? Math.abs(Math.sin(X.t * 14 + e.pos.x)) * 0.12 : 0, e.pos.z);
    e.mesh.rotation.y = Math.atan2(dx, dz);
    e.shadow.position.set(e.pos.x, 0.05, e.pos.z);
    tickFlash(e, dt);
  });
  if (H.hp <= 0) { notify('💀 Vance\'s suit failed — emergency recall, partial haul recovered.', 'var(--red)'); endExpedition(false, 0.5); return; }
  H.hp = Math.min(H.maxHp, H.hp + dt * 2.5);

  // --- Nodes (cheap scale-pulse respawn ring, zero per-frame geometry allocation)
  X.nodes.forEach(n => {
    if (n.alive) { tickFlash(n, dt); return; }
    n.respawn -= dt;
    const frac = 1 - clamp(n.respawn / 11, 0, 1);
    n.ringMesh.scale.setScalar(0.35 + frac * 0.75);
    n.ringMesh.rotation.z = X.t * 2;
    if (n.respawn <= 0) {
      n.alive = true; n.hp = n.maxHp; n.mesh.visible = true; n.ringMesh.visible = false;
      burst(n.pos.x, 0.5, n.pos.z, '#5eead4', 6, 2.5);
    }
  });

  // --- Objectives
  const stageProp = X.props[Math.min(X.stage, 3)];
  let tgt = stageProp ? stageProp.pos : null;
  if (X.stage === 2 && X.warden && X.warden.alive) tgt = X.warden.pos;
  if (X.stage === 2 && X.warden && !X.warden.alive) advanceStage();
  else if (X.stage !== 2 && stageProp && Math.hypot(stageProp.pos.x - H.pos.x, stageProp.pos.z - H.pos.z) < (X.stage === 3 ? 2.6 : 2.0)) advanceStage();
  if (!X) return;
  if (tgt) {
    const a = Math.atan2(tgt.x - H.pos.x, tgt.z - H.pos.z);
    X.arrow.visible = true;
    X.arrow.position.set(H.pos.x + Math.sin(a) * 2.4, 2.7 + Math.sin(X.t * 5) * 0.15, H.pos.z + Math.cos(a) * 2.4);
    X.arrow.rotation.set(Math.PI / 2, 0, 0); X.arrow.rotation.order = 'YXZ'; X.arrow.rotation.y = a;
  } else X.arrow.visible = false;

  // --- Magnetic loot orbs
  for (let i = X.orbs.length - 1; i >= 0; i--) {
    const o = X.orbs[i]; o.delay -= dt; if (o.delay > 0) continue; o.t += dt;
    const p = clamp(o.t / 0.6, 0, 1), e = p * p;
    o.m.position.set(o.sx + o.ox * (1 - e) + (H.pos.x - o.sx) * e, 0.6 + Math.sin(p * Math.PI) * 1.8 + 0.8 * e, o.sz + o.oz * (1 - e) + (H.pos.z - o.sz) * e);
    if (p >= 1) {
      X.scene.remove(o.m);
      if (!o.sharedMtrl) o.m.material.dispose();
      X.orbs.splice(i, 1);
      updateCounters(o.kind);
    }
  }
  // --- Particles
  for (let i = X.parts.length - 1; i >= 0; i--) {
    const p = X.parts[i]; p.life -= dt;
    p.m.position.x += p.vx * dt; p.m.position.z += p.vz * dt;
    if (!p.nograv) { p.vy -= 14 * dt; p.m.position.y += p.vy * dt; }
    if (p.life <= 0) {
      X.scene.remove(p.m);
      if (!p.sharedMtrl && p.m.material) p.m.material.dispose();
      X.parts.splice(i, 1);
    }
  }

  // --- Camera (steep 3/4 overhead) + micro screen shake
  X.shake = Math.max(0, X.shake - dt * 1.8);
  const sx = (Math.random() - 0.5) * X.shake, sz = (Math.random() - 0.5) * X.shake;
  X.camera.position.set(H.pos.x + sx, 16.5, H.pos.z + 11.5 + sz);
  X.camera.lookAt(H.pos.x, 0, H.pos.z + 0.5);
  X.sun.position.set(H.pos.x + 18, 28, H.pos.z + 12);
  X.sun.target.position.copy(H.pos);

  X.renderer.render(X.scene, X.camera);

  // --- Floating numbers
  for (let i = X.floats.length - 1; i >= 0; i--) {
    const f = X.floats[i]; f.t += dt;
    const s = project(f.x, f.y + f.t * 1.4, f.z);
    f.el.style.left = s.x + 'px'; f.el.style.top = s.y + 'px'; f.el.style.opacity = String(clamp(1.25 - f.t * 1.15, 0, 1));
    if (f.t > 1.15) { f.el.remove(); X.floats.splice(i, 1); }
  }
  // --- HUD
  $('exp-hp').style.width = (H.hp / H.maxHp * 100) + '%';
  $('exp-hptxt').textContent = Math.max(0, Math.round(H.hp)) + ' / ' + H.maxHp;
  if ((X.frames & 1) === 0) drawMinimap(tgt);
}

function drawMinimap(tgt) {
  const c = $('exp-minimap'), g = c.getContext('2d'), S = c.width, R = S / 2;
  g.clearRect(0, 0, S, S);
  g.save(); g.beginPath(); g.arc(R, R, R - 2, 0, Math.PI * 2); g.clip();
  g.fillStyle = 'rgba(8,12,24,0.88)'; g.fillRect(0, 0, S, S);
  const sc = (R - 8) / ARENA, H = X.hero.pos;
  const P = (p, col, r) => { g.fillStyle = col; g.beginPath(); g.arc(R + (p.x - H.x) * sc * 0.9, R + (p.z - H.z) * sc * 0.9, r, 0, 7); g.fill(); };
  X.nodes.forEach(n => n.alive && P(n.pos, n.kind === 'reg' ? '#fbbf24' : n.kind === 'hel' ? '#22d3ee' : '#a78bfa', 5));
  X.enemies.forEach(e => e.alive && P(e.pos, e.boss ? '#f43f5e' : '#c026d3', e.boss ? 9 : 6));
  if (tgt) { g.strokeStyle = '#facc15'; g.lineWidth = 3; g.beginPath(); g.arc(R + (tgt.x - H.x) * sc * 0.9, R + (tgt.z - H.z) * sc * 0.9, 9, 0, 7); g.stroke(); }
  g.fillStyle = '#5eead4'; g.beginPath(); g.arc(R, R, 7, 0, 7); g.fill();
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
  // Dispose per-run resources without destroying cached KayKit templates
  X.scene.traverse(o => {
    if (o.geometry && !o.userData.sharedGeo) o.geometry.dispose();
    if (o.material && !o.userData.sharedMat) {
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
    }
  });
  Object.values(X.shared).forEach(v => v && typeof v.dispose === 'function' && v.dispose());
  X.renderer.dispose();
  if (X.renderer.forceContextLoss) X.renderer.forceContextLoss();
  $('exp-canvas-wrap').innerHTML = '';
  $('expedition-root').classList.remove('open');
  const biome = X.biome, kills = X.kills;
  X = null;
  session.mode = 'city';
  saveGame(true);
  emit('changed');
  try { if (cloud.user) syncNow(); } catch (_) {}
  const a = (added.reg || 0), h = (added.hel || 0), x = (added.xeno || 0);
  notify(`🛰️ ARIA-7 debrief: ${completed ? 'Mission complete' : 'Expedition ended'} on ${biome.name} — ${kills} Xylar down. Banked ⛏️${a} 🧪${h} 💠${x}.`, 'var(--green)');
  return { added, total };
}

export function initExpedition() {
  const b = $('exp-exit'); if (b) b.onclick = () => endExpedition(false);
  const q = $('exp-quality');
  if (q) {
    updateQualityBtn();
    q.onclick = () => setQuality(getQuality() === 'high' ? 'fast' : 'high');
  }
  if (window.__lunar) window.__lunar.expedition = expedition;
}
