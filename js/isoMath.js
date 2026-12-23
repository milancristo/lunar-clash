/* ============================================================================
   isoMath.js — isometric projection, camera, and unified input
   (mouse drag/wheel, touch pan, pinch-to-zoom) for the city canvas.
   ============================================================================ */
import { GRID, TILE_W, TILE_H } from './config.js';

/** Camera in iso-space. `view` holds the CSS-pixel viewport size. */
export const cam = { x: 0, y: 310, zoom: 1.0 };
export const view = { w: 800, h: 600 };
const ZOOM_MIN = 0.45, ZOOM_MAX = 2.0;

export function gridToIso(gx, gy) {
  return { x: (gx - gy) * (TILE_W / 2), y: (gx + gy) * (TILE_H / 2) };
}
export function isoToGrid(ix, iy) {
  return { gx: (ix / (TILE_W / 2) + iy / (TILE_H / 2)) / 2, gy: (iy / (TILE_H / 2) - ix / (TILE_W / 2)) / 2 };
}
export function screenToIso(sx, sy) {
  return { x: (sx - view.w / 2) / cam.zoom + cam.x, y: (sy - view.h / 2) / cam.zoom + cam.y };
}
export function isoToScreen(ix, iy) {
  return { x: (ix - cam.x) * cam.zoom + view.w / 2, y: (iy - cam.y) * cam.zoom + view.h / 2 };
}
export function screenToGrid(sx, sy) {
  const p = screenToIso(sx, sy);
  return isoToGrid(p.x, p.y);
}

export function setZoom(z) { cam.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z)); }
export function zoomBy(f) { setZoom(cam.zoom * f); }
export function recenterCamera() {
  const c = gridToIso(GRID / 2, GRID / 2);
  cam.x = c.x; cam.y = c.y;
}
/** Smoothly-ish snap camera to a grid position (used by story pings). */
export function focusGrid(gx, gy) {
  const p = gridToIso(gx, gy);
  cam.x = p.x; cam.y = p.y;
}

/**
 * Wire up pointer input on the canvas.
 *  onTap(sx, sy)   — a click/tap that was not a drag
 *  onHover(sx, sy) — mouse movement (desktop only)
 * Pointer Events unify mouse, touch and pen; two active pointers = pinch zoom.
 */
export function bindInput(canvas, { onTap, onHover }) {
  canvas.style.touchAction = 'none';
  const pointers = new Map();   // id -> {x,y}
  let drag = null;              // {sx, sy, cx, cy, moved}
  let pinch = null;             // {dist, zoom}

  const dist = () => { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

  canvas.addEventListener('pointerdown', e => {
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore non-capturable pointers */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      drag = { sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y, moved: false };
    } else if (pointers.size === 2) {
      pinch = { dist: Math.max(1, dist()), zoom: cam.zoom };
      if (drag) drag.moved = true; // a two-finger gesture never counts as a tap
    }
  });

  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse' && onHover) onHover(e.clientX, e.clientY);
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2 && pinch && pinch.dist > 0) {
      setZoom(pinch.zoom * (dist() / pinch.dist));
    } else if (drag && pointers.size === 1) {
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.hypot(dx, dy) > 6) drag.moved = true;
      if (drag.moved) { cam.x = drag.cx - dx / cam.zoom; cam.y = drag.cy - dy / cam.zoom; }
    }
  });

  const end = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      if (drag && !drag.moved && e.type === 'pointerup' && onTap) onTap(e.clientX, e.clientY);
      drag = null;
    } else if (pointers.size === 1) {
      // Finished a pinch: continue panning from the remaining finger without a jump.
      const [p] = [...pointers.values()];
      drag = { sx: p.x, sy: p.y, cx: cam.x, cy: cam.y, moved: true };
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1.1 : 0.91);
  }, { passive: false });
}
