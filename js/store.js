import {
  firebaseConfig,
  isDemoMode
} from './firebase-config.js';

const DEMO_SQUAD_PREFIX = 'unlost_demo_squad_';
const DEMO_META_PREFIX = 'unlost_demo_meta_';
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

function demoMetaKey(code) {
  return `${DEMO_META_PREFIX}${code}`;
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
 * Fetches the current member list (`{ uid, ...data }`) once for `squads/{code}/members`.
 */
export async function fetchSquadMembersOnce(code) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) return [];

  if (storeMode === 'demo' || !db || !fsApi) {
    const existing = readJson(demoSquadKey(normalizedCode), null);
    return existing && typeof existing === 'object' ? Object.values(existing) : [];
  }

  try {
    const membersRef = fsApi.collection(db, 'squads', normalizedCode, 'members');
    const snap = await Promise.race([
      fsApi.getDocs(membersRef),
      new Promise((resolve) => setTimeout(() => resolve(null), 4000))
    ]);
    if (!snap) return [];
    const members = [];
    snap.forEach((docSnap) => {
      members.push({ uid: docSnap.id, ...docSnap.data() });
    });
    return members;
  } catch (err) {
    console.warn('Fetch squad members error:', err);
    return [];
  }
}

/**
 * Subscribes to live room metadata (`squads/{code}`) for `leaderUid`.
 * Returns an unsubscribe function.
 */
export function subscribeSquadMeta(code, onMeta) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) return () => {};

  if (storeMode === 'demo' || !db || !fsApi) {
    const emitMeta = () => {
      const meta = readJson(demoMetaKey(normalizedCode), null);
      onMeta({ leaderUid: meta?.leaderUid || null });
    };

    emitMeta();

    const onStorage = (ev) => {
      if (ev.key === demoMetaKey(normalizedCode)) {
        emitMeta();
      }
    };
    const onCustom = (ev) => {
      if (ev.detail?.code === normalizedCode) {
        emitMeta();
      }
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('unlost:demo-sync', onCustom);

    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('unlost:demo-sync', onCustom);
    };
  }

  const roomDoc = fsApi.doc(db, 'squads', normalizedCode);
  return fsApi.onSnapshot(
    roomDoc,
    (docSnap) => {
      const data = docSnap.exists() ? docSnap.data() : null;
      onMeta({ leaderUid: data?.leaderUid || null });
    },
    (err) => {
      console.warn('Squad room snapshot error:', err);
    }
  );
}

/**
 * Creates `squads/{code}` explicitly with `{ leaderUid, createdAt, updatedAt }`
 * (or initializes local demo room metadata and squad map).
 */
export async function createSquadRoom(code, leaderUid) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode || !leaderUid) return { ok: false };

  const now = Date.now();
  const payload = { leaderUid, createdAt: now, updatedAt: now };

  if (storeMode === 'demo' || !db || !fsApi) {
    writeJson(demoMetaKey(normalizedCode), payload);
    ensureDemoSquad(normalizedCode);
    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { ok: true };
  }

  const roomDoc = fsApi.doc(db, 'squads', normalizedCode);
  const writePromise = fsApi.setDoc(roomDoc, payload, { merge: true });

  if (!navigator.onLine) {
    writePromise.catch(() => {});
    return { ok: true, queued: true };
  }

  try {
    await Promise.race([
      writePromise,
      new Promise((resolve) => setTimeout(resolve, 4000))
    ]);
    return { ok: true };
  } catch (err) {
    console.warn('Create squad room error:', err);
    return { ok: false, error: err };
  }
}

/**
 * Checks whether `squads/{code}` explicitly exists.
 */
export async function checkSquadExists(code) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) return { exists: false };

  if (storeMode === 'demo' || !db || !fsApi) {
    return { exists: Boolean(readJson(demoMetaKey(normalizedCode), null)) };
  }

  if (!navigator.onLine) {
    return { exists: false, offline: true };
  }

  const TIMEOUT = Symbol('timeout');
  try {
    const docSnap = await Promise.race([
      fsApi.getDoc(fsApi.doc(db, 'squads', normalizedCode)),
      new Promise((resolve) => setTimeout(() => resolve(TIMEOUT), 4000))
    ]);
    if (docSnap === TIMEOUT) {
      return { exists: false, error: true };
    }
    return { exists: Boolean(docSnap && docSnap.exists()) };
  } catch (err) {
    console.warn('Check squad exists error:', err);
    return { exists: false, error: true };
  }
}

/**
 * Persists the squad leader UID on `squads/{code}` (or local demo metadata).
 */
export async function setSquadLeader(code, leaderUid) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode || !leaderUid) return;

  const payload = { leaderUid, updatedAt: Date.now() };

  if (storeMode === 'demo' || !db || !fsApi) {
    writeJson(demoMetaKey(normalizedCode), payload);
    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return;
  }

  const roomDoc = fsApi.doc(db, 'squads', normalizedCode);
  const writePromise = fsApi.setDoc(roomDoc, payload, { merge: true });

  if (!navigator.onLine) {
    writePromise.catch(() => {});
    return;
  }

  try {
    await Promise.race([
      writePromise,
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);
  } catch (err) {
    console.warn('Set squad leader error:', err);
  }
}

/**
 * Removes a member from `squads/{code}/members/{targetUid}` (or local demo squad).
 */
export async function removeSquadMember(code, targetUid) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode || !targetUid) return { ok: false };

  if (storeMode === 'demo' || !db || !fsApi) {
    const membersMap = ensureDemoSquad(normalizedCode);
    delete membersMap[targetUid];
    writeJson(demoSquadKey(normalizedCode), membersMap);

    const remainingQueue = getDemoQueue().filter(
      (item) => !(item.code === normalizedCode && item.uid === targetUid)
    );
    writeJson(DEMO_QUEUE_KEY, remainingQueue);

    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { ok: true };
  }

  const memberDoc = fsApi.doc(db, 'squads', normalizedCode, 'members', targetUid);
  const deletePromise = fsApi.deleteDoc(memberDoc);

  if (!navigator.onLine) {
    deletePromise.catch(() => {});
    return { ok: true, queued: true };
  }

  try {
    await Promise.race([
      deletePromise,
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);
    return { ok: true };
  } catch (err) {
    console.warn('Remove member error:', err);
    return { ok: false, error: err };
  }
}

/**
 * Deletes the leaving member from `squads/{code}/members/{uid}` and deletes
 * the parent room doc `squads/{code}` if no members remain.
 */
export async function leaveSquadMember(code, uid) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode || !uid) return { ok: false };

  if (storeMode === 'demo' || !db || !fsApi) {
    const membersMap = ensureDemoSquad(normalizedCode);
    delete membersMap[uid];

    const remainingQueue = getDemoQueue().filter(
      (item) => !(item.code === normalizedCode && item.uid === uid)
    );
    writeJson(DEMO_QUEUE_KEY, remainingQueue);

    if (Object.keys(membersMap).length === 0) {
      try {
        localStorage.removeItem(demoSquadKey(normalizedCode));
        localStorage.removeItem(demoMetaKey(normalizedCode));
      } catch {
        // Ignore storage removal errors
      }
    } else {
      writeJson(demoSquadKey(normalizedCode), membersMap);
    }

    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { ok: true };
  }

  const memberDoc = fsApi.doc(db, 'squads', normalizedCode, 'members', uid);
  const deleteMemberPromise = fsApi.deleteDoc(memberDoc);

  if (!navigator.onLine) {
    deleteMemberPromise.catch(() => {});
    return { ok: true, queued: true };
  }

  try {
    await Promise.race([
      deleteMemberPromise,
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);

    const membersSnap = await Promise.race([
      fsApi.getDocs(fsApi.collection(db, 'squads', normalizedCode, 'members')),
      new Promise((resolve) => setTimeout(() => resolve(null), 2500))
    ]);

    if (membersSnap && membersSnap.empty) {
      await Promise.race([
        fsApi.deleteDoc(fsApi.doc(db, 'squads', normalizedCode)),
        new Promise((resolve) => setTimeout(resolve, 2500))
      ]);
    }
    return { ok: true };
  } catch (err) {
    console.warn('Leave squad cleanup error:', err);
    return { ok: false, error: err };
  }
}

/**
 * Writes a compact ~60-byte ping `{ name, lat, lng, status, battery, ts }`
 * to `squads/{code}/members/{uid}`. Queues offline and auto-syncs on reconnect.
 */
export async function pingMember(code, uid, payload) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  const compactPayload = {
    name: String(payload.name || 'Anon').slice(0, 18),
    lat: Number.isFinite(payload.lat) ? Number(payload.lat.toFixed(6)) : null,
    lng: Number.isFinite(payload.lng) ? Number(payload.lng.toFixed(6)) : null,
    status: String(payload.status || 'Mainstage'),
    battery: Number.isFinite(payload.battery) ? Math.round(payload.battery) : null,
    ts: Number(payload.ts || Date.now())
  };
  if (Number.isFinite(payload.joinedAt)) {
    compactPayload.joinedAt = Number(payload.joinedAt);
  }

  if (storeMode === 'demo' || !db || !fsApi) {
    const membersMap = ensureDemoSquad(normalizedCode);
    membersMap[uid] = { ...(membersMap[uid] || {}), uid, ...compactPayload };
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
 * Asks a squadmate to ping their spot by merging `{ pingRequest: { from, ts } }`
 * onto `squads/{code}/members/{targetUid}` (or local demo squad).
 */
export async function requestMemberPing(code, targetUid, fromName) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode || !targetUid) return { ok: false };

  const pingRequest = {
    from: String(fromName || 'Squadmate').slice(0, 18),
    ts: Date.now()
  };

  if (storeMode === 'demo' || !db || !fsApi) {
    const membersMap = ensureDemoSquad(normalizedCode);
    if (!membersMap[targetUid]) return { ok: false };
    membersMap[targetUid] = { ...membersMap[targetUid], pingRequest };
    writeJson(demoSquadKey(normalizedCode), membersMap);
    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { ok: true };
  }

  const memberDoc = fsApi.doc(db, 'squads', normalizedCode, 'members', targetUid);
  const writePromise = fsApi.setDoc(memberDoc, { pingRequest }, { merge: true });

  if (!navigator.onLine) {
    writePromise.catch(() => {});
    return { ok: true, queued: true };
  }

  try {
    await Promise.race([
      writePromise,
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);
    return { ok: true };
  } catch (err) {
    console.warn('Request ping error:', err);
    return { ok: false, error: err };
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
