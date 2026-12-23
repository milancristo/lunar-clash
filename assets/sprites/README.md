# Lunar Clash — Drop-In Isometric Sprite Pack Guide

`js/assets.js` reads [`manifest.json`](./manifest.json) at startup and **only preloads the sprites explicitly listed there**. Any building, terrain tile, or unit not listed in `manifest.json` automatically falls back to the procedural 2.5D isometric Canvas renderer with **zero 404 console errors**.

## Naming Conventions

Place transparent **`.webp`** (recommended for smallest GitHub Pages downloads) or **`.png`** files in this folder (`assets/sprites/`):

- **Buildings (level-specific):** `<type>_lv<n>.webp` or `<type>_lv<n>.png`
  - Examples: `hq_lv1.webp`, `hq_lv2.webp`, `hq_lv5.png`, `biodome_lv3.webp`, `extractor_lv4.webp`, `laser_lv2.webp`, `heropad_lv1.webp`, `starport_lv5.webp`
  - **Fallback for all levels of a building:** `<type>.webp` or `<type>.png` (used whenever `<type>_lv<n>` is not present in `manifest.json`).
  - Valid building `<type>` keys: `hq`, `biodome`, `engbay`, `plaza`, `extractor`, `refinery`, `vault`, `solar`, `barracks`, `camp`, `heropad`, `laser`, `mortar`, `railgun`, `wall`, `lab`, `starport`.
- **Terrain:** `lunar_tile.webp` (or `.png`)
  - Optional planet overrides by planet ID (e.g. `mars_tile.webp`, `europa_tile.webp`).
- **Units:** `<unit>.webp` (or `<unit>.png`)
  - Human troops: `marine`, `drone`, `mech`, `titan`, `phase`
  - Commander Hero: `vance_lv1`..`vance_lv5` (fallback `vance`)
  - Xylar aliens: `skitter`, `stalker`, `hovertank`, `dropship`

## Recommended Sprite Dimensions & Framing

- **1×1 and 2×2 buildings & units:** **`256 × 256` px** (transparent background)
- **3×3 and 4×4 buildings** (Command HQ, Starport, Jumpgate): **`512 × 512` px** (transparent background)
- **Isometric Angle:** Standard 2:1 dimetric projection (`width = 2 × height`, matching `TILE_W = 54`, `TILE_H = 27`).
- **Anchor Point:** Place the bottom vertex of the building's isometric footprint near the **bottom-center** of the image (roughly `y = 92%` of image height). `js/renderer.js` anchors sprites to the footprint's bottom-center diamond tip and automatically draws a soft ground shadow plus level/progress/collect overlays.

## Example `manifest.json`

Each entry can be a simple filename string or an object with optional `scale` and `offsetY` fine-tuning:

```json
{
  "terrain": {
    "lunar_tile": "lunar_tile.webp"
  },
  "buildings": {
    "hq_lv1": "hq_lv1.webp",
    "hq_lv5": { "file": "hq_lv5.webp", "scale": 1.08, "offsetY": 4 },
    "biodome": "biodome.png"
  },
  "units": {
    "vance_lv5": "vance_lv5.webp",
    "dropship": "dropship.webp"
  }
}
```
