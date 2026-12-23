/* ============================================================================
   cloudSave.js — Firebase v13.5.1 Auth & Firestore Cloud Save Sync.
   Zero-build ESM imports directly from Google's official gstatic CDN.
   - Guest mode (`localStorage`) works seamlessly offline or if CDN is blocked.
   - Google Sign-In (popup) + Email/Password (Sign Up, Sign In, Password Reset).
   - Firestore path: `saves/{uid}` with `{ saveData, savedAt, hqLevel, version }`.
   - Debounced 20s auto-sync + immediate sync on key milestones & combat end.
   - Timestamp conflict prompt ("Load Cloud City" vs "Keep & Upload Local City").
   ============================================================================ */
import { firebaseConfig } from './firebaseConfig.js';
import { PLANETS, SAVE_KEY, SAVE_VERSION, PVP_ALLOWED_TYPES, NPC_RIVALS } from './config.js';
import { state, on, emit, notify, replaceState, migrate, saveGame, getHqLvl, getCommanderProfile, applyOfflineProgress } from './state.js';

const FB_CDN = 'https://www.gstatic.com/firebasejs/13.5.1';
const DEBOUNCE_MS = 20000;

export const cloud = {
  ready: false,
  offline: false,
  user: null,             // { uid, email, displayName } | null
  status: 'guest',        // 'guest' | 'connecting' | 'synced' | 'syncing' | 'conflict' | 'offline' | 'error'
  lastSyncedAt: 0,
  error: '',
  pendingConflict: null   // { cloudDoc, localMeta }
};

let authMod = null, fsMod = null;
let auth = null, db = null;
let debounceTimer = null;
let initPromise = null;

function setStatus(status, error = '') {
  cloud.status = status;
  cloud.error = error;
  emit('cloudStatus', cloud);
}

function friendlyAuthError(err) {
  const code = (err && err.code) || '';
  if (code.includes('popup-closed-by-user')) return 'Sign-in popup closed.';
  if (code.includes('popup-blocked')) return 'Popup blocked by browser. Allow popups or use Email sign-in.';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'Invalid email or password.';
  if (code.includes('email-already-in-use')) return 'That email is already registered. Try signing in instead.';
  if (code.includes('weak-password')) return 'Password must be at least 6 characters.';
  if (code.includes('invalid-email')) return 'Please enter a valid email address.';
  if (code.includes('network-request-failed')) return 'Network error — continuing in Guest mode.';
  if (code.includes('unauthorized-domain')) return 'This domain is not authorized in Firebase Auth settings yet.';
  return (err && err.message) ? err.message.replace(/^Firebase:\s*/i, '') : 'Cloud service unavailable.';
}

/** True if the local browser already holds meaningful colony progress. */
function hasMeaningfulLocalSave() {
  try {
    if (!localStorage.getItem(SAVE_KEY)) return false;
  } catch (_) { return false; }
  return !!(state.story && state.story.introSeen) || (state.buildings && state.buildings.length > 1) || (state.xp || 0) > 0 || (state.level || 1) > 1;
}

/** Lazily load Firebase v13.5.1 ESM SDKs from gstatic CDN; fails gracefully offline. */
export function initCloud() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      cloud.offline = true;
      setStatus('offline', 'Offline — using local Guest save.');
      return false;
    }
    setStatus('connecting');
    try {
      const [appM, authM, fsM] = await Promise.all([
        import(`${FB_CDN}/firebase-app.js`),
        import(`${FB_CDN}/firebase-auth.js`),
        import(`${FB_CDN}/firebase-firestore.js`)
      ]);
      authMod = authM;
      fsMod = fsM;
      const app = appM.getApps().length ? appM.getApp() : appM.initializeApp(firebaseConfig);
      auth = authMod.getAuth(app);
      db = fsMod.getFirestore(app);
      cloud.ready = true;
      cloud.offline = false;

      authMod.onAuthStateChanged(auth, user => {
        handleAuthChange(user).catch(err => {
          setStatus('error', friendlyAuthError(err));
        });
      });

      if (typeof window !== 'undefined') {
        window.addEventListener('online', () => {
          cloud.offline = false;
          if (cloud.user) syncNow();
          else setStatus('guest');
        });
        window.addEventListener('offline', () => {
          cloud.offline = true;
          setStatus('offline', 'Offline — changes saved locally.');
        });
      }
      setStatus('guest');
      return true;
    } catch (err) {
      cloud.ready = false;
      cloud.offline = true;
      setStatus('offline', 'Cloud unavailable (offline or blocked) — Guest mode active.');
      return false;
    }
  })();
  return initPromise;
}

async function handleAuthChange(user) {
  clearTimeout(debounceTimer);
  cloud.pendingConflict = null;

  if (!user) {
    cloud.user = null;
    cloud.lastSyncedAt = 0;
    setStatus(cloud.offline ? 'offline' : 'guest');
    return;
  }

  cloud.user = {
    uid: user.uid,
    email: user.email || '',
    displayName: user.displayName || (user.email ? user.email.split('@')[0] : 'Commander')
  };
  setStatus('syncing');

  try {
    const ref = fsMod.doc(db, 'saves', user.uid);
    const snap = await fsMod.getDoc(ref);

    if (!snap.exists()) {
      // First sign-in on this account -> upload current colony immediately
      await syncNow(true);
      notify(`☁️ Signed in as ${cloud.user.displayName} — colony backed up!`, 'var(--green)');
      return;
    }

    const cloudDoc = snap.data();
    const rawSave = typeof cloudDoc.saveData === 'string' ? JSON.parse(cloudDoc.saveData) : cloudDoc.saveData;
    const cloudSavedAt = Number(cloudDoc.savedAt || (rawSave && rawSave.savedAt) || 0);
    const localSavedAt = Number(state.savedAt || 0);
    const localHasProgress = hasMeaningfulLocalSave();

    // Brand new local browser -> silently load Cloud City
    if (!localHasProgress) {
      applyCloudSave(rawSave, cloudSavedAt);
      return;
    }

    // Both local & cloud exist and timestamps differ -> ask player to choose!
    if (Math.abs(cloudSavedAt - localSavedAt) > 3000) {
      cloud.pendingConflict = {
        cloudDoc: {
          saveData: rawSave,
          savedAt: cloudSavedAt,
          hqLevel: cloudDoc.hqLevel || 1,
          version: cloudDoc.version || SAVE_VERSION
        },
        localMeta: {
          hqLevel: getHqLvl(state),
          savedAt: localSavedAt || Date.now(),
          buildings: state.buildings.length
        }
      };
      setStatus('conflict');
      emit('cloudConflict', cloud.pendingConflict);
      return;
    }

    // Same timestamp (already in sync)
    cloud.lastSyncedAt = cloudSavedAt || Date.now();
    setStatus('synced');
  } catch (err) {
    setStatus('offline', friendlyAuthError(err));
  }
}

function applyCloudSave(rawSave, cloudSavedAt) {
  const migrated = migrate(rawSave);
  if (!migrated) {
    setStatus('error', 'Cloud save format could not be migrated.');
    return false;
  }
  if (cloudSavedAt) migrated.savedAt = cloudSavedAt;
  replaceState(migrated);
  applyOfflineProgress(PLANETS);
  saveGame(true);
  cloud.lastSyncedAt = Date.now();
  cloud.pendingConflict = null;
  setStatus('synced');
  emit('cloudLoaded');
  emit('changed');
  notify('☁️ Cloud Colony loaded!', 'var(--gem)');
  return true;
}

/** Resolve a sign-in save conflict: 'cloud' loads Firestore, 'local' uploads local state. */
export async function resolveConflict(choice) {
  const conflict = cloud.pendingConflict;
  if (!conflict) return false;
  if (choice === 'cloud') {
    return applyCloudSave(conflict.cloudDoc.saveData, conflict.cloudDoc.savedAt);
  }
  cloud.pendingConflict = null;
  state.savedAt = Date.now();
  saveGame(true);
  const ok = await syncNow(true);
  if (ok) notify('☁️ Local Colony uploaded to Cloud!', 'var(--green)');
  return ok;
}

/** Build sanitized public leaderboard and PvP base documents (never includes email or raw save metadata). */
export function buildPublicSnapshots(now = Date.now()) {
  const fallback = (cloud.user && cloud.user.displayName) || 'Cmdr. Vance';
  const prof = getCommanderProfile(state, fallback);
  const leaderboardDoc = {
    commanderName: prof.commanderName,
    hqLevel: prof.hqLevel,
    warpHighest: prof.warpHighest,
    totalStars: prof.totalStars,
    powerScore: prof.powerScore,
    pvpWins: prof.pvpWins,
    updatedAt: now
  };
  const buildings = (state.buildings || [])
    .filter(b => PVP_ALLOWED_TYPES.includes(b.type))
    .map(b => ({
      type: b.type,
      lvl: Math.max(1, Math.min(5, Number(b.level) || 1)),
      gx: Math.round(Number(b.gx) || 0),
      gy: Math.round(Number(b.gy) || 0)
    }));
  const pvpBaseDoc = {
    commanderName: prof.commanderName,
    hqLevel: prof.hqLevel,
    powerScore: prof.powerScore,
    buildings,
    updatedAt: now
  };
  return { leaderboardDoc, pvpBaseDoc };
}

/** Upload current colony state to `saves/{uid}` and publish public leaderboard & PvP snapshots. */
export async function syncNow(force = false) {
  clearTimeout(debounceTimer);
  debounceTimer = null;
  if (!cloud.ready || !cloud.user || !db) return false;
  if (cloud.pendingConflict && !force) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    cloud.offline = true;
    setStatus('offline', 'Offline — will sync when reconnected.');
    return false;
  }

  setStatus('syncing');
  try {
    const now = Date.now();
    state.savedAt = now;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); } catch (_) {}
    const payload = {
      saveData: JSON.parse(JSON.stringify(state)),
      savedAt: now,
      hqLevel: getHqLvl(state),
      version: SAVE_VERSION
    };
    const ref = fsMod.doc(db, 'saves', cloud.user.uid);
    await fsMod.setDoc(ref, payload, { merge: true });

    // Publish lightweight public leaderboard & PvP base snapshot (best-effort so private save never fails)
    try {
      const { leaderboardDoc, pvpBaseDoc } = buildPublicSnapshots(now);
      await Promise.all([
        fsMod.setDoc(fsMod.doc(db, 'leaderboard', cloud.user.uid), leaderboardDoc, { merge: true }),
        fsMod.setDoc(fsMod.doc(db, 'pvp_bases', cloud.user.uid), pvpBaseDoc, { merge: true })
      ]);
    } catch (_) {
      // Ignore public collection permission/network issues without breaking private save sync
    }

    cloud.lastSyncedAt = now;
    setStatus('synced');
    return true;
  } catch (err) {
    setStatus('error', friendlyAuthError(err));
    return false;
  }
}

/** Update Commander Callsign locally and publish to Cloud Sync + Leaderboard + PvP snapshot. */
export async function updateCommanderCallsign(rawName) {
  const clean = String(rawName || '').replace(/[<>]/g, '').trim().slice(0, 24);
  if (!clean || clean.length < 2) return { ok: false, error: 'Callsign must be 2–24 characters.' };
  state.commanderName = clean;
  saveGame(true);
  emit('changed');
  if (cloud.ready && cloud.user && !cloud.offline) {
    await syncNow(true).catch(() => {});
  }
  return { ok: true, name: clean };
}

const VALID_SORTS = ['powerScore', 'warpHighest', 'totalStars', 'pvpWins'];

/** Fetch top 25 commanders from Firestore `leaderboard` ordered by `sortBy` descending. */
export async function fetchLeaderboard(sortBy = 'powerScore', limitN = 25) {
  const field = VALID_SORTS.includes(sortBy) ? sortBy : 'powerScore';
  if (!cloud.ready) await initCloud().catch(() => {});
  if (!cloud.ready || !db || cloud.offline) {
    return { ok: false, offline: true, entries: [], sortBy: field };
  }
  try {
    const q = fsMod.query(
      fsMod.collection(db, 'leaderboard'),
      fsMod.orderBy(field, 'desc'),
      fsMod.limit(limitN)
    );
    const snap = await fsMod.getDocs(q);
    const entries = [];
    snap.forEach(d => {
      const data = d.data() || {};
      entries.push({
        uid: d.id,
        commanderName: data.commanderName || 'Commander',
        hqLevel: Number(data.hqLevel) || 1,
        warpHighest: Number(data.warpHighest) || 0,
        totalStars: Number(data.totalStars) || 0,
        pvpWins: Number(data.pvpWins) || 0,
        powerScore: Number(data.powerScore) || 0,
        updatedAt: Number(data.updatedAt) || 0
      });
    });
    return { ok: true, offline: false, entries, sortBy: field };
  } catch (err) {
    return { ok: false, offline: true, entries: [], sortBy: field, error: friendlyAuthError(err) };
  }
}

/**
 * Fetch real commander bases from Firestore `pvp_bases` (excluding current player's uid),
 * falling back to 3 built-in NPC rival commander bases when few real players exist or offline.
 */
export async function fetchPvpBases(limitN = 20) {
  const myUid = cloud.user ? cloud.user.uid : null;
  if (!cloud.ready) await initCloud().catch(() => {});
  let realBases = [];
  let offline = false;

  if (!cloud.ready || !db || cloud.offline) {
    offline = true;
  } else {
    try {
      const q = fsMod.query(
        fsMod.collection(db, 'pvp_bases'),
        fsMod.orderBy('powerScore', 'desc'),
        fsMod.limit(limitN)
      );
      const snap = await fsMod.getDocs(q);
      snap.forEach(d => {
        if (myUid && d.id === myUid) return;
        const data = d.data() || {};
        if (!Array.isArray(data.buildings) || data.buildings.length === 0) return;
        realBases.push({
          uid: d.id,
          isNpc: false,
          commanderName: data.commanderName || 'Rival Commander',
          callsignTag: 'Player Colony Snapshot',
          hqLevel: Number(data.hqLevel) || 1,
          powerScore: Number(data.powerScore) || 1000,
          buildings: data.buildings,
          updatedAt: Number(data.updatedAt) || 0
        });
      });
    } catch (_) {
      offline = true;
    }
  }

  // Always include built-in NPC rival bases as fallback when fewer than 3 real players exist
  const bases = realBases.length >= 3 ? realBases : [...realBases, ...NPC_RIVALS];
  return { ok: !offline, offline, realCount: realBases.length, bases };
}

/** Debounced 20-second auto-sync on routine state mutations. */
export function scheduleCloudSync() {
  if (!cloud.ready || !cloud.user || cloud.pendingConflict || cloud.offline) return;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => { syncNow().catch(() => {}); }, DEBOUNCE_MS);
}

// ---------------------------------------------------------------------------
// Auth actions called by UI modal
// ---------------------------------------------------------------------------
async function ensureReady() {
  if (!cloud.ready) await initCloud();
  if (!cloud.ready || !auth) return { ok: false, error: cloud.error || 'Cloud unavailable offline.' };
  return { ok: true };
}

export async function signInWithGoogle() {
  const r = await ensureReady();
  if (!r.ok) return r;
  try {
    const provider = new authMod.GoogleAuthProvider();
    await authMod.signInWithPopup(auth, provider);
    return { ok: true };
  } catch (err) {
    const msg = friendlyAuthError(err);
    setStatus(cloud.user ? 'synced' : 'guest', msg);
    return { ok: false, error: msg };
  }
}

export async function signInWithEmail(email, password) {
  const r = await ensureReady();
  if (!r.ok) return r;
  try {
    await authMod.signInWithEmailAndPassword(auth, email.trim(), password);
    return { ok: true };
  } catch (err) {
    const msg = friendlyAuthError(err);
    setStatus(cloud.user ? 'synced' : 'guest', msg);
    return { ok: false, error: msg };
  }
}

export async function signUpWithEmail(email, password) {
  const r = await ensureReady();
  if (!r.ok) return r;
  try {
    await authMod.createUserWithEmailAndPassword(auth, email.trim(), password);
    return { ok: true };
  } catch (err) {
    const msg = friendlyAuthError(err);
    setStatus(cloud.user ? 'synced' : 'guest', msg);
    return { ok: false, error: msg };
  }
}

export async function sendPasswordReset(email) {
  const r = await ensureReady();
  if (!r.ok) return r;
  if (!email || !email.trim()) return { ok: false, error: 'Enter your email address first.' };
  try {
    await authMod.sendPasswordResetEmail(auth, email.trim());
    return { ok: true };
  } catch (err) {
    return { ok: false, error: friendlyAuthError(err) };
  }
}

export async function signOutCloud() {
  if (!cloud.ready || !auth) return;
  try {
    if (cloud.user && !cloud.pendingConflict) await syncNow(true).catch(() => {});
    clearTimeout(debounceTimer);
    cloud.pendingConflict = null;
    await authMod.signOut(auth);
    notify('Signed out — continuing in Guest mode.', 'var(--gem)');
  } catch (err) {
    notify(friendlyAuthError(err), 'var(--danger)');
  }
}

// ---------------------------------------------------------------------------
// Auto-sync triggers on game bus
// ---------------------------------------------------------------------------
on('changed', () => scheduleCloudSync());
on('buildingDone', () => { syncNow().catch(() => {}); });
on('obstacleCleared', () => { syncNow().catch(() => {}); });
on('upgradeStarted', () => { syncNow().catch(() => {}); });
on('raidFinished', () => { syncNow().catch(() => {}); });
on('defenseFinished', () => { syncNow().catch(() => {}); });
