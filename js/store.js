import {
  firebaseConfig,
  isDemoMode
} from './firebase-config.js';

const DEMO_SQUAD_PREFIX = 'unlost_demo_squad_';
const DEMO_QUEUE_KEY = 'unlost_demo_queue_v1';

const FIRESTORE_CDN = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
const FIREBASE_APP_CDN = 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';

let storeMode = isDemoMode() ? 'demo' : 'firebase';
let db = null;
let fsApi = null;
let initPromise = null;

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues in restricted browsing modes
  }
}

function demoSquadKey(code) {
  return `${DEMO_SQUAD_PREFIX}${code}`;
}

function ensureDemoSquad(code) {
  const key = demoSquadKey(code);
  const existing = readJson(key, null);
  if (existing && typeof existing === 'object') {
    return existing;
  }
  const empty = {};
  writeJson(key, empty);
  return empty;
}

function getDemoQueue() {
  const queue = readJson(DEMO_QUEUE_KEY, []);
  return Array.isArray(queue) ? queue : [];
}

/**
 * Returns 'demo' or 'firebase'.
 */
export function getStoreMode() {
  return storeMode;
}

/**
 * Initializes Firestore with persistent local offline cache, or activates
 * Local Demo Mode when Firebase keys are still placeholders.
 */
export async function initStore() {
  if (initPromise) return initPromise;

  initPromise = (async () => {
    if (isDemoMode()) {
      storeMode = 'demo';
      return { mode: 'demo' };
    }

    try {
      const [appMod, firestoreMod] = await Promise.all([
        import(FIREBASE_APP_CDN),
        import(FIRESTORE_CDN)
      ]);

      const app = appMod.getApps().length
        ? appMod.getApp()
        : appMod.initializeApp(firebaseConfig);

      try {
        db = firestoreMod.initializeFirestore(app, {
          localCache: firestoreMod.persistentLocalCache({
            tabManager: firestoreMod.persistentMultipleTabManager()
          })
        });
      } catch {
        // Fallback if multi-tab IndexedDB persistence is unavailable
        db = firestoreMod.initializeFirestore(app, {
          localCache: firestoreMod.persistentLocalCache()
        });
      }

      fsApi = firestoreMod;
      storeMode = 'firebase';
      return { mode: 'firebase' };
    } catch (err) {
      console.warn('Firestore init unavailable, falling back to Local Demo Mode:', err);
      storeMode = 'demo';
      return { mode: 'demo' };
    }
  })();

  return initPromise;
}

/**
 * Subscribes to live squad member updates for `squads/{code}/members`.
 * Returns an unsubscribe function.
 */
export function subscribeSquad(code, onUpdate) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) return () => {};

  if (storeMode === 'demo' || !db || !fsApi) {
    const emitDemo = () => {
      const membersMap = ensureDemoSquad(normalizedCode);
      const list = Object.values(membersMap);
      const pendingCount = getDemoQueue().filter((item) => item.code === normalizedCode).length;
      onUpdate({ members: list, hasPendingWrites: pendingCount > 0, pendingCount });
    };

    emitDemo();

    const onStorage = (ev) => {
      if (ev.key === demoSquadKey(normalizedCode) || ev.key === DEMO_QUEUE_KEY) {
        emitDemo();
      }
    };
    const onCustom = (ev) => {
      if (ev.detail?.code === normalizedCode) {
        emitDemo();
      }
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('unlost:demo-sync', onCustom);

    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('unlost:demo-sync', onCustom);
    };
  }

  const membersRef = fsApi.collection(db, 'squads', normalizedCode, 'members');
  return fsApi.onSnapshot(
    membersRef,
    { includeMetadataChanges: true },
    (snapshot) => {
      const members = [];
      snapshot.forEach((docSnap) => {
        members.push({ uid: docSnap.id, ...docSnap.data() });
      });
      onUpdate({
        members,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
        pendingCount: snapshot.metadata.hasPendingWrites ? 1 : 0
      });
    },
    (err) => {
      console.warn('Squad snapshot error:', err);
    }
  );
}

/**
 * Writes a compact ~60-byte ping `{ name, lat, lng, status, battery, ts }`
 * to `squads/{code}/members/{uid}`. Queues offline and auto-syncs on reconnect.
 */
export async function pingMember(code, uid, payload) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  const compactPayload = {
    name: String(payload.name || 'Anon').slice(0, 18),
    lat: Number(payload.lat.toFixed(6)),
    lng: Number(payload.lng.toFixed(6)),
    status: String(payload.status || 'Mainstage'),
    battery: Number.isFinite(payload.battery) ? Math.round(payload.battery) : null,
    ts: Number(payload.ts || Date.now())
  };

  if (storeMode === 'demo' || !db || !fsApi) {
    const membersMap = ensureDemoSquad(normalizedCode);
    membersMap[uid] = { uid, ...compactPayload };
    writeJson(demoSquadKey(normalizedCode), membersMap);

    let queued = false;
    if (!navigator.onLine) {
      const queue = getDemoQueue().filter(
        (item) => !(item.code === normalizedCode && item.uid === uid)
      );
      queue.push({ code: normalizedCode, uid, ts: compactPayload.ts });
      writeJson(DEMO_QUEUE_KEY, queue);
      queued = true;
    }

    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { queued };
  }

  const memberDoc = fsApi.doc(db, 'squads', normalizedCode, 'members', uid);
  const writePromise = fsApi.setDoc(memberDoc, compactPayload, { merge: true });

  // When offline, do not block UI awaiting server ack — Firestore persistentLocalCache queues it.
  if (!navigator.onLine) {
    writePromise.catch(() => {});
    return { queued: true };
  }

  try {
    await Promise.race([
      writePromise,
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);
    return { queued: false };
  } catch {
    return { queued: true };
  }
}

/**
 * Flushes any simulated offline queue markers in Demo Mode when connectivity returns.
 */
export function flushDemoQueue(code) {
  if (storeMode !== 'demo') return 0;
  const queue = getDemoQueue();
  if (!queue.length) return 0;
  const count = code ? queue.filter((item) => item.code === code).length : queue.length;
  const remaining = code ? queue.filter((item) => item.code !== code) : [];
  writeJson(DEMO_QUEUE_KEY, remaining);
  if (code) {
    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code } }));
  }
  return count;
}
