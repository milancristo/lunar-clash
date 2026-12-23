/* ============================================================================
   portraits.js — procedurally drawn character portraits for dialogue boxes:
   ARIA-7 (damaged holo-drone), Commander Vance, Archon Krall.
   Drawn on a small canvas every frame so they can flicker / blink / glow.
   ============================================================================ */

function bg(g, w, h, c1, c2) {
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, c1); gr.addColorStop(1, c2);
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
}
function glow(g, x, y, r, col) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

function ariaPortrait(g, w, h, t) {
  bg(g, w, h, '#06223a', '#020b16');
  const cx = w / 2, cy = h * 0.52, glitch = Math.sin(t * 9) > 0.92;
  glow(g, cx, cy, w * 0.55, 'rgba(56,189,248,0.35)');
  // holo cone from the drone's projector
  g.fillStyle = 'rgba(56,189,248,0.10)'; g.beginPath(); g.moveTo(cx - 8, cy + 14); g.lineTo(cx + 8, cy + 14); g.lineTo(w * 0.85, h); g.lineTo(w * 0.15, h); g.fill();
  // drone shell
  g.fillStyle = '#1e293b'; g.beginPath(); g.arc(cx, cy, w * 0.27, 0, Math.PI * 2); g.fill();
  g.strokeStyle = glitch ? '#f43f5e' : '#38bdf8'; g.lineWidth = 3; g.stroke();
  g.strokeStyle = '#334155'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, w * 0.2, 0.3, 2.6); g.stroke();
  // eye (blinks)
  const blink = Math.sin(t * 1.3) > 0.96 ? 0.15 : 1;
  glow(g, cx, cy, w * 0.2, glitch ? 'rgba(244,63,94,0.9)' : 'rgba(125,211,252,0.95)');
  g.fillStyle = '#fff'; g.beginPath(); g.ellipse(cx, cy, w * 0.06, w * 0.06 * blink, 0, 0, Math.PI * 2); g.fill();
  // crack across the casing + bent antenna
  g.strokeStyle = '#0b1220'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - w * 0.2, cy - w * 0.12); g.lineTo(cx - w * 0.08, cy - w * 0.02); g.lineTo(cx - w * 0.14, cy + w * 0.08); g.stroke();
  g.strokeStyle = '#64748b'; g.beginPath(); g.moveTo(cx + w * 0.15, cy - w * 0.22); g.lineTo(cx + w * 0.22, cy - w * 0.36); g.lineTo(cx + w * 0.3, cy - w * 0.34); g.stroke();
  if (Math.sin(t * 6) > 0.8) glow(g, cx + w * 0.3, cy - w * 0.34, 6, '#fde047');
  // scanlines + glitch bars
  g.fillStyle = 'rgba(125,211,252,0.06)'; for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
  if (glitch) { g.fillStyle = 'rgba(244,63,94,0.25)'; g.fillRect(0, Math.random() * h, w, 6); }
}

function vancePortrait(g, w, h, t) {
  bg(g, w, h, '#1f2a3d', '#0a0f1a');
  const cx = w / 2;
  // shoulders / armor
  g.fillStyle = '#1e3a8a'; g.beginPath(); g.moveTo(w * 0.06, h); g.quadraticCurveTo(w * 0.1, h * 0.72, cx, h * 0.7); g.quadraticCurveTo(w * 0.9, h * 0.72, w * 0.94, h); g.fill();
  g.fillStyle = '#fbbf24'; g.fillRect(w * 0.1, h * 0.8, w * 0.16, h * 0.06); g.fillRect(w * 0.74, h * 0.8, w * 0.16, h * 0.06);
  // neck + face
  g.fillStyle = '#c28e6b'; g.fillRect(cx - w * 0.09, h * 0.6, w * 0.18, h * 0.14);
  g.beginPath(); g.ellipse(cx, h * 0.44, w * 0.21, h * 0.25, 0, 0, Math.PI * 2); g.fill();
  // helmet (visor raised) + shadow
  g.fillStyle = '#e2e8f0'; g.beginPath(); g.ellipse(cx, h * 0.34, w * 0.26, h * 0.26, 0, Math.PI, 0); g.fill();
  g.fillStyle = '#94a3b8'; g.fillRect(cx - w * 0.26, h * 0.34, w * 0.52, h * 0.05);
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(cx - w * 0.21, h * 0.39, w * 0.42, h * 0.05);
  // eyes, brow, scar, jaw stubble
  const blink = Math.sin(t * 0.9) > 0.97 ? 0.2 : 1;
  g.fillStyle = '#0f172a'; g.beginPath(); g.ellipse(cx - w * 0.09, h * 0.46, w * 0.035, h * 0.03 * blink, 0, 0, 7); g.ellipse(cx + w * 0.09, h * 0.46, w * 0.035, h * 0.03 * blink, 0, 0, 7); g.fill();
  g.strokeStyle = '#3b2a1e'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - w * 0.14, h * 0.41); g.lineTo(cx - w * 0.04, h * 0.43); g.moveTo(cx + w * 0.14, h * 0.41); g.lineTo(cx + w * 0.04, h * 0.43); g.stroke();
  g.strokeStyle = '#a7684a'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx + w * 0.12, h * 0.38); g.lineTo(cx + w * 0.07, h * 0.56); g.stroke();
  g.strokeStyle = '#3b2a1e'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - w * 0.06, h * 0.58); g.lineTo(cx + w * 0.06, h * 0.58); g.stroke();
  // soot smudge from the crash
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.beginPath(); g.ellipse(cx - w * 0.12, h * 0.52, w * 0.06, h * 0.04, 0.4, 0, 7); g.fill();
  // visor HUD glow reflecting off the helmet
  glow(g, cx + w * 0.2, h * 0.3, w * 0.14, 'rgba(56,189,248,0.25)');
}

function krallPortrait(g, w, h, t) {
  bg(g, w, h, '#2a0d3a', '#07020d');
  const cx = w / 2, pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
  glow(g, cx, h * 0.45, w * 0.6, `rgba(168,85,247,${0.25 + 0.2 * pulse})`);
  // cloak
  g.fillStyle = '#3b0a1f'; g.beginPath(); g.moveTo(0, h); g.quadraticCurveTo(w * 0.1, h * 0.65, cx, h * 0.64); g.quadraticCurveTo(w * 0.9, h * 0.65, w, h); g.fill();
  g.fillStyle = '#7f1d1d'; g.fillRect(cx - w * 0.2, h * 0.78, w * 0.4, h * 0.04);
  // crest horns
  g.fillStyle = '#1f1530'; g.beginPath(); g.moveTo(cx - w * 0.2, h * 0.3); g.lineTo(cx - w * 0.38, h * 0.04); g.lineTo(cx - w * 0.1, h * 0.2); g.fill();
  g.beginPath(); g.moveTo(cx + w * 0.2, h * 0.3); g.lineTo(cx + w * 0.38, h * 0.04); g.lineTo(cx + w * 0.1, h * 0.2); g.fill();
  // head: elongated violet skull-face
  const hg = g.createLinearGradient(0, h * 0.2, 0, h * 0.7); hg.addColorStop(0, '#7c3aed'); hg.addColorStop(1, '#4c1d95');
  g.fillStyle = hg; g.beginPath(); g.moveTo(cx - w * 0.22, h * 0.28); g.quadraticCurveTo(cx, h * 0.08, cx + w * 0.22, h * 0.28); g.lineTo(cx + w * 0.17, h * 0.58); g.quadraticCurveTo(cx, h * 0.74, cx - w * 0.17, h * 0.58); g.closePath(); g.fill();
  // four glowing eyes
  [[-0.11, 0.38, 0.055], [0.11, 0.38, 0.055], [-0.065, 0.3, 0.03], [0.065, 0.3, 0.03]].forEach(([dx, dy, r]) => {
    glow(g, cx + w * dx, h * dy, w * r * 3, 'rgba(250,204,21,0.8)');
    g.fillStyle = '#fef08a'; g.beginPath(); g.ellipse(cx + w * dx, h * dy, w * r, w * r * 0.55, dx > 0 ? -0.3 : 0.3, 0, 7); g.fill();
  });
  // mandibles
  g.strokeStyle = '#c4b5fd'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(cx - w * 0.1, h * 0.56); g.quadraticCurveTo(cx - w * 0.2, h * 0.68, cx - w * 0.07, h * 0.7);
  g.moveTo(cx + w * 0.1, h * 0.56); g.quadraticCurveTo(cx + w * 0.2, h * 0.68, cx + w * 0.07, h * 0.7); g.stroke();
  g.fillStyle = '#1e1b4b'; g.fillRect(cx - w * 0.05, h * 0.56, w * 0.1, h * 0.04);
  // scars glow
  g.strokeStyle = `rgba(244,63,94,${0.5 + 0.4 * pulse})`; g.lineWidth = 2; g.beginPath(); g.moveTo(cx + w * 0.06, h * 0.22); g.lineTo(cx + w * 0.16, h * 0.46); g.stroke();
  // comm static
  g.fillStyle = 'rgba(192,132,252,0.07)'; for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
}

/** Draw the named speaker's portrait into a 2D context of size w x h. */
export function drawPortrait(g, w, h, who, t) {
  g.save();
  g.beginPath(); g.rect(0, 0, w, h); g.clip();
  if (who === 'aria') ariaPortrait(g, w, h, t);
  else if (who === 'krall') krallPortrait(g, w, h, t);
  else vancePortrait(g, w, h, t);
  g.restore();
}
