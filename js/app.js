import {
  haversineDistance,
  formatDistance,
  calculateBearing,
  relativeArrowAngle,
  unwrapAngle,
  cardinalDirection,
  CompassController
} from './geo.js';
import {
  initStore,
  createSquadRoom,
  checkSquadExists,
  subscribeSquad,
  subscribeSquadMeta,
  setSquadLeader,
  removeSquadMember,
  leaveSquadMember,
  fetchSquadMembersOnce,
  pingMember,
  requestMemberPing,
  flushDemoQueue
} from './store.js';

const SESSION_KEY = 'unlost_session_v1';
const LAST_PING_REQ_KEY = 'unlost_last_ping_req_v1';
const PING_REQUEST_WINDOW_MS = 180_000;
const DEVICE_UID_KEY = 'unlost_device_uid_v1';
const CREATED_SQUADS_KEY = 'unlost_created_squads_v1';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AUTO_PING_MS = 600_000;
const FRESHNESS_TICK_MS = 10_000;
const STALE_THRESHOLD_MS = 15 * 60_000;

const STAGE_STATUSES = [
  'Mainstage',
  'Freedom',
  'CORE',
  'Crystal Garden',
  'Codex',
  'Papillon',
  'Moosebar',
  'Water',
  'Meet at Exit',
  'Lost'
];

const state = {
  session: null,
  members: [],
  myCoords: null,
  batteryLevel: null,
  unsubscribe: null,
  unsubscribeMeta: null,
  roomLeaderUid: null,
  leaderUid: null,
  hasSeenSelfInSquad: false,
  isLeavingVoluntarily: false,
  autoPingTimer: null,
  freshnessTimer: null,
  lastPingTs: null,
  hasPendingWrites: false,
  isPinging: false,
  activeTargetUid: null,
  deviceHeading: 0,
  compassState: 'idle',
  arrowVisualAngle: 0,
  ringVisualAngle: 0,
  toastTimer: null,
  lastFocusedBeforeRadar: null,
  viewMode: 'roster',
  map: null,
  mapMarkers: new Map(),
  mapHasAutoFit: false,
  knownMemberSnapshots: new Map(),
  newlyAddedUids: new Set(),
  updatedMemberUids: new Set(),
  pingRingTimer: null,
  audioCtx: null
};

const els = {
  lobbyView: document.getElementById('lobby-view'),
  inputNickname: document.getElementById('input-nickname'),
  btnCreateSquad: document.getElementById('btn-create-squad'),
  inputSquadCode: document.getElementById('input-squad-code'),
  btnJoinSquad: document.getElementById('btn-join-squad'),
  lobbyError: document.getElementById('lobby-error'),

  squadView: document.getElementById('squad-view'),
  btnCopyCode: document.getElementById('btn-copy-code'),
  headerSquadCode: document.getElementById('header-squad-code'),
  syncPill: document.getElementById('sync-pill'),
  syncLabel: document.getElementById('sync-label'),
  btnLeaveSquad: document.getElementById('btn-leave-squad'),

  squadCount: document.getElementById('squad-count'),
  squadList: document.getElementById('squad-list'),
  squadMapWrap: document.getElementById('squad-map-wrap'),
  squadMap: document.getElementById('squad-map'),
  mapNearbyBar: document.getElementById('map-nearby-bar'),
  btnMapCenter: document.getElementById('btn-map-center'),

  floatingStatusPanel: document.getElementById('floating-status-panel'),
  btnCloseStatusPanel: document.getElementById('btn-close-status-panel'),
  navBtnHome: document.getElementById('nav-btn-home'),
  navBtnRoster: document.getElementById('nav-btn-roster'),
  navBtnMap: document.getElementById('nav-btn-map'),
  navBtnStatus: document.getElementById('nav-btn-status'),
  navBtnPing: document.getElementById('nav-btn-ping'),

  compassOverlay: document.getElementById('compass-overlay'),
  btnCloseRadar: document.getElementById('btn-close-radar'),
  radarDial: document.getElementById('radar-dial'),
  radarCompassRing: document.getElementById('radar-compass-ring'),
  radarArrow: document.getElementById('radar-arrow'),
  radarName: document.getElementById('radar-name'),
  radarStatus: document.getElementById('radar-status'),
  radarAge: document.getElementById('radar-age'),
  radarBattery: document.getElementById('radar-battery'),
  radarDistance: document.getElementById('radar-distance'),
  radarBearing: document.getElementById('radar-bearing'),
  radarHeadingMeta: document.getElementById('radar-heading-meta'),
  btnEnableCompass: document.getElementById('btn-enable-compass'),
  btnRadarRefresh: document.getElementById('btn-radar-refresh'),
  btnRadarRequestPing: document.getElementById('btn-radar-request-ping'),
  btnRadarShareNudge: document.getElementById('btn-radar-share-nudge'),

  toast: document.getElementById('toast')
};

const compass = new CompassController(
  (heading) => {
    state.deviceHeading = heading;
    renderRadarGeometry();
    updateSelfMarkerHeading();
  },
  (status) => {
    state.compassState = status;
    updateCompassControls();
  }
);

function generateUid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID().slice(0, 12);
  }
  return `u_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function getDeviceUid() {
  try {
    const existing = localStorage.getItem(DEVICE_UID_KEY);
    if (existing) return existing;
    const created = generateUid();
    localStorage.setItem(DEVICE_UID_KEY, created);
    return created;
  } catch {
    return generateUid();
  }
}

function generateSquadCode() {
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.uid && parsed.name && parsed.code) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function saveSession(session) {
  state.session = session;
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors
  }
}

function clearSession() {
  state.session = null;
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

function loadCreatedSquads() {
  try {
    const raw = localStorage.getItem(CREATED_SQUADS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function recordCreatedSquad(code) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized) return;
  const list = loadCreatedSquads().filter((item) => item !== normalized);
  list.push(normalized);
  try {
    localStorage.setItem(CREATED_SQUADS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

function removeCreatedSquad(code) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized) return;
  const list = loadCreatedSquads().filter((item) => item !== normalized);
  try {
    localStorage.setItem(CREATED_SQUADS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

function showToast(message) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2600);
}

function buildInviteUrl(code) {
  const origin = window.location.origin;
  if (!code || !origin || origin === 'null') return code || '';
  return `${origin}${window.location.pathname}?squad=${encodeURIComponent(code)}`;
}

function unlockAudio() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  try {
    if (!state.audioCtx) state.audioCtx = new Ctx();
    if (state.audioCtx.state === 'suspended') {
      state.audioCtx.resume().catch(() => {});
    }
  } catch {
    state.audioCtx = null;
  }
}

function playRadarAlertTone() {
  const ctx = state.audioCtx;
  if (!ctx || ctx.state !== 'running') return;
  const start = ctx.currentTime + 0.02;
  const notes = [
    { freq: 1318.5, at: 0 },
    { freq: 987.8, at: 0.18 },
    { freq: 1318.5, at: 0.42 },
    { freq: 987.8, at: 0.6 }
  ];
  for (const { freq, at } of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, start + at);
    gain.gain.setValueAtTime(0.0001, start + at);
    gain.gain.exponentialRampToValueAtTime(0.18, start + at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + at + 0.16);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start + at);
    osc.stop(start + at + 0.18);
  }
}

function loadLastHandledPingRequestTs() {
  const raw = Number(localStorage.getItem(LAST_PING_REQ_KEY));
  return Number.isFinite(raw) ? raw : 0;
}

function saveLastHandledPingRequestTs(ts) {
  try {
    localStorage.setItem(LAST_PING_REQ_KEY, String(ts));
  } catch {
    // Ignore storage errors
  }
}

function handleIncomingPingRequest(members) {
  const self = members.find((m) => m.uid === state.session?.uid);
  const req = self?.pingRequest;
  if (!req || !Number.isFinite(req.ts)) return;
  if (req.ts <= loadLastHandledPingRequestTs()) return;
  if (Date.now() - req.ts >= PING_REQUEST_WINDOW_MS) return;

  saveLastHandledPingRequestTs(req.ts);
  navigator.vibrate?.([300, 150, 300, 150, 500]);
  playRadarAlertTone();
  showToast(`${req.from || 'Squadmate'} is looking for you — pinging`);
  performPing({ silent: true, showSyncToast: false });
}

async function sendPingRequest(targetUid) {
  if (!state.session?.code || !targetUid) return;
  const target = state.members.find((m) => m.uid === targetUid);
  const targetName = target?.name || 'squadmate';
  const res = await requestMemberPing(state.session.code, targetUid, state.session.name);
  showToast(res?.ok === false ? 'Could not send ping request' : `Ping request sent to ${targetName}`);
}

async function shareNudgeLink() {
  if (!state.session?.code) return;
  const inviteUrl = buildInviteUrl(state.session.code);
  const text = `${state.session.name} is looking for you on UNLOST — open to ping your spot: ${inviteUrl}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'UNLOST', text });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    showToast('Nudge link copied');
  } catch {
    showToast(inviteUrl);
  }
}

function showLobbyError(msg) {
  if (!els.lobbyError) return;
  if (!msg) {
    els.lobbyError.hidden = true;
    els.lobbyError.textContent = '';
    return;
  }
  els.lobbyError.textContent = msg;
  els.lobbyError.hidden = false;
}

function formatAge(ts) {
  if (!Number.isFinite(ts)) return 'No ping';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

function isStale(ts) {
  if (!Number.isFinite(ts)) return true;
  return Date.now() - ts > STALE_THRESHOLD_MS;
}

async function initBatteryMonitor() {
  if (typeof navigator.getBattery !== 'function') return;
  try {
    const battery = await navigator.getBattery();
    const update = () => {
      state.batteryLevel = Math.round(battery.level * 100);
    };
    update();
    battery.addEventListener('levelchange', update);
  } catch {
    state.batteryLevel = null;
  }
}

/**
 * Reads the device's real GPS coordinates anywhere in the world.
 * Shows a permission toast and resolves null if geolocation is unavailable or denied.
 */
function acquirePosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      showToast('GPS permission needed — allow location access');
      resolve(null);
      return;
    }

    let settled = false;
    const finish = (coords) => {
      if (settled) return;
      settled = true;
      resolve(coords);
    };

    const guardTimer = setTimeout(() => {
      showToast('GPS permission needed — allow location access');
      finish(null);
    }, 10_500);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(guardTimer);
        finish({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 0),
          source: 'gps'
        });
      },
      () => {
        clearTimeout(guardTimer);
        showToast('GPS permission needed — allow location access');
        finish(null);
      },
      {
        enableHighAccuracy: true,
        timeout: 10_000,
        maximumAge: 10_000
      }
    );
  });
}

function updateSyncIndicator() {
  const offline = !navigator.onLine;
  els.syncPill?.classList.toggle('is-offline', offline);
  els.syncPill?.classList.toggle('is-queued', !offline && state.hasPendingWrites);

  if (!els.syncLabel) return;
  if (offline) {
    els.syncLabel.textContent = 'OFFLINE';
  } else if (state.hasPendingWrites) {
    els.syncLabel.textContent = 'SYNCING';
  } else {
    els.syncLabel.textContent = 'LIVE';
  }
}

function renderStatusChips() {
  const activeStatus = state.session?.status || 'Mainstage';
  const panelChips = els.floatingStatusPanel
    ? els.floatingStatusPanel.querySelectorAll('.status-chip')
    : [];

  for (const chip of panelChips) {
    const isSelected = chip.dataset.status === activeStatus;
    chip.classList.toggle('is-active', isSelected);
    chip.setAttribute('aria-checked', isSelected ? 'true' : 'false');
  }
}

function setStatusPanelOpen(open, { restoreFocus = false } = {}) {
  if (!els.floatingStatusPanel) return;
  const shouldOpen = Boolean(open);
  els.floatingStatusPanel.hidden = !shouldOpen;
  if (els.navBtnStatus) {
    els.navBtnStatus.classList.toggle('is-active', shouldOpen);
    els.navBtnStatus.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
  }

  if (shouldOpen) {
    const targetChip = els.floatingStatusPanel.querySelector('.status-chip.is-active')
      || els.floatingStatusPanel.querySelector('.status-chip');
    targetChip?.focus();
  } else if (restoreFocus) {
    els.navBtnStatus?.focus();
  }
}

function selectStatus(nextStatus) {
  if (!state.session || !STAGE_STATUSES.includes(nextStatus)) return;
  navigator.vibrate?.(12);
  saveSession({ ...state.session, status: nextStatus });
  renderStatusChips();
  setStatusPanelOpen(false);
  performPing({ silent: true, showSyncToast: true });
}

function resolveLeaderUid() {
  if (state.roomLeaderUid) return state.roomLeaderUid;
  if (!state.members.length) return null;

  const byJoin = [...state.members].sort((a, b) => {
    const aTime = Number.isFinite(a.joinedAt) ? a.joinedAt : (Number.isFinite(a.ts) ? a.ts : Infinity);
    const bTime = Number.isFinite(b.joinedAt) ? b.joinedAt : (Number.isFinite(b.ts) ? b.ts : Infinity);
    if (aTime !== bTime) return aTime - bTime;
    return String(a.uid || '').localeCompare(String(b.uid || ''));
  });
  return byJoin[0]?.uid || null;
}

function createMemberCard(member, index = 0) {
  const isSelf = member.uid === state.session?.uid;
  const isLeader = member.uid === state.leaderUid;
  const canRemove = state.session?.uid === state.leaderUid && !isSelf;
  const stale = isStale(member.ts);
  const lost = member.status === 'Lost';
  const isEntering = state.newlyAddedUids.has(member.uid);
  const isUpdated = !isEntering && state.updatedMemberUids.has(member.uid);

  const card = document.createElement('div');
  if (!isSelf) {
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.dataset.uid = member.uid;
    card.setAttribute('aria-label', `Lock compass onto ${member.name}`);
  }

  card.className = 'member-card glass-surface';
  if (isSelf) card.classList.add('is-self');
  if (stale) card.classList.add('is-stale');
  if (lost) card.classList.add('is-lost');
  if (isEntering) {
    card.classList.add('is-entering');
    card.style.setProperty('--card-index', String(Math.min(index, 8)));
  } else if (isUpdated) {
    card.classList.add('is-updated');
  }

  const topRow = document.createElement('div');
  topRow.className = 'member-top';

  const nameWrap = document.createElement('div');
  nameWrap.className = 'member-name-wrap';

  const nameEl = document.createElement('span');
  nameEl.className = 'member-name';
  nameEl.textContent = member.name || 'Anon';
  nameWrap.appendChild(nameEl);

  if (isSelf) {
    const youTag = document.createElement('span');
    youTag.className = 'you-tag';
    youTag.textContent = 'YOU';
    nameWrap.appendChild(youTag);
  }

  if (isLeader) {
    const leaderTag = document.createElement('span');
    leaderTag.className = 'leader-tag';
    leaderTag.textContent = 'LEADER';
    nameWrap.appendChild(leaderTag);
  }

  const statusPill = document.createElement('span');
  statusPill.className = 'member-status-pill';
  if (lost) statusPill.classList.add('is-lost');
  statusPill.textContent = member.status || 'Mainstage';

  topRow.append(nameWrap, statusPill);

  const bottomRow = document.createElement('div');
  bottomRow.className = 'member-bottom';

  const metrics = document.createElement('div');
  metrics.className = 'member-metrics';

  const distEl = document.createElement('span');
  distEl.className = 'member-distance';
  if (isSelf) {
    distEl.textContent = 'This device';
  } else if (state.myCoords && Number.isFinite(member.lat) && Number.isFinite(member.lng)) {
    const dist = haversineDistance(state.myCoords.lat, state.myCoords.lng, member.lat, member.lng);
    distEl.textContent = formatDistance(dist);
  } else {
    distEl.textContent = '-- m';
  }

  const dotSep = document.createElement('span');
  dotSep.textContent = '·';
  dotSep.setAttribute('aria-hidden', 'true');

  const ageEl = document.createElement('span');
  ageEl.className = 'member-age';
  if (stale) ageEl.classList.add('is-stale-text');
  ageEl.textContent = formatAge(member.ts);

  metrics.append(distEl, dotSep, ageEl);

  const rightMeta = document.createElement('div');
  rightMeta.className = 'member-right-meta';

  const battEl = document.createElement('span');
  battEl.className = 'battery-pill';
  if (Number.isFinite(member.battery)) {
    if (member.battery <= 15) battEl.classList.add('is-low');
    battEl.textContent = `${member.battery}%`;
  } else {
    battEl.textContent = '--%';
  }
  rightMeta.appendChild(battEl);

  if (!isSelf) {
    const nudgeBtn = document.createElement('button');
    nudgeBtn.type = 'button';
    nudgeBtn.className = 'member-nudge-btn';
    nudgeBtn.dataset.requestPingUid = member.uid;
    nudgeBtn.setAttribute('aria-label', `Request ping from ${member.name || 'member'}`);
    nudgeBtn.textContent = 'NUDGE';
    rightMeta.appendChild(nudgeBtn);
  }

  if (canRemove) {
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'member-remove-btn';
    removeBtn.dataset.removeUid = member.uid;
    removeBtn.setAttribute('aria-label', `Remove ${member.name || 'member'}`);
    removeBtn.textContent = 'REMOVE';
    rightMeta.appendChild(removeBtn);
  }

  if (!isSelf) {
    const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chevron.setAttribute('viewBox', '0 0 16 16');
    chevron.setAttribute('fill', 'none');
    chevron.setAttribute('aria-hidden', 'true');
    chevron.classList.add('radar-chevron');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M6 3.5L10.5 8L6 12.5');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.6');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    chevron.appendChild(path);
    rightMeta.appendChild(chevron);
  }

  bottomRow.append(metrics, rightMeta);
  card.append(topRow, bottomRow);
  return card;
}

function renderSquadList() {
  const sorted = [...state.members].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  if (els.squadCount) {
    els.squadCount.textContent = `${sorted.length} ACTIVE`;
  }
  if (!els.squadList) return;

  els.squadList.innerHTML = '';
  if (sorted.length === 0) {
    state.newlyAddedUids.clear();
    state.updatedMemberUids.clear();
    const empty = document.createElement('div');
    empty.className = 'empty-card glass-surface';
    empty.textContent = 'No pings yet. Tap PING to broadcast your location.';
    els.squadList.appendChild(empty);
    return;
  }

  const fragment = document.createDocumentFragment();
  sorted.forEach((member, idx) => {
    fragment.appendChild(createMemberCard(member, idx));
  });
  els.squadList.appendChild(fragment);
  state.newlyAddedUids.clear();
  state.updatedMemberUids.clear();
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[ch]);
}

function ensureMapInitialized() {
  if (state.map || typeof window.L === 'undefined' || !els.squadMap) return;

  const hasCoords = state.myCoords && Number.isFinite(state.myCoords.lat) && Number.isFinite(state.myCoords.lng);
  const initialCenter = hasCoords ? [state.myCoords.lat, state.myCoords.lng] : [0, 0];
  const initialZoom = hasCoords ? 17 : 2;
  if (hasCoords) {
    state.mapHasAutoFit = true;
  }

  const map = window.L.map(els.squadMap, {
    zoomControl: true,
    attributionControl: true
  }).setView(initialCenter, initialZoom);

  window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);

  state.map = map;
}

function buildSelfIcon(heading) {
  const deg = Number.isFinite(heading) ? heading : 0;
  return window.L.divIcon({
    className: 'unlost-marker-icon',
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    html: `
      <div class="map-marker is-self" aria-label="Your location">
        <div class="map-self-rotator" style="transform: rotate(${deg.toFixed(1)}deg)">
          <svg width="20" height="22" viewBox="0 0 20 22" aria-hidden="true">
            <polygon points="10,2 19,20 10,16 1,20" fill="#F2F2F2"/>
          </svg>
        </div>
      </div>
    `
  });
}

function buildMemberIcon(member, dist) {
  const lost = member.status === 'Lost';
  const stale = isStale(member.ts);
  const nameText = escapeHtml((member.name || 'ANON').toUpperCase());
  const distText = Number.isFinite(dist)
    ? escapeHtml(formatDistance(dist).replace(/\s+/g, '').toUpperCase())
    : '--';
  const fill = lost ? '#FF1A1A' : '#0A0A0A';
  const stroke = lost ? '#FF1A1A' : '#F2F2F2';

  return window.L.divIcon({
    className: 'unlost-marker-icon',
    iconSize: [120, 48],
    iconAnchor: [60, 18],
    html: `
      <div class="map-marker${lost ? ' is-lost' : ''}${stale ? ' is-stale' : ''}">
        <svg class="map-member-tri" width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
          <polygon points="10,2 18,18 2,18" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
        </svg>
        <span class="map-marker-tag">${nameText} · ${distText}</span>
      </div>
    `
  });
}

function updateSelfMarkerHeading() {
  const selfKey = state.session?.uid || '__self__';
  const marker = state.mapMarkers.get(selfKey);
  if (!marker) return;
  const el = marker.getElement();
  const rotator = el?.querySelector('.map-self-rotator');
  if (rotator) {
    rotator.style.transform = `rotate(${state.deviceHeading.toFixed(1)}deg)`;
  }
}

function recenterMap(animate = true) {
  if (!state.map || typeof window.L === 'undefined') return;
  const points = [];
  if (state.myCoords && Number.isFinite(state.myCoords.lat) && Number.isFinite(state.myCoords.lng)) {
    points.push([state.myCoords.lat, state.myCoords.lng]);
  }
  for (const member of state.members) {
    if (Number.isFinite(member.lat) && Number.isFinite(member.lng)) {
      points.push([member.lat, member.lng]);
    }
  }

  if (points.length === 0) {
    state.map.setView([0, 0], 2, { animate });
  } else if (points.length === 1) {
    state.map.setView(points[0], 17, { animate });
  } else {
    state.map.fitBounds(window.L.latLngBounds(points), {
      padding: [48, 48],
      maxZoom: 18,
      animate
    });
  }
}

function renderSquadMap() {
  if (state.viewMode !== 'map' || !state.map || typeof window.L === 'undefined') return;

  const selfUid = state.session?.uid || '__self__';
  const activeKeys = new Set();

  const selfMember = state.members.find((m) => m.uid === selfUid);
  const selfPos = state.myCoords
    || (selfMember && Number.isFinite(selfMember.lat) && Number.isFinite(selfMember.lng)
      ? { lat: selfMember.lat, lng: selfMember.lng }
      : null);

  if (selfPos) {
    activeKeys.add(selfUid);
    const existingSelf = state.mapMarkers.get(selfUid);
    if (existingSelf) {
      existingSelf.setLatLng([selfPos.lat, selfPos.lng]);
      updateSelfMarkerHeading();
    } else {
      const marker = window.L.marker([selfPos.lat, selfPos.lng], {
        icon: buildSelfIcon(state.deviceHeading),
        zIndexOffset: 500,
        interactive: false
      }).addTo(state.map);
      state.mapMarkers.set(selfUid, marker);
    }
  }

  let closestNearby = null;
  let closestDist = Infinity;

  for (const member of state.members) {
    if (member.uid === selfUid) continue;
    if (!Number.isFinite(member.lat) || !Number.isFinite(member.lng)) continue;

    activeKeys.add(member.uid);
    const dist = selfPos
      ? haversineDistance(selfPos.lat, selfPos.lng, member.lat, member.lng)
      : null;

    if (dist !== null && dist <= 50 && dist < closestDist) {
      closestDist = dist;
      closestNearby = member;
    }

    const icon = buildMemberIcon(member, dist);
    const existing = state.mapMarkers.get(member.uid);
    if (existing) {
      existing.setLatLng([member.lat, member.lng]);
      existing.setIcon(icon);
    } else {
      const marker = window.L.marker([member.lat, member.lng], {
        icon,
        riseOnHover: true
      }).addTo(state.map);
      marker.on('click', () => openRadarOverlay(member.uid));
      state.mapMarkers.set(member.uid, marker);
    }
  }

  for (const [key, marker] of state.mapMarkers.entries()) {
    if (!activeKeys.has(key)) {
      marker.remove();
      state.mapMarkers.delete(key);
    }
  }

  if (closestNearby && Number.isFinite(closestDist)) {
    const label = `${escapeHtml((closestNearby.name || 'MEMBER').toUpperCase())} IS ${Math.round(closestDist)}M AWAY — SWITCH TO COMPASS`;
    els.mapNearbyBar.innerHTML = `<button type="button" class="map-nearby-btn${closestNearby.status === 'Lost' ? ' is-lost' : ''}" data-uid="${escapeHtml(closestNearby.uid)}">${label}</button>`;
    els.mapNearbyBar.hidden = false;
  } else {
    els.mapNearbyBar.hidden = true;
    els.mapNearbyBar.innerHTML = '';
  }

  if (!state.mapHasAutoFit && activeKeys.size > 0) {
    recenterMap(true);
    state.mapHasAutoFit = true;
  }
}

function setViewMode(mode) {
  const nextMode = mode === 'map' ? 'map' : 'roster';
  state.viewMode = nextMode;

  const isMap = nextMode === 'map';
  if (els.navBtnRoster) {
    els.navBtnRoster.classList.toggle('is-active', !isMap);
    els.navBtnRoster.setAttribute('aria-pressed', isMap ? 'false' : 'true');
  }
  if (els.navBtnMap) {
    els.navBtnMap.classList.toggle('is-active', isMap);
    els.navBtnMap.setAttribute('aria-pressed', isMap ? 'true' : 'false');
  }

  els.squadList.hidden = isMap;
  els.squadMapWrap.hidden = !isMap;

  if (isMap) {
    ensureMapInitialized();
    requestAnimationFrame(() => {
      state.map?.invalidateSize();
      renderSquadMap();
    });
    if (!CompassController.requiresPermission() && !compass.active) {
      compass.start();
    }
  } else if (els.compassOverlay.hidden) {
    compass.stop();
    state.compassState = 'idle';
  }
}

function getActiveTarget() {
  if (!state.activeTargetUid) return null;
  return state.members.find((m) => m.uid === state.activeTargetUid) || null;
}

function renderRadarGeometry() {
  const target = getActiveTarget();
  if (!target || !els.compassOverlay || els.compassOverlay.hidden) return;

  if (state.myCoords && Number.isFinite(target.lat) && Number.isFinite(target.lng)) {
    const dist = haversineDistance(state.myCoords.lat, state.myCoords.lng, target.lat, target.lng);
    const bearing = calculateBearing(state.myCoords.lat, state.myCoords.lng, target.lat, target.lng);
    const relAngle = relativeArrowAngle(bearing, state.deviceHeading);

    state.arrowVisualAngle = unwrapAngle(state.arrowVisualAngle, relAngle);
    state.ringVisualAngle = unwrapAngle(state.ringVisualAngle, -state.deviceHeading);

    if (els.radarDistance) els.radarDistance.textContent = formatDistance(dist);
    if (els.radarBearing) els.radarBearing.textContent = `${cardinalDirection(bearing)} · ${String(Math.round(bearing)).padStart(3, '0')}°`;
    if (els.radarArrow) els.radarArrow.style.transform = `rotate(${state.arrowVisualAngle.toFixed(1)}deg)`;
    if (els.radarCompassRing) els.radarCompassRing.style.transform = `rotate(${state.ringVisualAngle.toFixed(1)}deg)`;
  } else {
    if (els.radarDistance) els.radarDistance.textContent = '-- m';
    if (els.radarBearing) els.radarBearing.textContent = 'WAITING FOR GPS';
  }
}

function updateCompassControls() {
  if (!els.btnEnableCompass || !els.radarHeadingMeta) return;
  if (state.compassState === 'active') {
    els.btnEnableCompass.textContent = 'Compass Active';
    els.btnEnableCompass.disabled = true;
    els.radarHeadingMeta.textContent = `Live heading ${Math.round(state.deviceHeading)}°`;
  } else if (state.compassState === 'listening') {
    els.btnEnableCompass.textContent = 'Calibrating Compass...';
    els.btnEnableCompass.disabled = false;
    els.radarHeadingMeta.textContent = 'Move phone in a figure-8 to calibrate';
  } else if (state.compassState === 'denied') {
    els.btnEnableCompass.textContent = 'Enable Compass';
    els.btnEnableCompass.disabled = false;
    els.radarHeadingMeta.textContent = 'Compass denied — drag dial to preview bearing';
  } else if (state.compassState === 'unavailable') {
    els.btnEnableCompass.textContent = 'Enable Compass';
    els.btnEnableCompass.disabled = false;
    els.radarHeadingMeta.textContent = 'No sensor detected — drag dial to test heading';
  } else {
    els.btnEnableCompass.textContent = 'Enable Compass';
    els.btnEnableCompass.disabled = false;
    els.radarHeadingMeta.textContent = CompassController.requiresPermission()
      ? 'Tap Enable Compass for live iOS heading'
      : 'Tap Enable Compass or drag dial to preview';
  }
}

function renderRadarOverlay() {
  const target = getActiveTarget();
  if (!target) {
    closeRadarOverlay();
    return;
  }

  if (els.radarName) els.radarName.textContent = target.name || 'Squad Member';
  if (els.radarStatus) {
    els.radarStatus.textContent = target.status || 'Mainstage';
    els.radarStatus.classList.toggle('is-lost', target.status === 'Lost');
  }
  if (els.radarAge) els.radarAge.textContent = formatAge(target.ts);
  if (els.radarBattery) els.radarBattery.textContent = Number.isFinite(target.battery) ? `${target.battery}% battery` : 'Battery --%';

  renderRadarGeometry();
  updateCompassControls();
}

function openRadarOverlay(uid) {
  setStatusPanelOpen(false);
  state.lastFocusedBeforeRadar = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;
  state.activeTargetUid = uid;
  state.arrowVisualAngle = 0;
  state.ringVisualAngle = 0;
  els.compassOverlay.hidden = false;
  document.body.classList.add('overlay-open');
  renderRadarOverlay();
  els.btnCloseRadar?.focus();

  // On non-iOS browsers without explicit permission gate, auto-start sensor
  if (!CompassController.requiresPermission()) {
    compass.start();
  }
}

function closeRadarOverlay() {
  state.activeTargetUid = null;
  els.compassOverlay.hidden = true;
  document.body.classList.remove('overlay-open');
  if (state.viewMode !== 'map' || CompassController.requiresPermission()) {
    compass.stop();
    state.compassState = 'idle';
  }
  if (state.lastFocusedBeforeRadar && document.contains(state.lastFocusedBeforeRadar)) {
    state.lastFocusedBeforeRadar.focus();
  }
  state.lastFocusedBeforeRadar = null;
}

function triggerPingRing() {
  const btn = els.navBtnPing;
  if (!btn) return;
  clearTimeout(state.pingRingTimer);
  btn.classList.remove('is-ping-ring');
  void btn.offsetWidth;
  btn.classList.add('is-ping-ring');
  state.pingRingTimer = setTimeout(() => {
    btn.classList.remove('is-ping-ring');
    state.pingRingTimer = null;
  }, 560);
}

async function performPing({ silent = false, showSyncToast = true } = {}) {
  if (!state.session || state.isPinging) return;

  state.isPinging = true;
  els.navBtnPing?.classList.add('is-pinging');
  triggerPingRing();

  try {
    const hadCoords = Boolean(state.myCoords);
    const coords = await acquirePosition();
    if (coords) {
      state.myCoords = coords;
    }

    if (!hadCoords && state.myCoords && state.map && Number.isFinite(state.myCoords.lat) && Number.isFinite(state.myCoords.lng)) {
      state.map.setView([state.myCoords.lat, state.myCoords.lng], 17, { animate: true });
      state.mapHasAutoFit = true;
    }

    const now = Date.now();
    const { queued } = await pingMember(state.session.code, state.session.uid, {
      name: state.session.name,
      lat: state.myCoords?.lat ?? null,
      lng: state.myCoords?.lng ?? null,
      status: state.session.status || 'Mainstage',
      battery: state.batteryLevel,
      ts: now,
      joinedAt: state.session.joinedAt
    });

    state.lastPingTs = now;
    if (state.session?.uid && !state.newlyAddedUids.has(state.session.uid)) {
      state.updatedMemberUids.add(state.session.uid);
    }
    updateSyncIndicator();
    renderSquadList();
    renderSquadMap();
    renderRadarOverlay();

    if (showSyncToast) {
      showToast(queued ? 'Queued offline — will sync' : 'Spot pinged');
    }
  } finally {
    state.isPinging = false;
    els.navBtnPing?.classList.remove('is-pinging');
  }
}

function startTimers() {
  stopTimers();
  state.autoPingTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && state.session) {
      performPing({ silent: true, showSyncToast: false });
    }
  }, AUTO_PING_MS);

  state.freshnessTimer = setInterval(() => {
    if (!state.session) return;
    renderSquadList();
    renderSquadMap();
    if (!els.compassOverlay.hidden) {
      renderRadarOverlay();
    }
  }, FRESHNESS_TICK_MS);
}

function stopTimers() {
  clearInterval(state.autoPingTimer);
  clearInterval(state.freshnessTimer);
  state.autoPingTimer = null;
  state.freshnessTimer = null;
}

function enterSquadRoom(session, { isCreator = false } = {}) {
  const normalizedSession = {
    ...session,
    joinedAt: Number.isFinite(session.joinedAt) ? session.joinedAt : Date.now()
  };
  saveSession(normalizedSession);
  showLobbyError('');

  if (isCreator) {
    recordCreatedSquad(normalizedSession.code);
  }
  const isOwner = isCreator || loadCreatedSquads().includes(normalizedSession.code);

  state.hasSeenSelfInSquad = false;
  state.isLeavingVoluntarily = false;
  state.knownMemberSnapshots.clear();
  state.newlyAddedUids.clear();
  state.updatedMemberUids.clear();
  state.roomLeaderUid = isOwner ? normalizedSession.uid : null;
  state.leaderUid = resolveLeaderUid();

  if (els.lobbyView) els.lobbyView.hidden = true;
  if (els.squadView) els.squadView.hidden = false;
  if (els.headerSquadCode) els.headerSquadCode.textContent = normalizedSession.code;

  renderStatusChips();
  updateSyncIndicator();

  if (isOwner && !isCreator) {
    setSquadLeader(normalizedSession.code, normalizedSession.uid);
  }

  state.unsubscribeMeta?.();
  state.unsubscribeMeta = subscribeSquadMeta(normalizedSession.code, ({ leaderUid }) => {
    if (leaderUid) {
      state.roomLeaderUid = isOwner ? normalizedSession.uid : leaderUid;
    } else if (!isOwner) {
      state.roomLeaderUid = null;
    }
    state.leaderUid = resolveLeaderUid();
    renderSquadList();
  });

  state.unsubscribe?.();
  state.unsubscribe = subscribeSquad(normalizedSession.code, ({ members, hasPendingWrites }) => {
    const selfPresent = members.some((m) => m.uid === state.session?.uid);
    if (selfPresent) {
      state.hasSeenSelfInSquad = true;
    } else if (state.hasSeenSelfInSquad && !state.isLeavingVoluntarily && state.session) {
      leaveSquadRoom();
      showToast('Removed from squad');
      return;
    }

    const nextSnapshots = new Map();
    for (const member of members) {
      const prev = state.knownMemberSnapshots.get(member.uid);
      if (!prev) {
        state.newlyAddedUids.add(member.uid);
      } else if (prev.ts !== member.ts || prev.status !== member.status) {
        state.updatedMemberUids.add(member.uid);
      }
      nextSnapshots.set(member.uid, { ts: member.ts, status: member.status });
    }
    state.knownMemberSnapshots = nextSnapshots;
    handleIncomingPingRequest(members);

    state.members = members;
    state.hasPendingWrites = hasPendingWrites;
    state.leaderUid = resolveLeaderUid();
    updateSyncIndicator();
    renderSquadList();
    renderSquadMap();
    if (!els.compassOverlay.hidden) {
      renderRadarOverlay();
    }
  });

  startTimers();
  performPing({ silent: true, showSyncToast: false });
}

async function leaveSquadRoom() {
  const leavingCode = state.session?.code;
  const leavingUid = state.session?.uid;

  stopTimers();
  state.unsubscribe?.();
  state.unsubscribe = null;
  state.unsubscribeMeta?.();
  state.unsubscribeMeta = null;
  closeRadarOverlay();
  setStatusPanelOpen(false);
  setViewMode('roster');
  for (const marker of state.mapMarkers.values()) {
    marker.remove();
  }
  state.mapMarkers.clear();
  if (state.map) {
    state.map.remove();
    state.map = null;
  }
  state.mapHasAutoFit = false;
  state.roomLeaderUid = null;
  state.leaderUid = null;
  state.hasSeenSelfInSquad = false;
  state.knownMemberSnapshots.clear();
  state.newlyAddedUids.clear();
  state.updatedMemberUids.clear();
  clearTimeout(state.pingRingTimer);
  state.pingRingTimer = null;
  els.navBtnPing?.classList.remove('is-ping-ring', 'is-pinging');
  clearSession();
  state.members = [];
  state.lastPingTs = null;

  els.squadView.hidden = true;
  els.lobbyView.hidden = false;
  els.inputSquadCode.value = '';

  if (leavingCode) {
    removeCreatedSquad(leavingCode);
  }

  if (leavingCode && leavingUid) {
    await leaveSquadMember(leavingCode, leavingUid);
  }
}

function bindEvents() {
  els.btnCreateSquad?.addEventListener('click', async () => {
    const nickname = els.inputNickname?.value.trim() || '';
    if (!nickname) {
      showLobbyError('Enter your nickname first.');
      els.inputNickname?.focus();
      return;
    }
    els.btnCreateSquad.disabled = true;
    try {
      await initStore();
      const deviceUid = getDeviceUid();
      let code = generateSquadCode();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const check = await checkSquadExists(code);
        if (!check.exists) break;
        code = generateSquadCode();
      }
      await createSquadRoom(code, deviceUid);
      enterSquadRoom({
        uid: deviceUid,
        name: nickname,
        code,
        status: 'Mainstage',
        joinedAt: Date.now()
      }, { isCreator: true });
      showToast(`Squad ${code} created`);
    } finally {
      els.btnCreateSquad.disabled = false;
    }
  });

  els.btnJoinSquad?.addEventListener('click', async () => {
    const nickname = els.inputNickname?.value.trim() || '';
    const code = (els.inputSquadCode?.value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!nickname) {
      showLobbyError('Enter your nickname first.');
      els.inputNickname?.focus();
      return;
    }
    if (code.length !== 6) {
      showLobbyError('Enter a valid 6-character squad code.');
      els.inputSquadCode?.focus();
      return;
    }

    els.btnJoinSquad.disabled = true;
    try {
      await initStore();
      const roomCheck = await checkSquadExists(code);
      if (roomCheck.offline) {
        showLobbyError('Offline — cannot verify squad code.');
        return;
      }
      if (roomCheck.error) {
        showLobbyError('Network slow — could not verify squad code.');
        return;
      }
      if (!roomCheck.exists) {
        showLobbyError('Squad not found. Check the 6-character code.');
        els.inputSquadCode?.focus();
        return;
      }

      const normalizedNick = nickname.toLowerCase();
      const deviceUid = getDeviceUid();
      const existingMembers = await fetchSquadMembersOnce(code);
      const duplicate = existingMembers.some(
        (m) => m.uid !== deviceUid && (m.name || '').trim().toLowerCase() === normalizedNick
      );
      if (duplicate) {
        showLobbyError('Nickname already in use in this squad');
        showToast('Nickname already in use in this squad');
        els.inputNickname?.focus();
        return;
      }

      enterSquadRoom({
        uid: deviceUid,
        name: nickname,
        code,
        status: 'Mainstage',
        joinedAt: Date.now()
      });
      showToast(`Joined squad ${code}`);
    } finally {
      els.btnJoinSquad.disabled = false;
    }
  });

  els.inputSquadCode?.addEventListener('input', () => {
    els.inputSquadCode.value = els.inputSquadCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    showLobbyError('');
  });

  els.inputNickname?.addEventListener('input', () => showLobbyError(''));

  els.inputNickname?.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const codeLen = (els.inputSquadCode?.value || '').trim().length;
    (codeLen === 6 ? els.btnJoinSquad : els.btnCreateSquad)?.click();
  });

  els.inputSquadCode?.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    els.btnJoinSquad?.click();
  });

  els.btnCopyCode?.addEventListener('click', async () => {
    if (!state.session?.code) return;
    const code = state.session.code;
    const invite = buildInviteUrl(code);
    try {
      await navigator.clipboard.writeText(invite);
      showToast(invite === code ? `Copied ${code}` : 'Copied invite link');
    } catch {
      showToast(`Squad code: ${code}`);
    }
  });

  els.btnLeaveSquad?.addEventListener('click', async () => {
    state.isLeavingVoluntarily = true;
    await leaveSquadRoom();
    showToast('Left squad');
  });

  els.floatingStatusPanel?.addEventListener('click', (ev) => {
    const chip = ev.target.closest('.status-chip');
    if (chip) selectStatus(chip.dataset.status);
  });

  els.btnCloseStatusPanel?.addEventListener('click', () => setStatusPanelOpen(false, { restoreFocus: true }));

  els.navBtnPing?.addEventListener('click', () => {
    navigator.vibrate?.(18);
    performPing({ silent: false, showSyncToast: true });
  });

  els.squadList?.addEventListener('click', async (ev) => {
    const nudgeBtn = ev.target.closest('button[data-request-ping-uid]');
    if (nudgeBtn) {
      ev.stopPropagation();
      await sendPingRequest(nudgeBtn.dataset.requestPingUid);
      return;
    }

    const removeBtn = ev.target.closest('button[data-remove-uid]');
    if (removeBtn) {
      ev.stopPropagation();
      const targetUid = removeBtn.dataset.removeUid;
      if (!targetUid || !state.session?.code) return;
      const target = state.members.find((m) => m.uid === targetUid);
      const targetName = target?.name || 'member';
      if (state.activeTargetUid === targetUid) {
        closeRadarOverlay();
      }
      const res = await removeSquadMember(state.session.code, targetUid);
      if (res?.ok !== false) {
        showToast(`Removed ${targetName}`);
      } else {
        showToast('Could not remove member');
      }
      return;
    }

    const card = ev.target.closest('.member-card[data-uid]');
    if (!card) return;
    openRadarOverlay(card.dataset.uid);
  });

  els.squadList?.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const card = ev.target.closest('.member-card[data-uid]');
    if (!card || ev.target !== card) return;
    ev.preventDefault();
    openRadarOverlay(card.dataset.uid);
  });

  els.navBtnHome?.addEventListener('click', () => {
    setStatusPanelOpen(false);
    setViewMode('roster');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  els.navBtnRoster?.addEventListener('click', () => {
    setStatusPanelOpen(false);
    setViewMode('roster');
  });
  els.navBtnMap?.addEventListener('click', () => {
    setStatusPanelOpen(false);
    setViewMode('map');
  });
  els.navBtnStatus?.addEventListener('click', () => {
    setStatusPanelOpen(els.floatingStatusPanel?.hidden);
  });
  els.btnMapCenter?.addEventListener('click', () => recenterMap(true));
  els.mapNearbyBar?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.map-nearby-btn[data-uid]');
    if (!btn) return;
    openRadarOverlay(btn.dataset.uid);
  });

  els.btnCloseRadar?.addEventListener('click', closeRadarOverlay);

  // Must execute directly inside user click handler for iOS Safari DeviceOrientation permission
  els.btnEnableCompass?.addEventListener('click', async () => {
    const status = await compass.start();
    if (status === 'denied') {
      showToast('Compass permission denied');
    } else if (status === 'unavailable') {
      showToast('No compass sensor — drag dial to test');
    }
  });

  els.btnRadarRefresh?.addEventListener('click', async () => {
    await performPing({ silent: false, showSyncToast: true });
    renderRadarOverlay();
  });

  els.btnRadarRequestPing?.addEventListener('click', () => {
    if (state.activeTargetUid) sendPingRequest(state.activeTargetUid);
  });

  els.btnRadarShareNudge?.addEventListener('click', () => {
    shareNudgeLink();
  });

  document.addEventListener('pointerdown', unlockAudio, { passive: true });
  document.addEventListener('click', unlockAudio);

  // Allow dragging the radar dial to simulate heading on desktop or sensorless devices
  let draggingDial = false;
  let lastPointerAngle = 0;

  const getPointerAngle = (ev) => {
    const rect = els.radarDial.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI;
  };

  els.radarDial?.addEventListener('pointerdown', (ev) => {
    if (state.compassState === 'active') return;
    draggingDial = true;
    lastPointerAngle = getPointerAngle(ev);
    els.radarDial.setPointerCapture?.(ev.pointerId);
  });

  els.radarDial?.addEventListener('pointermove', (ev) => {
    if (!draggingDial) return;
    const nextAngle = getPointerAngle(ev);
    const delta = nextAngle - lastPointerAngle;
    lastPointerAngle = nextAngle;
    state.deviceHeading = ((state.deviceHeading - delta) % 360 + 360) % 360;
    if (els.radarHeadingMeta) {
      els.radarHeadingMeta.textContent = `Simulated heading ${Math.round(state.deviceHeading)}°`;
    }
    renderRadarGeometry();
  });

  const stopDrag = () => {
    draggingDial = false;
  };
  els.radarDial?.addEventListener('pointerup', stopDrag);
  els.radarDial?.addEventListener('pointercancel', stopDrag);

  window.addEventListener('online', () => {
    if (state.session?.code) {
      const flushed = flushDemoQueue(state.session.code);
      if (flushed > 0) showToast('Back online — pings synced');
    }
    updateSyncIndicator();
  });

  window.addEventListener('offline', () => {
    updateSyncIndicator();
    showToast('Offline — pings will queue');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.session) {
      performPing({ silent: true, showSyncToast: false });
    }
  });

  document.addEventListener('click', (ev) => {
    if (!els.floatingStatusPanel || els.floatingStatusPanel.hidden) return;
    if (els.floatingStatusPanel.contains(ev.target) || els.navBtnStatus?.contains(ev.target)) {
      return;
    }
    setStatusPanelOpen(false);
  });

  window.addEventListener('keydown', (ev) => {
    if (!els.compassOverlay.hidden) {
      if (ev.key === 'Escape') {
        closeRadarOverlay();
        return;
      }
      if (ev.key === 'Tab') {
        const focusables = [...els.compassOverlay.querySelectorAll('button:not([disabled]), [tabindex]:not([tabindex="-1"])')]
          .filter((el) => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
      return;
    }

    if (ev.key === 'Escape' && els.floatingStatusPanel && !els.floatingStatusPanel.hidden) {
      setStatusPanelOpen(false, { restoreFocus: true });
    }
  });
}

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register('./sw.js');
  } catch (err) {
    console.warn('Service worker registration skipped:', err);
  }
}

async function boot() {
  bindEvents();

  const urlParams = new URLSearchParams(window.location.search);
  const queryCode = urlParams.get('squad');
  if (queryCode && els.inputSquadCode) {
    els.inputSquadCode.value = queryCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }

  await initStore();
  initBatteryMonitor();
  registerServiceWorker();

  const existing = loadSession();
  if (existing) {
    enterSquadRoom(existing);
  } else {
    if (els.lobbyView) els.lobbyView.hidden = false;
    if (els.squadView) els.squadView.hidden = true;
  }
}

boot();
