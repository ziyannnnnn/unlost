import {
  firebaseConfig,
  isDemoMode
} from './firebase-config.js';

const DEMO_SQUAD_PREFIX = 'unlost_demo_squad_';
const DEMO_META_PREFIX = 'unlost_demo_meta_';
const DEMO_QUEUE_KEY = 'unlost_demo_queue_v1';
const TTL_MS = 4 * 24 * 60 * 60 * 1000;

function makeExpiresAt() {
  const targetMs = Date.now() + TTL_MS;
  if (fsApi?.Timestamp?.fromMillis) {
    return fsApi.Timestamp.fromMillis(targetMs);
  }
  return targetMs;
}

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
 * Subscribes to live room metadata (`squads/{code}`) for `leaderUid`, `pins`, and `rally`.
 * Returns an unsubscribe function.
 */
export function subscribeSquadMeta(code, onMeta) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) return () => {};

  const normalizeMeta = (data) => ({
    leaderUid: data?.leaderUid || null,
    pins: data?.pins && typeof data.pins === 'object' ? data.pins : {},
    rally: data?.rally && typeof data.rally === 'object' ? data.rally : null
  });

  if (storeMode === 'demo' || !db || !fsApi) {
    const emitMeta = () => {
      const meta = readJson(demoMetaKey(normalizedCode), null);
      onMeta(normalizeMeta(meta));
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
      onMeta(normalizeMeta(data));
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
  const payload = { leaderUid, createdAt: now, updatedAt: now, expiresAt: makeExpiresAt() };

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

  const payload = { leaderUid, updatedAt: Date.now(), expiresAt: makeExpiresAt() };

  if (storeMode === 'demo' || !db || !fsApi) {
    const existing = readJson(demoMetaKey(normalizedCode), {}) || {};
    writeJson(demoMetaKey(normalizedCode), { ...existing, ...payload });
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
 * Writes a compact ping `{ name, lat, lng, acc, status, battery, ts, paused, lastWords, trail, expiresAt }`
 * to `squads/{code}/members/{uid}`. Queues offline and auto-syncs on reconnect.
 */
export async function pingMember(code, uid, payload) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  const paused = Boolean(payload.paused);
  const compactPayload = {
    name: String(payload.name || 'Anon').slice(0, 18),
    lat: paused ? null : (Number.isFinite(payload.lat) ? Number(payload.lat.toFixed(6)) : null),
    lng: paused ? null : (Number.isFinite(payload.lng) ? Number(payload.lng.toFixed(6)) : null),
    acc: paused ? null : (Number.isFinite(payload.acc) ? Math.max(0, Math.round(payload.acc)) : null),
    status: String(payload.status || 'Mainstage').slice(0, 24),
    battery: Number.isFinite(payload.battery) ? Math.round(payload.battery) : null,
    ts: Number(payload.ts || Date.now()),
    paused,
    expiresAt: makeExpiresAt()
  };
  if (Number.isFinite(payload.joinedAt)) {
    compactPayload.joinedAt = Number(payload.joinedAt);
  }
  if (typeof payload.lastWords === 'boolean') {
    compactPayload.lastWords = payload.lastWords;
  }
  if (Array.isArray(payload.trail)) {
    compactPayload.trail = payload.trail
      .filter((pt) => pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng))
      .slice(-5)
      .map((pt) => ({
        lat: Number(pt.lat.toFixed(6)),
        lng: Number(pt.lng.toFixed(6)),
        ts: Number(pt.ts || compactPayload.ts)
      }));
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
  const writePromise = fsApi.setDoc(
    memberDoc,
    { pingRequest, expiresAt: makeExpiresAt() },
    { merge: true }
  );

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
 * Sets or clears `{ seeking: { uid, ts } | null }` on `squads/{code}/members/{uid}`
 * so crewmates know who is actively heading toward whom.
 */
export async function setMemberSeeking(code, uid, seeking) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode || !uid) return { ok: false };

  const normalizedSeeking = seeking && seeking.uid
    ? { uid: String(seeking.uid), ts: Number(seeking.ts || Date.now()) }
    : null;

  if (storeMode === 'demo' || !db || !fsApi) {
    const membersMap = ensureDemoSquad(normalizedCode);
    if (!membersMap[uid]) return { ok: false };
    membersMap[uid] = { ...membersMap[uid], seeking: normalizedSeeking };
    writeJson(demoSquadKey(normalizedCode), membersMap);
    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { ok: true };
  }

  const memberDoc = fsApi.doc(db, 'squads', normalizedCode, 'members', uid);
  const writePromise = fsApi.setDoc(
    memberDoc,
    { seeking: normalizedSeeking, expiresAt: makeExpiresAt() },
    { merge: true }
  );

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
    console.warn('Set member seeking error:', err);
    return { ok: false, error: err };
  }
}

/**
 * Sets or clears `{ flare: { ts, mode } | null }` on `squads/{code}/members/{uid}`
 * so squadmates searching in radar know to look for the screen beacon.
 */
export async function setMemberFlare(code, uid, flare) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode || !uid) return { ok: false };

  const normalizedFlare = flare
    ? {
        ts: Number(flare.ts || Date.now()),
        mode: flare.mode === 'strobe' ? 'strobe' : 'steady'
      }
    : null;

  if (storeMode === 'demo' || !db || !fsApi) {
    const membersMap = ensureDemoSquad(normalizedCode);
    if (!membersMap[uid]) return { ok: false };
    membersMap[uid] = { ...membersMap[uid], flare: normalizedFlare };
    writeJson(demoSquadKey(normalizedCode), membersMap);
    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { ok: true };
  }

  const memberDoc = fsApi.doc(db, 'squads', normalizedCode, 'members', uid);
  const writePromise = fsApi.setDoc(
    memberDoc,
    { flare: normalizedFlare, expiresAt: makeExpiresAt() },
    { merge: true }
  );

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
    console.warn('Set member flare error:', err);
    return { ok: false, error: err };
  }
}

/**
 * Adds or updates a room-level shared pin on `squads/{code}` (`pins.{pinId}`).
 */
export async function addPin(code, pin) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode || !pin || !Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) {
    return { ok: false };
  }

  const allowedTypes = ['stage', 'rally', 'spot', 'locker', 'entrance', 'pickup', 'toilet', 'firstaid'];
  const type = allowedTypes.includes(pin.type) ? pin.type : 'spot';
  const pinId = String(pin.id || `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`)
    .replace(/[^a-zA-Z0-9_-]/g, '');
  const entry = {
    type,
    label: String(pin.label || type.toUpperCase()).trim().slice(0, 28) || type.toUpperCase(),
    lat: Number(pin.lat.toFixed(6)),
    lng: Number(pin.lng.toFixed(6)),
    by: String(pin.by || ''),
    ts: Number(pin.ts || Date.now())
  };

  if (storeMode === 'demo' || !db || !fsApi) {
    const existing = readJson(demoMetaKey(normalizedCode), {}) || {};
    const pins = existing.pins && typeof existing.pins === 'object' ? { ...existing.pins } : {};
    pins[pinId] = entry;
    writeJson(demoMetaKey(normalizedCode), { ...existing, pins, updatedAt: Date.now() });
    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { ok: true, id: pinId };
  }

  const roomDoc = fsApi.doc(db, 'squads', normalizedCode);
  const writePromise = fsApi.setDoc(
    roomDoc,
    { pins: { [pinId]: entry }, updatedAt: Date.now(), expiresAt: makeExpiresAt() },
    { merge: true }
  );

  if (!navigator.onLine) {
    writePromise.catch(() => {});
    return { ok: true, id: pinId, queued: true };
  }

  try {
    await Promise.race([
      writePromise,
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);
    return { ok: true, id: pinId };
  } catch (err) {
    console.warn('Add pin error:', err);
    return { ok: false, error: err };
  }
}

/**
 * Deletes a room-level shared pin from `squads/{code}` (`pins.{pinId}`).
 */
export async function removePin(code, pinId) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  const safeId = String(pinId || '').trim();
  if (!normalizedCode || !safeId) return { ok: false };

  if (storeMode === 'demo' || !db || !fsApi) {
    const existing = readJson(demoMetaKey(normalizedCode), {}) || {};
    const pins = existing.pins && typeof existing.pins === 'object' ? { ...existing.pins } : {};
    delete pins[safeId];
    writeJson(demoMetaKey(normalizedCode), { ...existing, pins, updatedAt: Date.now() });
    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { ok: true };
  }

  const roomDoc = fsApi.doc(db, 'squads', normalizedCode);
  const writePromise = fsApi.setDoc(
    roomDoc,
    { pins: { [safeId]: fsApi.deleteField() }, updatedAt: Date.now(), expiresAt: makeExpiresAt() },
    { merge: true }
  );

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
    console.warn('Remove pin error:', err);
    return { ok: false, error: err };
  }
}

/**
 * Sets or clears the single room-level rally point on `squads/{code}`.
 */
export async function setRallyPoint(code, rally) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) return { ok: false };

  const normalizedRally = rally && Number.isFinite(rally.lat) && Number.isFinite(rally.lng)
    ? {
        lat: Number(rally.lat.toFixed(6)),
        lng: Number(rally.lng.toFixed(6)),
        label: String(rally.label || 'Rally Point').trim().slice(0, 28) || 'Rally Point',
        ts: Number(rally.ts || Date.now()),
        by: String(rally.by || '')
      }
    : null;

  if (storeMode === 'demo' || !db || !fsApi) {
    const existing = readJson(demoMetaKey(normalizedCode), {}) || {};
    writeJson(demoMetaKey(normalizedCode), {
      ...existing,
      rally: normalizedRally,
      updatedAt: Date.now()
    });
    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { ok: true };
  }

  const roomDoc = fsApi.doc(db, 'squads', normalizedCode);
  const writePromise = fsApi.setDoc(
    roomDoc,
    { rally: normalizedRally, updatedAt: Date.now(), expiresAt: makeExpiresAt() },
    { merge: true }
  );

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
    console.warn('Set rally point error:', err);
    return { ok: false, error: err };
  }
}

/**
 * Sends a one-tap quick reply `{ msg: { text, to, ts } }` on the sender's member doc.
 */
export async function sendQuickReply(code, uid, text, to = 'all') {
  const normalizedCode = String(code || '').trim().toUpperCase();
  const cleanText = String(text || '').trim().slice(0, 40);
  if (!normalizedCode || !uid || !cleanText) return { ok: false };

  const msg = {
    text: cleanText,
    to: to === 'all' ? 'all' : String(to).slice(0, 36),
    ts: Date.now()
  };

  if (storeMode === 'demo' || !db || !fsApi) {
    const membersMap = ensureDemoSquad(normalizedCode);
    if (!membersMap[uid]) return { ok: false };
    membersMap[uid] = { ...membersMap[uid], msg, expiresAt: makeExpiresAt() };
    writeJson(demoSquadKey(normalizedCode), membersMap);
    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { ok: true };
  }

  const memberDoc = fsApi.doc(db, 'squads', normalizedCode, 'members', uid);
  const writePromise = fsApi.setDoc(
    memberDoc,
    { msg, expiresAt: makeExpiresAt() },
    { merge: true }
  );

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
    console.warn('Send quick reply error:', err);
    return { ok: false, error: err };
  }
}

/**
 * Deletes every member document in `squads/{code}/members` and then deletes `squads/{code}`.
 */
export async function endSquadRoom(code) {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode) return { ok: false };

  if (storeMode === 'demo' || !db || !fsApi) {
    try {
      localStorage.removeItem(demoSquadKey(normalizedCode));
      localStorage.removeItem(demoMetaKey(normalizedCode));
    } catch {
      // Ignore storage removal errors
    }
    const remainingQueue = getDemoQueue().filter((item) => item.code !== normalizedCode);
    writeJson(DEMO_QUEUE_KEY, remainingQueue);
    window.dispatchEvent(new CustomEvent('unlost:demo-sync', { detail: { code: normalizedCode } }));
    return { ok: true };
  }

  try {
    const membersSnap = await Promise.race([
      fsApi.getDocs(fsApi.collection(db, 'squads', normalizedCode, 'members')),
      new Promise((resolve) => setTimeout(() => resolve(null), 4000))
    ]);

    if (membersSnap) {
      const deletes = [];
      membersSnap.forEach((docSnap) => {
        deletes.push(fsApi.deleteDoc(docSnap.ref));
      });
      await Promise.race([
        Promise.all(deletes),
        new Promise((resolve) => setTimeout(resolve, 4000))
      ]);
    }

    await Promise.race([
      fsApi.deleteDoc(fsApi.doc(db, 'squads', normalizedCode)),
      new Promise((resolve) => setTimeout(resolve, 4000))
    ]);
    return { ok: true };
  } catch (err) {
    console.warn('End squad error:', err);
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
