/* ============================================================================
   assets.js — Zero-404 Drop-In Isometric Sprite Loader.
   Reads `assets/sprites/manifest.json` and ONLY preloads entries explicitly
   registered there. Anything missing returns null so renderer.js falls back
   seamlessly to its procedural 2.5D Canvas art.
   ============================================================================ */

const BASE_PATH = './assets/sprites/';
const MANIFEST_URL = `${BASE_PATH}manifest.json`;

const loaded = {
  terrain: new Map(),
  buildings: new Map(),
  units: new Map()
};

export const assetsStatus = {
  loaded: false,
  count: 0,
  failed: 0
};

function preloadImage(src) {
  return new Promise(resolve => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function normalizeEntry(entry) {
  if (typeof entry === 'string') return { file: entry, scale: 1, offsetY: 0 };
  if (entry && typeof entry === 'object' && typeof entry.file === 'string') {
    return {
      file: entry.file,
      scale: typeof entry.scale === 'number' ? entry.scale : 1,
      offsetY: typeof entry.offsetY === 'number' ? entry.offsetY : 0
    };
  }
  return null;
}

/** Fetch manifest.json and preload only explicitly listed sprites (zero 404 spam). */
export async function loadAssets() {
  try {
    const res = await fetch(MANIFEST_URL, { cache: 'no-cache' });
    if (!res.ok) { assetsStatus.loaded = true; return assetsStatus; }
    const manifest = await res.json();
    const tasks = [];

    for (const cat of ['terrain', 'buildings', 'units']) {
      const group = manifest && manifest[cat];
      if (!group || typeof group !== 'object') continue;
      for (const [key, raw] of Object.entries(group)) {
        const meta = normalizeEntry(raw);
        if (!meta) continue;
        const url = /^https?:|^data:|^\.?\//.test(meta.file)
          ? meta.file
          : meta.file.startsWith('assets/')
            ? `./${meta.file}`
            : `${BASE_PATH}${meta.file}`;
        tasks.push(
          preloadImage(url).then(img => {
            if (img && img.naturalWidth > 0) {
              loaded[cat].set(key, { img, scale: meta.scale, offsetY: meta.offsetY });
              assetsStatus.count++;
            } else {
              assetsStatus.failed++;
            }
          })
        );
      }
    }
    await Promise.all(tasks);
  } catch (_) {
    // Offline or unreadable manifest -> gracefully stay on procedural 2.5D art
  }
  assetsStatus.loaded = true;
  return assetsStatus;
}

/** Programmatically register a loaded image (useful for live previews/tests). */
export function registerSprite(category, key, img, opts = {}) {
  if (!loaded[category] || !img) return;
  loaded[category].set(key, {
    img,
    scale: typeof opts.scale === 'number' ? opts.scale : 1,
    offsetY: typeof opts.offsetY === 'number' ? opts.offsetY : 0
  });
}

/** Look up `<type>_lv<level>` first, then fallback `<type>`. */
export function getBuildingSprite(type, level) {
  return loaded.buildings.get(`${type}_lv${level}`) || loaded.buildings.get(type) || null;
}

/** Look up planet-specific `<planetId>_tile` first, then `lunar_tile`. */
export function getTerrainSprite(planetId = null) {
  if (planetId && loaded.terrain.has(`${planetId}_tile`)) return loaded.terrain.get(`${planetId}_tile`);
  return loaded.terrain.get('lunar_tile') || null;
}

/** Look up `<type>_lv<level>` (when level given), then `<type>`. */
export function getUnitSprite(type, level = null) {
  if (level !== null && loaded.units.has(`${type}_lv${level}`)) return loaded.units.get(`${type}_lv${level}`);
  return loaded.units.get(type) || null;
}
