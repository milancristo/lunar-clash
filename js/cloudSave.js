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
import { PLANETS, SAVE_KEY, SAVE_VERSION } from './config.js';
import { state, on, emit, notify, replaceState, migrate, saveGame, getHqLvl, applyOfflineProgress } from './state.js';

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

/** Upload current colony state to `saves/{uid}`. */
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
    cloud.lastSyncedAt = now;
    setStatus('synced');
    return true;
  } catch (err) {
    setStatus('error', friendlyAuthError(err));
    return false;
  }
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
