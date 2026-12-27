/* ============================================================================
   main.js — entry point: boot, title screen, intro cutscene, game loop.
   ============================================================================ */
import { PLANETS } from './config.js';
import { state, session, on, emit, loadGame, saveGame, resetGame, getStorageCaps, applyOfflineProgress } from './state.js';
import { SFX } from './audio.js';
import { cam, view, bindInput, screenToGrid, recenterCamera } from './isoMath.js';
import { initRenderer, render, updateFx, fx } from './renderer.js';
import { scene, updateEntities, resetEntities } from './entities.js';
import { tickCity, tryPlaceAt, tapCity, cancelPlacement, selectNone } from './city.js';
import { updateRaid, updateDefense, deployTroopAt } from './combat.js';
import { initExpedition } from './expedition3d.js';
import { IntroCutscene, updateStory, playDialogue, pickTip, pickTaunt } from './story.js';
import { initUI, updateHUD, showActionBar, updateUI, showComm, closeModal, syncUtilityButtons, syncCloudBadges } from './ui.js';
import { loadAssets, assetsStatus, registerSprite } from './assets.js';
import { initCloud, cloud } from './cloudSave.js';

const $ = id => document.getElementById(id);
const canvas = $('game-canvas');

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
const hadSave = loadGame();
let offlineApplied = false;
SFX.setMuted(state.settings.muted);

initRenderer(canvas);
initUI();
syncUtilityButtons();
recenterCamera();

// Non-blocking startup: preload any registered sprites & initialize Firebase Cloud Sync
loadAssets();
initCloud();

const onStateReplaced = () => {
  offlineApplied = true;
  resetEntities();
  SFX.setMuted(state.settings.muted);
  syncUtilityButtons();
  syncCloudBadges();
  updateHUD();
  if (!session.started) {
    const saved = state.story.introSeen || state.buildings.length > 1;
    $('btn-begin').textContent = saved ? '▶ Continue' : '▶ Begin Mission';
    $('btn-newgame').style.display = saved ? 'inline-flex' : 'none';
  }
};
on('cloudLoaded', onStateReplaced);
on('saveImported', onStateReplaced);

bindInput(canvas, {
  onTap: (sx, sy) => {
    if (!session.started) return;
    SFX.init();
    const g = screenToGrid(sx, sy);
    const gx = Math.floor(g.gx), gy = Math.floor(g.gy);
    session.hoverTile = { gx, gy };
    if (session.mode === 'raid') { deployTroopAt(g.gx, g.gy); return; }
    if (session.mode === 'defense' || session.mode === 'expedition') return;
    if (gx < 0 || gy < 0 || gx >= 24 || gy >= 24) { selectNone(); return; }
    if (session.placingType || session.movingBuildingId) { tryPlaceAt(gx, gy); return; }
    tapCity(gx, gy);
  },
  onHover: (sx, sy) => { const g = screenToGrid(sx, sy); session.hoverTile = { gx: Math.floor(g.gx), gy: Math.floor(g.gy) }; }
});

// ---------------------------------------------------------------------------
// Title screen + intro cutscene
// ---------------------------------------------------------------------------
const cutCanvas = $('cutscene-canvas'), caption = $('cutscene-caption'), skipBtn = $('btn-skip-intro'), title = $('title-screen');
let backdrop = null, cutscene = null;

function showTitle() {
  title.classList.remove('hidden');
  const saved = hadSave || state.story.introSeen;
  $('btn-begin').textContent = saved ? '▶ Continue' : '▶ Begin Mission';
  $('btn-newgame').style.display = saved ? 'inline-flex' : 'none';
  cutCanvas.style.display = 'block';
  backdrop = new IntroCutscene(cutCanvas, { caption: null, loop: true });
  backdrop.start();
}

function startGame() {
  SFX.init();
  title.classList.add('hidden');
  if (backdrop) { backdrop.stop(); backdrop = null; }
  if (!state.story.introSeen) playIntro();
  else {
    cutCanvas.style.display = 'none';
    session.started = true;
    if (hadSave && !offlineApplied) {
      offlineApplied = true;
      applyOfflineProgress(PLANETS);
      saveGame(true);
    }
    updateHUD();
  }
}

function playIntro() {
  cutCanvas.style.display = 'block'; caption.style.display = 'block'; skipBtn.style.display = 'block';
  const done = () => {
    cutCanvas.style.display = 'none'; caption.style.display = 'none'; skipBtn.style.display = 'none';
    state.story.introSeen = true; session.started = true;
    saveGame(); updateHUD();
    playDialogue('wake');
  };
  cutscene = new IntroCutscene(cutCanvas, { caption, onDone: done });
  skipBtn.onclick = () => cutscene.skip();
  cutscene.start();
}

$('btn-begin').onclick = startGame;
$('btn-newgame').onclick = () => $('modal-reset').classList.add('open');
$('btn-confirm-reset').onclick = () => {
  resetGame(); resetEntities();
  session.raid = null; session.defense = null; session.mode = 'city'; session.started = false;
  cancelPlacement(); selectNone();
  closeModal('modal-reset');
  document.getElementById('modal-result').classList.remove('open');
  ['hud-tl', 'hud-bl', 'hud-br', 'hud-tc'].forEach(id => { $(id).style.display = 'flex'; });
  $('raid-hud-top').style.display = 'none'; $('raid-tray').style.display = 'none';
  $('defense-hud-top').style.display = 'none'; $('defense-tray').style.display = 'none';
  recenterCamera(); updateHUD(); syncUtilityButtons();
  showTitle();
};

// ---------------------------------------------------------------------------
// Game loop
// ---------------------------------------------------------------------------
let last = performance.now(), hudT = 0, saveT = 0, storyT = 0, tipT = 45, tauntT = 150;

function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (session.started) {
    if (session.mode === 'city') {
      tickCity(dt, PLANETS);
      updateEntities(dt, Date.now());
    } else if (session.mode === 'raid') {
      updateRaid(dt);
    } else if (session.mode === 'defense') {
      updateDefense(dt);
    }
    updateFx(dt);

    hudT += dt; storyT += dt; saveT += dt;
    if (hudT >= 0.3) { hudT = 0; updateHUD(); if (session.selectedId && session.mode === 'city') showActionBar(); }
    if (storyT >= 1) { storyT = 0; updateStory(); }
    if (saveT >= 12) { saveT = 0; saveGame(true); }

    // ARIA tips and Krall taunts (only when the player is idle in the city)
    if (session.mode === 'city' && !session.dialogueOpen && state.story.introSeen) {
      tipT -= dt; tauntT -= dt;
      if (tipT <= 0) { tipT = 70 + Math.random() * 40; const tip = pickTip(); if (tip) showComm('aria', tip); }
      else if (tauntT <= 0 && state.story.objIdx >= 5) { tauntT = 200 + Math.random() * 120; showComm('krall', pickTaunt(), 6); }
    }
  } else {
    updateFx(dt);
  }
  updateUI(dt, now);
  if (session.mode !== 'expedition') render(now, scene);
  requestAnimationFrame(tick);
}

initExpedition();
showTitle();
requestAnimationFrame(tick);

// Tiny debug/test hook (harmless in production; lets automated checks drive the game).
window.__lunar = { state, session, scene, view, cam, cloud, assetsStatus, registerSprite, fx };
