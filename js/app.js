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
  setMemberSeeking,
  setMemberFlare,
  addPin,
  removePin,
  setRallyPoint,
  sendQuickReply,
  endSquadRoom,
  flushDemoQueue
} from './store.js';

const SESSION_KEY = 'unlost_session_v1';
const LAST_PING_REQ_KEY = 'unlost_last_ping_req_v1';
const LAST_MSG_TS_KEY = 'unlost_last_msg_ts_v1';
const IOS_INSTALL_DISMISSED_KEY = 'unlost_ios_install_dismissed_v1';
const OFFLINE_MAP_KEY = 'unlost_offline_map_v1';
const TILES_CACHE_NAME = 'unlost-tiles-v2';
const CARTO_API_KEY = 'cb1_5lya_1_00a239efbd245c564c070e86';
const MAX_DOWNLOAD_TILES = 800;
const TILE_CONCURRENCY = 2;
const CARTO_SUBDOMAINS = ['a', 'b', 'c', 'd'];
const PING_REQUEST_WINDOW_MS = 180_000;
const MSG_WINDOW_MS = 180_000;
const TRAIL_MIN_MOVE_M = 15;
const SEEKING_WINDOW_MS = 180_000;
const FLARE_WINDOW_MS = 180_000;
const SEEKING_REFRESH_MS = 60_000;
const FLARE_REFRESH_MS = 60_000;
const STALE_WARNING_MS = 5 * 60_000;
const LIVE_MIN_WRITE_MS = 8_000;
const LIVE_HEARTBEAT_MS = 30_000;
const LIVE_MOVE_THRESHOLD_M = 5;
const LIVE_MAX_IDLE_MS = 15 * 60_000;
const DEVICE_UID_KEY = 'unlost_device_uid_v1';
const CREATED_SQUADS_KEY = 'unlost_created_squads_v1';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AUTO_PING_MS = 600_000;
const FRESHNESS_TICK_MS = 10_000;
const STALE_THRESHOLD_MS = 15 * 60_000;

const MEMBER_PALETTE = [
  { hex: '#00E5FF', ink: '#0A0A0A', label: 'Cyan' },
  { hex: '#FFE600', ink: '#0A0A0A', label: 'Yellow' },
  { hex: '#00FF85', ink: '#0A0A0A', label: 'Green' },
  { hex: '#3B82FF', ink: '#FFFFFF', label: 'Blue' },
  { hex: '#A855F7', ink: '#FFFFFF', label: 'Violet' },
  { hex: '#FF9F1C', ink: '#0A0A0A', label: 'Amber' },
  { hex: '#B4FF00', ink: '#0A0A0A', label: 'Lime' },
  { hex: '#2DD4BF', ink: '#0A0A0A', label: 'Teal' }
];

function getMemberColor(uid) {
  const str = String(uid || 'unlost');
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return MEMBER_PALETTE[(hash >>> 0) % MEMBER_PALETTE.length];
}

const STATUS_GROUPS = [
  {
    id: 'stages',
    label: 'STAGES',
    items: ['Mainstage', 'Freedom', 'CORE', 'Crystal Garden', 'Codex', 'Papillon', 'Moosebar']
  },
  {
    id: 'me',
    label: 'ME',
    items: ['Water', 'Toilet', 'Food', 'Merch', 'Meet at Exit', 'Going Home']
  },
  {
    id: 'alerts',
    label: 'ALERTS',
    items: ['Phone Dying', 'Lost', 'SOS']
  }
];

const STAGE_STATUSES = STATUS_GROUPS.flatMap((group) => group.items);
const STAGE_ONLY_NAMES = STATUS_GROUPS[0].items;
const QUICK_REPLIES = ['STAY THERE', 'COMING TO YOU', 'WAIT FOR ME', "I'M OK", 'GOING HOME'];

const PIN_TYPE_LABELS = {
  stage: 'STAGE',
  rally: 'RALLY',
  spot: 'SPOT',
  locker: 'LOCKER',
  entrance: 'ENTRANCE',
  pickup: 'PICKUP',
  toilet: 'TOILET',
  firstaid: 'FIRST AID'
};

function getPinIconSvg(type) {
  switch (type) {
    case 'stage':
      return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><polygon points="12,3 21,19 3,19"/></svg>';
    case 'rally':
      return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><path d="M5 3v18M5 4h12l-3 5 3 5H5"/></svg>';
    case 'locker':
      return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><rect x="5" y="10" width="14" height="11"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>';
    case 'entrance':
      return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><path d="M4 20V4h16v16M9 12h6M13 8l4 4-4 4"/></svg>';
    case 'pickup':
      return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><rect x="3" y="10" width="18" height="8"/><path d="M6 10l2-4h8l2 4"/><circle cx="7.5" cy="18" r="1.5"/><circle cx="16.5" cy="18" r="1.5"/></svg>';
    case 'toilet':
      return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><circle cx="8" cy="6" r="2"/><path d="M6 20v-7h4v7M16 4v16M13 10h6"/></svg>';
    case 'firstaid':
      return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
    default:
      return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><circle cx="12" cy="10" r="3"/><path d="M12 21s-6-5.5-6-11a6 6 0 1 1 12 0c0 5.5-6 11-6 11z"/></svg>';
  }
}

function prefersReducedMotion() {
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

const state = {
  session: null,
  members: [],
  pins: {},
  rally: null,
  lastSeenRallyTs: 0,
  rallyBannerDismissedTs: 0,
  hasLoadedInitialMeta: false,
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
  activeTarget: null,
  deviceHeading: 0,
  compassState: 'idle',
  arrowVisualAngle: 0,
  ringVisualAngle: 0,
  toastTimer: null,
  lastFocusedBeforeRadar: null,
  viewMode: 'roster',
  map: null,
  mapMarkers: new Map(),
  mapCircles: new Map(),
  trailLayers: new Map(),
  pinMarkers: new Map(),
  rallyMarker: null,
  stageLines: new Map(),
  myTrail: [],
  hasSentLastWords: false,
  alertedSosUids: new Set(),
  activeSosTargetUid: null,
  activeMsgBanner: null,
  replyTargetUid: null,
  selectedPin: null,
  pendingPinCoords: null,
  selectedPinType: 'spot',
  isDownloadingMap: false,
  mapHasAutoFit: false,
  knownMemberSnapshots: new Map(),
  newlyAddedUids: new Set(),
  updatedMemberUids: new Set(),
  pingRingTimer: null,
  audioCtx: null,
  isLiveMode: false,
  liveWatchId: null,
  liveHeartbeatTimer: null,
  livePendingWriteTimer: null,
  liveWriteInFlight: false,
  liveLastRefreshTs: 0,
  liveTimedOut: false,
  liveTriggerKey: '',
  liveGpsDeniedWarned: false,
  lastWrittenAt: 0,
  lastWrittenCoords: null,
  wakeLock: null,
  seekingRefreshTimer: null,
  activeSeekers: [],
  knownSeekerUids: new Set(),
  dismissedSeekerUids: new Set(),
  isFlaring: false,
  flareMode: 'steady',
  flareRefreshTimer: null,
  lastFocusedBeforeFlare: null,
  proxHapticTimer: null,
  lastProxVibrateTs: 0,
  wasRadarAligned: false,
  lastAlignVibrateTs: 0,
  compassHealth: { tiltDeg: 0, isTilted: false, isJittery: false },
  calibrateDismissed: false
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
  btnRosterRally: document.getElementById('btn-roster-rally'),
  squadList: document.getElementById('squad-list'),
  sosBanner: document.getElementById('sos-banner'),
  sosBannerText: document.getElementById('sos-banner-text'),
  btnSosOpenCompass: document.getElementById('btn-sos-open-compass'),
  seekingBanner: document.getElementById('seeking-banner'),
  seekingBannerDot: document.getElementById('seeking-banner-dot'),
  seekingBannerText: document.getElementById('seeking-banner-text'),
  btnDismissSeeking: document.getElementById('btn-dismiss-seeking'),
  rallyBanner: document.getElementById('rally-banner'),
  rallyBannerText: document.getElementById('rally-banner-text'),
  btnRallyBannerGo: document.getElementById('btn-rally-banner-go'),
  btnDismissRallyBanner: document.getElementById('btn-dismiss-rally-banner'),
  msgBanner: document.getElementById('msg-banner'),
  msgBannerText: document.getElementById('msg-banner-text'),
  btnDismissMsgBanner: document.getElementById('btn-dismiss-msg-banner'),
  squadMapWrap: document.getElementById('squad-map-wrap'),
  squadMap: document.getElementById('squad-map'),
  mapNearbyBar: document.getElementById('map-nearby-bar'),
  btnMapCenter: document.getElementById('btn-map-center'),
  btnMapAddPin: document.getElementById('btn-map-add-pin'),
  btnMapDownload: document.getElementById('btn-map-download'),
  mapPinCard: document.getElementById('map-pin-card'),
  mapPinCardType: document.getElementById('map-pin-card-type'),
  mapPinCardLabel: document.getElementById('map-pin-card-label'),
  mapPinCardDist: document.getElementById('map-pin-card-dist'),
  btnPinNavigate: document.getElementById('btn-pin-navigate'),
  btnPinDelete: document.getElementById('btn-pin-delete'),
  btnPinCardClose: document.getElementById('btn-pin-card-close'),

  pinSheet: document.getElementById('pin-sheet'),
  pinSheetBackdrop: document.getElementById('pin-sheet-backdrop'),
  btnClosePinSheet: document.getElementById('btn-close-pin-sheet'),
  pinTypeGrid: document.getElementById('pin-type-grid'),
  pinStagePicks: document.getElementById('pin-stage-picks'),
  inputPinLabel: document.getElementById('input-pin-label'),
  btnSavePin: document.getElementById('btn-save-pin'),
  btnSetRally: document.getElementById('btn-set-rally'),

  floatingStatusPanel: document.getElementById('floating-status-panel'),
  floatingStatusGrid: document.getElementById('floating-status-grid'),
  statusQuickReplyGrid: document.getElementById('status-quick-reply-grid'),
  btnStatusPause: document.getElementById('btn-status-pause'),
  btnCloseStatusPanel: document.getElementById('btn-close-status-panel'),
  btnStatusFlare: document.getElementById('btn-status-flare'),
  btnStatusRally: document.getElementById('btn-status-rally'),
  btnStatusSms: document.getElementById('btn-status-sms'),
  endSquadWrap: document.getElementById('end-squad-wrap'),
  btnStatusEndSquad: document.getElementById('btn-status-end-squad'),
  endSquadConfirm: document.getElementById('end-squad-confirm'),
  btnConfirmEndSquad: document.getElementById('btn-confirm-end-squad'),
  btnCancelEndSquad: document.getElementById('btn-cancel-end-squad'),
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
  radarSubSep: document.getElementById('radar-sub-sep'),
  radarBattery: document.getElementById('radar-battery'),
  radarFlareBanner: document.getElementById('radar-flare-banner'),
  radarFlareSwatch: document.getElementById('radar-flare-swatch'),
  radarFlareText: document.getElementById('radar-flare-text'),
  radarStaleBanner: document.getElementById('radar-stale-banner'),
  radarStaleText: document.getElementById('radar-stale-text'),
  radarDistance: document.getElementById('radar-distance'),
  radarBearing: document.getElementById('radar-bearing'),
  radarHeadingMeta: document.getElementById('radar-heading-meta'),
  radarTiltWarning: document.getElementById('radar-tilt-warning'),
  radarCalibrateBanner: document.getElementById('radar-calibrate-banner'),
  btnDismissCalibrate: document.getElementById('btn-dismiss-calibrate'),
  btnRadarFlare: document.getElementById('btn-radar-flare'),
  btnEnableCompass: document.getElementById('btn-enable-compass'),
  radarQuickReplyRow: document.getElementById('radar-quick-reply-row'),
  radarNudgeRow: document.getElementById('radar-nudge-row'),
  btnRadarRefresh: document.getElementById('btn-radar-refresh'),
  btnRadarSms: document.getElementById('btn-radar-sms'),
  btnRadarRequestPing: document.getElementById('btn-radar-request-ping'),
  btnRadarShareNudge: document.getElementById('btn-radar-share-nudge'),

  flareOverlay: document.getElementById('flare-overlay'),
  btnFlareSteady: document.getElementById('btn-flare-steady'),
  btnFlareStrobe: document.getElementById('btn-flare-strobe'),
  flareName: document.getElementById('flare-name'),
  flareModeHint: document.getElementById('flare-mode-hint'),
  btnFlareExit: document.getElementById('btn-flare-exit'),

  qrSheet: document.getElementById('qr-sheet'),
  qrSheetBackdrop: document.getElementById('qr-sheet-backdrop'),
  btnCloseQrSheet: document.getElementById('btn-close-qr-sheet'),
  qrCodeBox: document.getElementById('qr-code-box'),
  qrCodeText: document.getElementById('qr-code-text'),
  btnQrCopy: document.getElementById('btn-qr-copy'),
  btnQrShare: document.getElementById('btn-qr-share'),

  replySheet: document.getElementById('reply-sheet'),
  replySheetBackdrop: document.getElementById('reply-sheet-backdrop'),
  replySheetTitle: document.getElementById('reply-sheet-title'),
  btnCloseReplySheet: document.getElementById('btn-close-reply-sheet'),
  replySheetGrid: document.getElementById('reply-sheet-grid'),

  iosInstallSheet: document.getElementById('ios-install-sheet'),
  btnDismissIosInstall: document.getElementById('btn-dismiss-ios-install'),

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
    updateCompassHealthUi();
  },
  (health) => {
    state.compassHealth = health;
    updateCompassHealthUi();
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

function loadLastMsgTsMap() {
  try {
    const raw = localStorage.getItem(LAST_MSG_TS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveLastMsgTsMap(map) {
  try {
    localStorage.setItem(LAST_MSG_TS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

function renderMsgBanner() {
  if (!els.msgBanner) return;
  if (!state.activeMsgBanner) {
    els.msgBanner.hidden = true;
    return;
  }
  if (els.msgBannerText) {
    els.msgBannerText.textContent = `${state.activeMsgBanner.from}: ${state.activeMsgBanner.text}`;
  }
  els.msgBanner.hidden = false;
}

function handleIncomingMessages(members) {
  const selfUid = state.session?.uid;
  if (!selfUid) return;
  const now = Date.now();
  const seenMap = loadLastMsgTsMap();
  let newestMsg = null;
  let dirty = false;

  for (const member of members) {
    if (!member || member.uid === selfUid) continue;
    const msg = member.msg;
    if (!msg || !msg.text || !Number.isFinite(msg.ts)) continue;
    if (msg.to !== 'all' && msg.to !== selfUid) continue;
    if (now - msg.ts >= MSG_WINDOW_MS) continue;
    const lastSeen = Number(seenMap[member.uid] || 0);
    if (msg.ts <= lastSeen) continue;

    seenMap[member.uid] = msg.ts;
    dirty = true;
    if (!newestMsg || msg.ts > newestMsg.ts) {
      newestMsg = {
        uid: member.uid,
        from: (member.name || 'SQUADMATE').toUpperCase(),
        text: String(msg.text).toUpperCase(),
        ts: msg.ts
      };
    }
  }

  if (dirty) {
    saveLastMsgTsMap(seenMap);
  }
  if (newestMsg) {
    state.activeMsgBanner = newestMsg;
    navigator.vibrate?.(110);
    playRadarAlertTone();
    renderMsgBanner();
  }
}

function renderSosBanner() {
  if (!els.sosBanner) return;
  const selfUid = state.session?.uid;
  const sosMembers = state.members
    .filter((m) => m.uid !== selfUid && m.status === 'SOS')
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));

  if (!sosMembers.length) {
    state.activeSosTargetUid = null;
    els.sosBanner.hidden = true;
    return;
  }

  const primary = sosMembers[0];
  state.activeSosTargetUid = primary.uid;
  const nameUpper = (primary.name || 'SQUADMATE').toUpperCase();
  let distLabel = '';
  if (!primary.paused && state.myCoords && Number.isFinite(primary.lat) && Number.isFinite(primary.lng)) {
    const dist = haversineDistance(state.myCoords.lat, state.myCoords.lng, primary.lat, primary.lng);
    if (Number.isFinite(dist)) {
      distLabel = ` · ${formatDistance(dist).toUpperCase()}`;
    }
  }
  const extraCount = sosMembers.length > 1 ? ` (+${sosMembers.length - 1})` : '';
  if (els.sosBannerText) {
    els.sosBannerText.textContent = `${nameUpper} NEEDS HELP${distLabel}${extraCount}`;
  }
  els.sosBanner.hidden = false;
}

function handleIncomingSos(members) {
  const selfUid = state.session?.uid;
  const activeSos = selfUid
    ? members.filter((m) => m.uid !== selfUid && m.status === 'SOS')
    : [];
  const activeUidSet = new Set(activeSos.map((m) => m.uid));

  for (const prevUid of [...state.alertedSosUids]) {
    if (!activeUidSet.has(prevUid)) {
      state.alertedSosUids.delete(prevUid);
    }
  }

  let hasNewSos = false;
  for (const member of activeSos) {
    if (!state.alertedSosUids.has(member.uid)) {
      state.alertedSosUids.add(member.uid);
      hasNewSos = true;
    }
  }

  if (hasNewSos) {
    navigator.vibrate?.([400, 120, 400, 120, 600]);
    playRadarAlertTone();
  }
  renderSosBanner();
}

function appendMyTrailPoint(coords, ts = Date.now()) {
  if (state.session?.paused) return;
  if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return;
  const last = state.myTrail[state.myTrail.length - 1];
  if (last) {
    const moved = haversineDistance(last.lat, last.lng, coords.lat, coords.lng);
    if (!Number.isFinite(moved) || moved <= TRAIL_MIN_MOVE_M) {
      return;
    }
  }
  state.myTrail = [
    ...state.myTrail,
    {
      lat: Number(coords.lat.toFixed(6)),
      lng: Number(coords.lng.toFixed(6)),
      ts
    }
  ].slice(-5);
}

async function triggerQuickReply(text, to = 'all') {
  if (!state.session?.code || !state.session?.uid || !text) return;
  navigator.vibrate?.(14);
  const res = await sendQuickReply(state.session.code, state.session.uid, text, to);
  if (res?.ok === false) {
    showToast('Could not send quick reply');
    return;
  }
  if (to === 'all') {
    showToast(`Sent to squad: ${text}`);
  } else {
    const target = state.members.find((m) => m.uid === to);
    showToast(`Sent to ${target?.name || 'squadmate'}: ${text}`);
  }
}

function populateQuickReplyContainer(container) {
  if (!container) return;
  container.innerHTML = '';
  for (const text of QUICK_REPLIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quick-reply-chip';
    btn.dataset.replyText = text;
    btn.textContent = text;
    container.appendChild(btn);
  }
}

function openQrSheet() {
  if (!state.session?.code || !els.qrSheet) return;
  setStatusPanelOpen(false);
  const code = state.session.code;
  const inviteUrl = buildInviteUrl(code);
  if (els.qrCodeText) {
    els.qrCodeText.textContent = code;
  }
  if (els.qrCodeBox) {
    if (typeof window.qrcode === 'function') {
      try {
        const qr = window.qrcode(0, 'M');
        qr.addData(inviteUrl);
        qr.make();
        els.qrCodeBox.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
      } catch {
        els.qrCodeBox.textContent = code;
      }
    } else {
      els.qrCodeBox.textContent = code;
    }
  }
  els.qrSheet.hidden = false;
  updateOverlayBodyLock();
  els.btnCloseQrSheet?.focus();
}

function closeQrSheet() {
  if (els.qrSheet) els.qrSheet.hidden = true;
  updateOverlayBodyLock();
}

function openReplySheet(targetUid) {
  if (!targetUid || !els.replySheet) return;
  const target = state.members.find((m) => m.uid === targetUid);
  state.replyTargetUid = targetUid;
  if (els.replySheetTitle) {
    els.replySheetTitle.textContent = `REPLY TO ${(target?.name || 'SQUADMATE').toUpperCase()}`;
  }
  populateQuickReplyContainer(els.replySheetGrid);
  els.replySheet.hidden = false;
  updateOverlayBodyLock();
  els.replySheetGrid?.querySelector('.quick-reply-chip')?.focus();
}

function closeReplySheet() {
  state.replyTargetUid = null;
  if (els.replySheet) els.replySheet.hidden = true;
  updateOverlayBodyLock();
}

function maybeShowIosInstallGuide() {
  if (!els.iosInstallSheet) return;
  try {
    if (localStorage.getItem(IOS_INSTALL_DISMISSED_KEY) === '1') return;
  } catch {
    // Ignore storage error
  }
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|Chrome/.test(ua);
  const isStandalone = window.navigator.standalone === true
    || window.matchMedia?.('(display-mode: standalone)')?.matches;
  if (isIos && isSafari && !isStandalone) {
    els.iosInstallSheet.hidden = false;
  }
}

async function initBatteryMonitor() {
  if (typeof navigator.getBattery !== 'function') return;
  try {
    const battery = await navigator.getBattery();
    const update = () => {
      const level = Math.round(battery.level * 100);
      state.batteryLevel = level;
      if (level > 15 && state.hasSentLastWords) {
        state.hasSentLastWords = false;
      }
      if (state.session && !state.hasSentLastWords && level <= 10) {
        state.hasSentLastWords = true;
        saveSession({ ...state.session, status: 'Phone Dying', lastWords: true });
        renderStatusChips();
        showToast(`Battery ${level}% — sent final location`);
        performPing({ silent: true, showSyncToast: false, lastWords: true });
      }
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
  els.syncPill?.classList.toggle('is-live-tracking', !offline && state.isLiveMode);

  if (!els.syncLabel) return;
  if (offline) {
    els.syncLabel.textContent = 'OFFLINE';
  } else if (state.hasPendingWrites) {
    els.syncLabel.textContent = 'SYNCING';
  } else {
    els.syncLabel.textContent = 'LIVE';
  }
}

async function syncWakeLock() {
  const shouldKeepAwake = (state.isLiveMode || state.isFlaring) && document.visibilityState === 'visible';
  if (!shouldKeepAwake) {
    if (state.wakeLock) {
      try {
        await state.wakeLock.release();
      } catch {
        // Ignore release failures
      }
      state.wakeLock = null;
    }
    return;
  }

  if (state.wakeLock || !('wakeLock' in navigator) || typeof navigator.wakeLock?.request !== 'function') {
    return;
  }
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    state.wakeLock = sentinel;
    sentinel.addEventListener('release', () => {
      if (state.wakeLock === sentinel) {
        state.wakeLock = null;
      }
    });
  } catch {
    state.wakeLock = null;
  }
}

async function writeLivePing(coords) {
  if (!state.session || state.liveWriteInFlight) return;
  const now = Date.now();
  if (now - state.lastWrittenAt < LIVE_MIN_WRITE_MS) return;

  const isPaused = Boolean(state.session.paused);
  const effectiveCoords = isPaused ? null : (coords || state.myCoords);
  state.liveWriteInFlight = true;
  state.lastWrittenAt = now;
  if (effectiveCoords && Number.isFinite(effectiveCoords.lat) && Number.isFinite(effectiveCoords.lng)) {
    state.lastWrittenCoords = { lat: effectiveCoords.lat, lng: effectiveCoords.lng };
    appendMyTrailPoint(effectiveCoords, now);
  }

  try {
    await pingMember(state.session.code, state.session.uid, {
      name: state.session.name,
      lat: isPaused ? null : (effectiveCoords?.lat ?? null),
      lng: isPaused ? null : (effectiveCoords?.lng ?? null),
      acc: isPaused ? null : (effectiveCoords?.accuracy ?? null),
      status: state.session.status || 'Mainstage',
      battery: state.batteryLevel,
      ts: now,
      joinedAt: state.session.joinedAt,
      paused: isPaused,
      lastWords: Boolean(state.session.lastWords),
      trail: state.myTrail
    });
    state.lastPingTs = now;
    if (state.session?.uid && !state.newlyAddedUids.has(state.session.uid)) {
      state.updatedMemberUids.add(state.session.uid);
    }
    updateSyncIndicator();
  } finally {
    state.liveWriteInFlight = false;
  }
}

function maybeWriteLivePing({ heartbeat = false } = {}) {
  if (!state.session || !state.isLiveMode) return;
  const now = Date.now();
  const coords = state.myCoords;
  const hasCoords = coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng);

  let movedEnough = false;
  if (hasCoords) {
    if (!state.lastWrittenCoords) {
      movedEnough = true;
    } else {
      const dist = haversineDistance(
        state.lastWrittenCoords.lat,
        state.lastWrittenCoords.lng,
        coords.lat,
        coords.lng
      );
      movedEnough = Number.isFinite(dist) && dist > LIVE_MOVE_THRESHOLD_M;
    }
  }

  const heartbeatDue = heartbeat && (now - state.lastWrittenAt >= LIVE_HEARTBEAT_MS);
  if (!movedEnough && !heartbeatDue) return;

  const waitMs = LIVE_MIN_WRITE_MS - (now - state.lastWrittenAt);
  if (waitMs > 0) {
    if (!state.livePendingWriteTimer) {
      state.livePendingWriteTimer = setTimeout(() => {
        state.livePendingWriteTimer = null;
        if (state.isLiveMode) {
          maybeWriteLivePing({ heartbeat });
        }
      }, waitMs);
    }
    return;
  }

  clearTimeout(state.livePendingWriteTimer);
  state.livePendingWriteTimer = null;
  writeLivePing(coords);
}

function startLiveMode() {
  if (state.isLiveMode) return;
  state.isLiveMode = true;
  state.liveGpsDeniedWarned = false;
  updateSyncIndicator();
  syncWakeLock();

  if (navigator.geolocation && state.liveWatchId === null) {
    try {
      state.liveWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          const hadCoords = Boolean(state.myCoords);
          state.myCoords = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy || 0),
            source: 'gps'
          };
          if (!hadCoords && state.map) {
            state.map.setView([state.myCoords.lat, state.myCoords.lng], 17, { animate: true });
            state.mapHasAutoFit = true;
          }
          renderSquadList();
          renderSquadMap();
          if (els.compassOverlay && !els.compassOverlay.hidden) {
            renderRadarOverlay();
          }
          maybeWriteLivePing({ heartbeat: false });
        },
        (err) => {
          if (err?.code === 1 && !state.liveGpsDeniedWarned) {
            state.liveGpsDeniedWarned = true;
            showToast('GPS permission needed — allow location access');
          }
        },
        {
          enableHighAccuracy: true,
          maximumAge: 4000,
          timeout: 10_000
        }
      );
    } catch {
      state.liveWatchId = null;
    }
  }

  clearInterval(state.liveHeartbeatTimer);
  state.liveHeartbeatTimer = setInterval(() => {
    if (state.isLiveMode && state.session) {
      maybeWriteLivePing({ heartbeat: true });
    }
  }, LIVE_HEARTBEAT_MS);
}

function stopLiveMode() {
  if (!state.isLiveMode && state.liveWatchId === null && !state.liveHeartbeatTimer) {
    return;
  }
  state.isLiveMode = false;
  if (state.liveWatchId !== null && navigator.geolocation) {
    try {
      navigator.geolocation.clearWatch(state.liveWatchId);
    } catch {
      // Ignore watch cleanup error
    }
  }
  state.liveWatchId = null;
  clearInterval(state.liveHeartbeatTimer);
  state.liveHeartbeatTimer = null;
  clearTimeout(state.livePendingWriteTimer);
  state.livePendingWriteTimer = null;
  updateSyncIndicator();
  syncWakeLock();
}

function syncLiveMode({ triggerRefresh = false } = {}) {
  if (!state.session) {
    state.liveTriggerKey = '';
    state.liveTimedOut = false;
    stopLiveMode();
    return;
  }

  const reasons = [];
  if (state.session.status === 'Lost' || state.session.status === 'SOS') reasons.push('L');
  if (state.activeTarget) {
    const tKey = state.activeTarget.kind === 'member'
      ? `M:${state.activeTarget.uid}`
      : `${state.activeTarget.kind}:${state.activeTarget.id || 'main'}`;
    reasons.push(`R:${tKey}`);
  }
  if (state.activeSeekers.length > 0) {
    reasons.push(`S:${state.activeSeekers.map((s) => s.uid).sort().join(',')}`);
  }

  const nextKey = reasons.join('|');
  if (!nextKey) {
    state.liveTriggerKey = '';
    state.liveTimedOut = false;
    stopLiveMode();
    return;
  }

  if (nextKey !== state.liveTriggerKey || triggerRefresh) {
    state.liveTriggerKey = nextKey;
    state.liveTimedOut = false;
    state.liveLastRefreshTs = Date.now();
  }

  if (Date.now() - state.liveLastRefreshTs >= LIVE_MAX_IDLE_MS) {
    state.liveTimedOut = true;
    stopLiveMode();
    return;
  }

  startLiveMode();
}

function renderSeekingBanner() {
  if (!els.seekingBanner) return;
  const visibleSeeker = state.activeSeekers.find((s) => !state.dismissedSeekerUids.has(s.uid));
  if (!visibleSeeker) {
    els.seekingBanner.hidden = true;
    return;
  }
  const color = getMemberColor(visibleSeeker.uid);
  if (els.seekingBannerDot) {
    els.seekingBannerDot.style.backgroundColor = color.hex;
  }
  if (els.seekingBannerText) {
    els.seekingBannerText.textContent = `${(visibleSeeker.name || 'SQUADMATE').toUpperCase()} COMING TO YOU · STAY PUT`;
  }
  els.seekingBanner.hidden = false;
}

function handleIncomingSeekers(members) {
  const selfUid = state.session?.uid;
  const now = Date.now();
  const active = selfUid
    ? members.filter(
        (m) => m.uid !== selfUid
          && m.seeking?.uid === selfUid
          && Number.isFinite(m.seeking.ts)
          && now - m.seeking.ts < SEEKING_WINDOW_MS
      )
    : [];

  const activeUidSet = new Set(active.map((m) => m.uid));
  for (const prevUid of [...state.knownSeekerUids]) {
    if (!activeUidSet.has(prevUid)) {
      state.knownSeekerUids.delete(prevUid);
      state.dismissedSeekerUids.delete(prevUid);
    }
  }

  let detectedNew = false;
  for (const seeker of active) {
    if (!state.knownSeekerUids.has(seeker.uid)) {
      state.knownSeekerUids.add(seeker.uid);
      state.dismissedSeekerUids.delete(seeker.uid);
      detectedNew = true;
    }
  }

  state.activeSeekers = active;
  if (detectedNew) {
    navigator.vibrate?.([220, 100, 220]);
    playRadarAlertTone();
  }
  renderSeekingBanner();
  syncLiveMode({ triggerRefresh: detectedNew });
}

function renderStatusChips() {
  const activeStatus = state.session?.status || 'Mainstage';
  if (els.floatingStatusGrid) {
    els.floatingStatusGrid.innerHTML = '';
    for (const group of STATUS_GROUPS) {
      const block = document.createElement('div');
      block.className = 'status-group-block';

      const label = document.createElement('span');
      label.className = 'status-group-label';
      label.textContent = group.label;
      block.appendChild(label);

      const row = document.createElement('div');
      row.className = 'status-group-chips';

      for (const statusName of group.items) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'status-chip';
        if (statusName === 'Lost') chip.classList.add('is-lost-chip');
        if (statusName === 'SOS') chip.classList.add('is-sos-chip');
        const isSelected = statusName === activeStatus;
        if (isSelected) chip.classList.add('is-active');
        chip.dataset.status = statusName;
        chip.setAttribute('role', 'radio');
        chip.setAttribute('aria-checked', isSelected ? 'true' : 'false');
        chip.textContent = statusName;
        row.appendChild(chip);
      }

      block.appendChild(row);
      els.floatingStatusGrid.appendChild(block);
    }
  }

  if (els.btnStatusPause) {
    const isPaused = Boolean(state.session?.paused);
    els.btnStatusPause.classList.toggle('is-paused', isPaused);
    els.btnStatusPause.setAttribute('aria-checked', isPaused ? 'true' : 'false');
    els.btnStatusPause.textContent = isPaused
      ? 'PAUSED · TAP TO RESUME'
      : 'PAUSE SHARING';
  }

  if (els.endSquadWrap) {
    els.endSquadWrap.hidden = !isCurrentUserLeader();
  }
}

function setStatusPanelOpen(open, { restoreFocus = false } = {}) {
  if (!els.floatingStatusPanel) return;
  const shouldOpen = Boolean(open);
  if (shouldOpen) {
    renderStatusChips();
    if (els.statusQuickReplyGrid && els.statusQuickReplyGrid.childElementCount === 0) {
      populateQuickReplyContainer(els.statusQuickReplyGrid);
    }
  } else if (els.endSquadConfirm) {
    els.endSquadConfirm.hidden = true;
    if (els.btnStatusEndSquad) els.btnStatusEndSquad.hidden = false;
  }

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
  const isEmergency = nextStatus === 'Lost' || nextStatus === 'SOS';
  const wasPaused = Boolean(state.session.paused);
  const nextPaused = isEmergency ? false : wasPaused;
  const nextLastWords = nextStatus === 'Phone Dying' ? Boolean(state.session.lastWords) : false;

  saveSession({
    ...state.session,
    status: nextStatus,
    paused: nextPaused,
    lastWords: nextLastWords
  });
  if (isEmergency && wasPaused) {
    showToast('Location sharing resumed');
  }
  renderStatusChips();
  setStatusPanelOpen(false);
  syncLiveMode({ triggerRefresh: isEmergency });
  performPing({ silent: true, showSyncToast: true, lastWords: nextLastWords });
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

function isCurrentUserLeader() {
  return Boolean(state.session?.uid && state.session.uid === state.leaderUid);
}

function findStagePinForStatus(status) {
  const normalized = String(status || '').trim().toLowerCase();
  if (!normalized || !state.pins) return null;
  for (const [id, pin] of Object.entries(state.pins)) {
    if (
      pin &&
      pin.type === 'stage' &&
      Number.isFinite(pin.lat) &&
      Number.isFinite(pin.lng) &&
      String(pin.label || '').trim().toLowerCase() === normalized
    ) {
      return { id, ...pin };
    }
  }
  return null;
}

function renderRallyControls() {
  const hasRally = Boolean(state.rally && Number.isFinite(state.rally.lat) && Number.isFinite(state.rally.lng));
  if (els.btnRosterRally) els.btnRosterRally.hidden = !hasRally;
  if (els.btnStatusRally) els.btnStatusRally.hidden = !hasRally;

  if (!els.rallyBanner) return;
  const shouldShowBanner = hasRally
    && Number.isFinite(state.rally.ts)
    && state.rally.ts > state.rallyBannerDismissedTs;

  if (!shouldShowBanner) {
    els.rallyBanner.hidden = true;
    return;
  }
  if (els.rallyBannerText) {
    els.rallyBannerText.textContent = (state.rally.label || 'RALLY POINT').toUpperCase();
  }
  els.rallyBanner.hidden = false;
}

async function textMyLocation() {
  if (!state.session) return;
  if (!state.myCoords || !Number.isFinite(state.myCoords.lat) || !Number.isFinite(state.myCoords.lng)) {
    showToast('No GPS fix yet — tap PING to locate first');
    return;
  }

  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const lat = state.myCoords.lat.toFixed(6);
  const lng = state.myCoords.lng.toFixed(6);
  const acc = Number.isFinite(state.myCoords.accuracy) ? Math.round(state.myCoords.accuracy) : '?';
  const name = state.session.name || 'Friend';
  const status = state.session.status || 'Mainstage';
  const message = `UNLOST · ${name} · ${status} · https://maps.google.com/?q=${lat},${lng} · ±${acc}m · ${hh}:${mm}`;

  if (navigator.share) {
    try {
      await navigator.share({ title: 'UNLOST Location', text: message });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }

  const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const sep = isIos ? '&' : '?';
  const smsUrl = `sms:${sep}body=${encodeURIComponent(message)}`;

  try {
    const link = document.createElement('a');
    link.href = smsUrl;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('Opening SMS with your GPS coords');
  } catch {
    try {
      await navigator.clipboard.writeText(message);
      showToast('Location message copied');
    } catch {
      showToast('Could not open SMS app');
    }
  }
}

function loadOfflineMapMeta() {
  try {
    const raw = localStorage.getItem(OFFLINE_MAP_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function updateOfflineMapButton() {
  if (!els.btnMapDownload || state.isDownloadingMap) return;
  const saved = loadOfflineMapMeta();
  if (saved && saved.tileCount > 0) {
    els.btnMapDownload.textContent = 'MAP SAVED';
    els.btnMapDownload.classList.add('is-saved');
  } else {
    els.btnMapDownload.textContent = 'SAVE MAP';
    els.btnMapDownload.classList.remove('is-saved');
  }
}

function lonToTileX(lon, zoom) {
  const n = 2 ** zoom;
  return Math.max(0, Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)));
}

function latToTileY(lat, zoom) {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  const n = 2 ** zoom;
  return Math.max(
    0,
    Math.min(n - 1, Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n))
  );
}

function computeTileUrlsForBounds(bounds, zooms = [15, 16, 17, 18]) {
  const north = bounds.getNorth();
  const south = bounds.getSouth();
  const west = bounds.getWest();
  const east = bounds.getEast();
  const retinaSuffix = window.L?.Browser?.retina ? '@2x' : '';
  const urls = [];

  for (const z of zooms) {
    const minX = lonToTileX(west, z);
    const maxX = lonToTileX(east, z);
    const minY = latToTileY(north, z);
    const maxY = latToTileY(south, z);
    for (let x = minX; x <= maxX; x += 1) {
      for (let y = minY; y <= maxY; y += 1) {
        const sub = CARTO_SUBDOMAINS[Math.abs(x + y) % CARTO_SUBDOMAINS.length];
        urls.push(`https://${sub}.basemaps.cartocdn.com/dark_all/${z}/${x}/${y}${retinaSuffix}.png?key=${CARTO_API_KEY}`);
        if (urls.length > MAX_DOWNLOAD_TILES) {
          return urls;
        }
      }
    }
  }
  return urls;
}

async function downloadMapArea() {
  if (!state.map || state.isDownloadingMap) return;
  if (!('caches' in window)) {
    showToast('Offline map storage unavailable on this browser');
    return;
  }
  if (!navigator.onLine) {
    showToast('Offline — reconnect to download map');
    return;
  }

  const bounds = state.map.getBounds();
  const urls = computeTileUrlsForBounds(bounds, [15, 16, 17, 18]);
  if (urls.length === 0) {
    showToast('Zoom onto the venue before downloading');
    return;
  }
  if (urls.length > MAX_DOWNLOAD_TILES) {
    showToast(`Area too large (>${MAX_DOWNLOAD_TILES} tiles) — zoom in closer`);
    return;
  }

  state.isDownloadingMap = true;
  if (els.btnMapDownload) {
    els.btnMapDownload.disabled = true;
    els.btnMapDownload.classList.remove('is-saved');
    els.btnMapDownload.textContent = `SAVING 0/${urls.length}`;
  }

  let cache;
  try {
    cache = await caches.open(TILES_CACHE_NAME);
  } catch {
    state.isDownloadingMap = false;
    if (els.btnMapDownload) els.btnMapDownload.disabled = false;
    updateOfflineMapButton();
    showToast('Could not open offline map storage');
    return;
  }

  let nextIdx = 0;
  let completed = 0;
  let succeeded = 0;
  let failed = 0;
  let storageFull = false;

  const updateProgressLabel = () => {
    if (els.btnMapDownload) {
      els.btnMapDownload.textContent = `SAVING ${completed}/${urls.length}`;
    }
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const fetchTileWithRetry = async (url) => {
    try {
      return await fetch(url, { mode: 'no-cors' });
    } catch {
      await sleep(400);
      return fetch(url, { mode: 'no-cors' });
    }
  };

  const worker = async () => {
    while (!storageFull) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= urls.length) break;
      const url = urls[idx];
      try {
        const res = await fetchTileWithRetry(url);
        if (!res.ok && res.type !== 'opaque') {
          failed += 1;
        } else {
          try {
            await cache.put(url, res.clone());
            succeeded += 1;
          } catch (putErr) {
            if (putErr?.name === 'QuotaExceededError') {
              storageFull = true;
              break;
            }
            failed += 1;
          }
        }
      } catch {
        failed += 1;
      } finally {
        completed += 1;
        updateProgressLabel();
      }
      if (!storageFull && nextIdx < urls.length) {
        await sleep(80);
      }
    }
  };

  const workers = Array.from({ length: Math.min(TILE_CONCURRENCY, urls.length) }, () => worker());
  await Promise.all(workers);

  state.isDownloadingMap = false;
  if (els.btnMapDownload) els.btnMapDownload.disabled = false;

  if (storageFull) {
    showToast(`Storage full — saved ${succeeded}/${urls.length} tiles`);
    updateOfflineMapButton();
    return;
  }

  if (succeeded === 0) {
    showToast('Map download failed — check signal');
    updateOfflineMapButton();
    return;
  }

  try {
    localStorage.setItem(
      OFFLINE_MAP_KEY,
      JSON.stringify({
        north: Number(bounds.getNorth().toFixed(5)),
        south: Number(bounds.getSouth().toFixed(5)),
        east: Number(bounds.getEast().toFixed(5)),
        west: Number(bounds.getWest().toFixed(5)),
        tileCount: succeeded,
        savedAt: Date.now()
      })
    );
  } catch {
    // Ignore storage quota failure on metadata
  }

  updateOfflineMapButton();
  if (failed > 0) {
    showToast(`Saved ${succeeded}/${urls.length} tiles (${failed} failed)`);
  } else {
    showToast(`Offline map saved (${succeeded} tiles)`);
  }
}

function createMemberCard(member, index = 0) {
  const isSelf = member.uid === state.session?.uid;
  const isLeader = member.uid === state.leaderUid;
  const canRemove = state.session?.uid === state.leaderUid && !isSelf;
  const stale = isStale(member.ts);
  const isSos = member.status === 'SOS';
  const lost = member.status === 'Lost';
  const isPaused = Boolean(member.paused);
  const isLastWords = Boolean(member.lastWords);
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
  if (isSos) {
    card.classList.add('is-sos');
  } else if (lost) {
    card.classList.add('is-lost');
  }
  if (isLastWords && !isSos) card.classList.add('is-last-words');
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

  const colorDot = document.createElement('span');
  colorDot.className = 'member-color-dot';
  colorDot.style.backgroundColor = getMemberColor(member.uid).hex;
  colorDot.setAttribute('aria-hidden', 'true');
  nameWrap.appendChild(colorDot);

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
  if (lost || isSos) statusPill.classList.add('is-lost');
  statusPill.textContent = member.status || 'Mainstage';

  topRow.append(nameWrap, statusPill);

  const isSeekingActive = member.seeking?.uid
    && (!Number.isFinite(member.seeking.ts) || Date.now() - member.seeking.ts < SEEKING_WINDOW_MS);
  let seekingEl = null;
  if (isSeekingActive) {
    const targetMember = state.members.find((m) => m.uid === member.seeking.uid);
    const targetName = targetMember?.name || (member.seeking.uid === state.session?.uid ? 'you' : 'squadmate');
    seekingEl = document.createElement('div');
    seekingEl.className = 'member-seeking-label';
    seekingEl.textContent = `SEARCHING FOR ${targetName.toUpperCase()}`;
  }

  const bottomRow = document.createElement('div');
  bottomRow.className = 'member-bottom';

  const metrics = document.createElement('div');
  metrics.className = 'member-metrics';

  const distEl = document.createElement('span');
  distEl.className = 'member-distance';
  const matchedStagePin = findStagePinForStatus(member.status);
  if (isPaused) {
    distEl.textContent = 'PAUSED';
  } else if (isLastWords) {
    const battText = Number.isFinite(member.battery) ? `${member.battery}%` : '--%';
    distEl.textContent = `WENT DARK AT ${battText}`;
  } else if (matchedStagePin) {
    const stageDist = state.myCoords
      ? haversineDistance(state.myCoords.lat, state.myCoords.lng, matchedStagePin.lat, matchedStagePin.lng)
      : null;
    distEl.textContent = Number.isFinite(stageDist)
      ? `${matchedStagePin.label} · ${formatDistance(stageDist)}`
      : matchedStagePin.label;
  } else if (isSelf) {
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
    const msgBtn = document.createElement('button');
    msgBtn.type = 'button';
    msgBtn.className = 'member-nudge-btn';
    msgBtn.dataset.replyUid = member.uid;
    msgBtn.setAttribute('aria-label', `Send quick reply to ${member.name || 'member'}`);
    msgBtn.textContent = 'MSG';
    rightMeta.appendChild(msgBtn);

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
  if (seekingEl) {
    card.append(topRow, seekingEl, bottomRow);
  } else {
    card.append(topRow, bottomRow);
  }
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

  window.L.tileLayer(`https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=${CARTO_API_KEY}`, {
    subdomains: 'abcd',
    maxNativeZoom: 18,
    maxZoom: 20,
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
  }).addTo(map);

  map.on('contextmenu', (ev) => {
    if (ev?.latlng) {
      openPinSheet(ev.latlng);
    }
  });

  // Long-press on touch/mobile map opens the pin sheet at the pressed coordinates
  let mapHoldTimer = null;
  let mapHoldStart = null;
  let mapHoldLatLng = null;

  const cancelMapHold = () => {
    clearTimeout(mapHoldTimer);
    mapHoldTimer = null;
    mapHoldStart = null;
    mapHoldLatLng = null;
  };

  map.on('mousedown', (ev) => {
    if (ev.originalEvent?.button > 0) return;
    cancelMapHold();
    mapHoldLatLng = ev.latlng;
    mapHoldStart = { x: ev.originalEvent?.clientX || 0, y: ev.originalEvent?.clientY || 0 };
    mapHoldTimer = setTimeout(() => {
      const targetLatLng = mapHoldLatLng;
      cancelMapHold();
      if (targetLatLng) openPinSheet(targetLatLng);
    }, 550);
  });
  map.on('mousemove', (ev) => {
    if (!mapHoldStart || !ev.originalEvent) return;
    if (Math.hypot(ev.originalEvent.clientX - mapHoldStart.x, ev.originalEvent.clientY - mapHoldStart.y) > 10) {
      cancelMapHold();
    }
  });
  map.on('mouseup dragstart zoomstart movestart', cancelMapHold);

  const mapEl = map.getContainer();
  mapEl.addEventListener('touchstart', (ev) => {
    if (ev.touches.length !== 1) {
      cancelMapHold();
      return;
    }
    if (ev.target.closest('.map-toolbar, .map-pin-card, .map-nearby-bar, .leaflet-control-container, .map-marker, .map-pin-marker')) {
      return;
    }
    const touch = ev.touches[0];
    mapHoldStart = { x: touch.clientX, y: touch.clientY };
    const rect = mapEl.getBoundingClientRect();
    mapHoldLatLng = map.containerPointToLatLng([touch.clientX - rect.left, touch.clientY - rect.top]);
    clearTimeout(mapHoldTimer);
    mapHoldTimer = setTimeout(() => {
      const targetLatLng = mapHoldLatLng;
      cancelMapHold();
      if (targetLatLng) {
        navigator.vibrate?.(16);
        openPinSheet(targetLatLng);
      }
    }, 550);
  }, { passive: true });
  mapEl.addEventListener('touchmove', (ev) => {
    if (!mapHoldStart || ev.touches.length !== 1) {
      cancelMapHold();
      return;
    }
    const touch = ev.touches[0];
    if (Math.hypot(touch.clientX - mapHoldStart.x, touch.clientY - mapHoldStart.y) > 10) {
      cancelMapHold();
    }
  }, { passive: true });
  mapEl.addEventListener('touchend', cancelMapHold, { passive: true });
  mapEl.addEventListener('touchcancel', cancelMapHold, { passive: true });

  map.on('click', () => {
    closeMapPinCard();
  });

  state.map = map;
  updateOfflineMapButton();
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

function computeAgeOpacity(ts) {
  if (!Number.isFinite(ts)) return 0.4;
  const ageMs = Math.max(0, Date.now() - ts);
  if (ageMs <= 60_000) return 1;
  if (ageMs >= STALE_THRESHOLD_MS) return 0.4;
  const t = (ageMs - 60_000) / (STALE_THRESHOLD_MS - 60_000);
  return Number((1 - t * 0.6).toFixed(2));
}

function buildMemberIcon(member, dist) {
  const isSos = member.status === 'SOS';
  const lost = member.status === 'Lost';
  const isLastWords = Boolean(member.lastWords);
  const nameText = escapeHtml((member.name || 'ANON').toUpperCase());
  const distText = isLastWords
    ? escapeHtml(`DARK ${Number.isFinite(member.battery) ? `${member.battery}%` : '--%'}`)
    : (Number.isFinite(dist)
      ? escapeHtml(formatDistance(dist).replace(/\s+/g, '').toUpperCase())
      : '--');
  const fill = isSos || lost ? '#FF1A1A' : '#0A0A0A';
  const stroke = isSos ? '#FFFFFF' : (lost ? '#FF1A1A' : '#F2F2F2');
  const dashAttr = isLastWords && !isSos && !lost ? ' stroke-dasharray="3 2"' : '';
  const dotColor = escapeHtml(getMemberColor(member.uid).hex);
  const markerClasses = ['map-marker'];
  if (isSos) markerClasses.push('is-sos');
  else if (lost) markerClasses.push('is-lost');
  if (isLastWords) markerClasses.push('is-last-words');

  return window.L.divIcon({
    className: 'unlost-marker-icon',
    iconSize: [148, 48],
    iconAnchor: [74, 18],
    html: `
      <div class="${markerClasses.join(' ')}">
        <svg class="map-member-tri" width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
          <polygon points="10,2 18,18 2,18" fill="${fill}" stroke="${stroke}" stroke-width="2"${dashAttr}/>
        </svg>
        <span class="map-marker-tag"><span class="map-marker-dot" style="background:${dotColor}" aria-hidden="true"></span>${nameText} · ${distText}</span>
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

function buildPinIcon(pin, isRally = false, highlightFirstAid = false) {
  const type = isRally ? 'rally' : (pin.type || 'spot');
  const labelText = escapeHtml((pin.label || PIN_TYPE_LABELS[type] || 'PIN').toUpperCase());
  const iconSvg = getPinIconSvg(type);
  let extraClass = isRally ? ' is-rally' : (type === 'stage' ? ' is-stage' : '');
  if (highlightFirstAid && type === 'firstaid') {
    extraClass += ' is-firstaid-highlight';
  }

  return window.L.divIcon({
    className: 'unlost-marker-icon',
    iconSize: [120, 50],
    iconAnchor: [60, 20],
    html: `
      <div class="map-pin-marker${extraClass}">
        <span class="map-pin-badge" aria-hidden="true">${iconSvg}</span>
        <span class="map-pin-tag">${labelText}</span>
      </div>
    `
  });
}

function renderMapPinCard() {
  if (!els.mapPinCard) return;
  const sel = state.selectedPin;
  if (!sel) {
    els.mapPinCard.hidden = true;
    return;
  }

  let data = null;
  let isRally = false;
  if (sel.kind === 'rally') {
    if (!state.rally) {
      state.selectedPin = null;
      els.mapPinCard.hidden = true;
      return;
    }
    data = state.rally;
    isRally = true;
  } else {
    const p = state.pins?.[sel.id];
    if (!p) {
      state.selectedPin = null;
      els.mapPinCard.hidden = true;
      return;
    }
    data = { id: sel.id, ...p };
  }

  els.mapPinCard.classList.toggle('is-rally', isRally);
  if (els.mapPinCardType) {
    els.mapPinCardType.textContent = isRally ? 'RALLY' : (PIN_TYPE_LABELS[data.type] || 'PIN');
  }
  if (els.mapPinCardLabel) {
    els.mapPinCardLabel.textContent = data.label || (isRally ? 'Rally Point' : 'Pin');
  }
  if (els.mapPinCardDist) {
    const dist = state.myCoords && Number.isFinite(data.lat) && Number.isFinite(data.lng)
      ? haversineDistance(state.myCoords.lat, state.myCoords.lng, data.lat, data.lng)
      : null;
    els.mapPinCardDist.textContent = Number.isFinite(dist) ? formatDistance(dist) : '-- m';
  }
  if (els.btnPinDelete) {
    const canDelete = isRally
      ? isCurrentUserLeader()
      : (isCurrentUserLeader() || data.by === state.session?.uid);
    els.btnPinDelete.hidden = !canDelete;
    els.btnPinDelete.textContent = isRally ? 'CLEAR' : 'DELETE';
  }
  els.mapPinCard.hidden = false;
}

function selectMapPin(pinRef) {
  state.selectedPin = pinRef;
  renderMapPinCard();
}

function closeMapPinCard() {
  state.selectedPin = null;
  if (els.mapPinCard) els.mapPinCard.hidden = true;
}

function setPinSheetType(type) {
  const isLeader = isCurrentUserLeader();
  const nextType = type === 'stage' && !isLeader ? 'spot' : type;
  state.selectedPinType = nextType;

  const chips = els.pinTypeGrid ? els.pinTypeGrid.querySelectorAll('.pin-type-chip') : [];
  for (const chip of chips) {
    const active = chip.dataset.pinType === nextType;
    chip.classList.toggle('is-active', active);
    chip.setAttribute('aria-checked', active ? 'true' : 'false');
  }
  if (els.pinStagePicks) {
    els.pinStagePicks.hidden = !(nextType === 'stage' && isLeader);
  }
}

function openPinSheet(latlng) {
  if (!els.pinSheet || !latlng || !Number.isFinite(latlng.lat) || !Number.isFinite(latlng.lng)) return;
  setStatusPanelOpen(false);
  closeMapPinCard();
  state.pendingPinCoords = { lat: latlng.lat, lng: latlng.lng };

  const isLeader = isCurrentUserLeader();
  const stageChip = els.pinTypeGrid?.querySelector('[data-pin-type="stage"]');
  if (stageChip) stageChip.hidden = !isLeader;
  if (els.btnSetRally) els.btnSetRally.hidden = !isLeader;

  setPinSheetType('spot');
  if (els.inputPinLabel) els.inputPinLabel.value = '';
  els.pinSheet.hidden = false;
  updateOverlayBodyLock();
  els.inputPinLabel?.focus();
}

function closePinSheet() {
  state.pendingPinCoords = null;
  if (els.pinSheet) els.pinSheet.hidden = true;
  updateOverlayBodyLock();
}

function recenterMap(animate = true) {
  if (!state.map || typeof window.L === 'undefined') return;
  const points = [];
  if (!state.session?.paused && state.myCoords && Number.isFinite(state.myCoords.lat) && Number.isFinite(state.myCoords.lng)) {
    points.push([state.myCoords.lat, state.myCoords.lng]);
  }
  for (const member of state.members) {
    if (member.paused) continue;
    if (Number.isFinite(member.lat) && Number.isFinite(member.lng)) {
      points.push([member.lat, member.lng]);
    }
  }
  for (const pin of Object.values(state.pins || {})) {
    if (pin && Number.isFinite(pin.lat) && Number.isFinite(pin.lng)) {
      points.push([pin.lat, pin.lng]);
    }
  }
  if (state.rally && Number.isFinite(state.rally.lat) && Number.isFinite(state.rally.lng)) {
    points.push([state.rally.lat, state.rally.lng]);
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
  const activeCircleKeys = new Set();
  const activeTrailKeys = new Set();
  const anySosActive = state.session?.status === 'SOS' || state.members.some((m) => m.status === 'SOS');

  const selfMember = state.members.find((m) => m.uid === selfUid);
  const selfPaused = Boolean(state.session?.paused || selfMember?.paused);
  const selfPos = selfPaused
    ? null
    : (state.myCoords
      || (selfMember && Number.isFinite(selfMember.lat) && Number.isFinite(selfMember.lng)
        ? { lat: selfMember.lat, lng: selfMember.lng, accuracy: selfMember.acc }
        : null));
  const selfAcc = selfPaused
    ? null
    : (Number.isFinite(state.myCoords?.accuracy)
      ? state.myCoords.accuracy
      : (Number.isFinite(selfMember?.acc) ? selfMember.acc : null));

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

    if (Number.isFinite(selfAcc) && selfAcc > 0) {
      activeCircleKeys.add(selfUid);
      const existingCircle = state.mapCircles.get(selfUid);
      if (existingCircle) {
        existingCircle.setLatLng([selfPos.lat, selfPos.lng]);
        existingCircle.setRadius(selfAcc);
      } else {
        const circle = window.L.circle([selfPos.lat, selfPos.lng], {
          radius: selfAcc,
          color: '#F2F2F2',
          fillColor: '#F2F2F2',
          fillOpacity: 0.05,
          opacity: 0.25,
          weight: 1,
          interactive: false
        }).addTo(state.map);
        state.mapCircles.set(selfUid, circle);
      }
    }
  }

  let closestNearby = null;
  let closestDist = Infinity;

  for (const member of state.members) {
    if (member.uid === selfUid) continue;
    if (member.paused) continue;
    if (!Number.isFinite(member.lat) || !Number.isFinite(member.lng)) continue;

    activeKeys.add(member.uid);
    const ageOpacity = computeAgeOpacity(member.ts);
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
      existing.setOpacity(ageOpacity);
    } else {
      const marker = window.L.marker([member.lat, member.lng], {
        icon,
        opacity: ageOpacity,
        riseOnHover: true
      }).addTo(state.map);
      marker.on('click', () => openRadarOverlay(member.uid));
      state.mapMarkers.set(member.uid, marker);
    }

    if (Number.isFinite(member.acc) && member.acc > 0) {
      activeCircleKeys.add(member.uid);
      const isAlert = member.status === 'Lost' || member.status === 'SOS';
      const circleColor = isAlert ? '#FF1A1A' : getMemberColor(member.uid).hex;
      const strokeOp = Number((0.28 * ageOpacity).toFixed(2));
      const fillOp = Number((0.06 * ageOpacity).toFixed(2));
      const existingCircle = state.mapCircles.get(member.uid);
      if (existingCircle) {
        existingCircle.setLatLng([member.lat, member.lng]);
        existingCircle.setRadius(member.acc);
        existingCircle.setStyle({
          color: circleColor,
          fillColor: circleColor,
          opacity: strokeOp,
          fillOpacity: fillOp
        });
      } else {
        const circle = window.L.circle([member.lat, member.lng], {
          radius: member.acc,
          color: circleColor,
          fillColor: circleColor,
          fillOpacity: fillOp,
          opacity: strokeOp,
          weight: 1,
          interactive: false
        }).addTo(state.map);
        state.mapCircles.set(member.uid, circle);
      }
    }
  }

  for (const [key, marker] of state.mapMarkers.entries()) {
    if (!activeKeys.has(key)) {
      marker.remove();
      state.mapMarkers.delete(key);
    }
  }

  for (const [key, circle] of state.mapCircles.entries()) {
    if (!activeCircleKeys.has(key)) {
      circle.remove();
      state.mapCircles.delete(key);
    }
  }

  // Render fading breadcrumb trails for each non-paused member
  for (const member of state.members) {
    const isSelf = member.uid === selfUid;
    if (member.paused || (isSelf && selfPaused)) continue;
    const rawTrail = isSelf && state.myTrail.length > 0 ? state.myTrail : member.trail;
    if (!Array.isArray(rawTrail) || rawTrail.length === 0) continue;

    const pts = rawTrail
      .filter((pt) => pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng))
      .slice(-5);
    const curLat = isSelf ? selfPos?.lat : member.lat;
    const curLng = isSelf ? selfPos?.lng : member.lng;
    if (Number.isFinite(curLat) && Number.isFinite(curLng)) {
      const lastPt = pts[pts.length - 1];
      if (!lastPt || haversineDistance(lastPt.lat, lastPt.lng, curLat, curLng) > 2) {
        pts.push({ lat: curLat, lng: curLng, ts: member.ts || Date.now() });
      }
    }
    if (pts.length < 2) continue;

    activeTrailKeys.add(member.uid);
    const existingTrail = state.trailLayers.get(member.uid);
    if (existingTrail) {
      existingTrail.remove();
    }

    const isAlert = member.status === 'Lost' || member.status === 'SOS';
    const trailColor = isAlert ? '#FF1A1A' : (isSelf ? '#F2F2F2' : getMemberColor(member.uid).hex);
    const group = window.L.layerGroup();

    window.L.polyline(
      pts.map((pt) => [pt.lat, pt.lng]),
      {
        color: trailColor,
        weight: 1.5,
        opacity: 0.38,
        interactive: false
      }
    ).addTo(group);

    // Draw fading dots for breadcrumb history points (excluding the live head marker)
    const historyPts = pts.slice(0, -1);
    const denom = Math.max(1, historyPts.length - 1);
    historyPts.forEach((pt, idx) => {
      const opacity = Number((0.2 + (idx / denom) * 0.5).toFixed(2));
      window.L.circleMarker([pt.lat, pt.lng], {
        radius: 3,
        stroke: false,
        fillColor: trailColor,
        fillOpacity: opacity,
        interactive: false
      }).addTo(group);
    });

    group.addTo(state.map);
    state.trailLayers.set(member.uid, group);
  }
  for (const [uid, trailGroup] of state.trailLayers.entries()) {
    if (!activeTrailKeys.has(uid)) {
      trailGroup.remove();
      state.trailLayers.delete(uid);
    }
  }

  // Render room shared pins
  const activePinIds = new Set();
  for (const [pinId, pin] of Object.entries(state.pins || {})) {
    if (!pin || !Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) continue;
    activePinIds.add(pinId);
    const icon = buildPinIcon(pin, false, anySosActive);
    const existingPin = state.pinMarkers.get(pinId);
    if (existingPin) {
      existingPin.setLatLng([pin.lat, pin.lng]);
      existingPin.setIcon(icon);
    } else {
      const marker = window.L.marker([pin.lat, pin.lng], {
        icon,
        zIndexOffset: 250,
        riseOnHover: true
      }).addTo(state.map);
      marker.on('click', (ev) => {
        window.L.DomEvent.stopPropagation(ev);
        selectMapPin({ kind: 'pin', id: pinId });
      });
      state.pinMarkers.set(pinId, marker);
    }
  }
  for (const [pinId, marker] of state.pinMarkers.entries()) {
    if (!activePinIds.has(pinId)) {
      marker.remove();
      state.pinMarkers.delete(pinId);
    }
  }

  // Render crimson-outlined rally marker
  if (state.rally && Number.isFinite(state.rally.lat) && Number.isFinite(state.rally.lng)) {
    const rallyIcon = buildPinIcon(state.rally, true);
    if (state.rallyMarker) {
      state.rallyMarker.setLatLng([state.rally.lat, state.rally.lng]);
      state.rallyMarker.setIcon(rallyIcon);
    } else {
      const marker = window.L.marker([state.rally.lat, state.rally.lng], {
        icon: rallyIcon,
        zIndexOffset: 420,
        riseOnHover: true
      }).addTo(state.map);
      marker.on('click', (ev) => {
        window.L.DomEvent.stopPropagation(ev);
        selectMapPin({ kind: 'rally' });
      });
      state.rallyMarker = marker;
    }
  } else if (state.rallyMarker) {
    state.rallyMarker.remove();
    state.rallyMarker = null;
  }

  // Dotted lines from stale (>5 min) member GPS to matching stage pin
  const activeLineKeys = new Set();
  const now = Date.now();
  for (const member of state.members) {
    if (member.paused) continue;
    if (!Number.isFinite(member.lat) || !Number.isFinite(member.lng)) continue;
    const isStaleForStage = !Number.isFinite(member.ts) || now - member.ts > STALE_WARNING_MS;
    if (!isStaleForStage) continue;
    const stagePin = findStagePinForStatus(member.status);
    if (!stagePin) continue;

    activeLineKeys.add(member.uid);
    const latlngs = [[member.lat, member.lng], [stagePin.lat, stagePin.lng]];
    const lineColor = (member.status === 'Lost' || member.status === 'SOS') ? '#FF1A1A' : getMemberColor(member.uid).hex;
    const existingLine = state.stageLines.get(member.uid);
    if (existingLine) {
      existingLine.setLatLngs(latlngs);
      existingLine.setStyle({ color: lineColor });
    } else {
      const line = window.L.polyline(latlngs, {
        color: lineColor,
        weight: 1.5,
        opacity: 0.65,
        dashArray: '4 6',
        interactive: false
      }).addTo(state.map);
      state.stageLines.set(member.uid, line);
    }
  }
  for (const [uid, line] of state.stageLines.entries()) {
    if (!activeLineKeys.has(uid)) {
      line.remove();
      state.stageLines.delete(uid);
    }
  }

  renderMapPinCard();

  if (closestNearby && Number.isFinite(closestDist) && !state.selectedPin) {
    const label = `${escapeHtml((closestNearby.name || 'MEMBER').toUpperCase())} · ${Math.round(closestDist)}M · COMPASS`;
    const isNearbyAlert = closestNearby.status === 'Lost' || closestNearby.status === 'SOS';
    els.mapNearbyBar.innerHTML = `<button type="button" class="map-nearby-btn${isNearbyAlert ? ' is-lost' : ''}" data-uid="${escapeHtml(closestNearby.uid)}">${label}</button>`;
    els.mapNearbyBar.hidden = false;
  } else {
    els.mapNearbyBar.hidden = true;
    els.mapNearbyBar.innerHTML = '';
  }

  if (!state.mapHasAutoFit && (activeKeys.size > 0 || activePinIds.size > 0 || state.rallyMarker)) {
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
  const ref = state.activeTarget;
  if (!ref) return null;
  if (ref.kind === 'member') {
    const m = state.members.find((item) => item.uid === ref.uid);
    return m ? { kind: 'member', ...m } : null;
  }
  if (ref.kind === 'rally') {
    if (!state.rally || !Number.isFinite(state.rally.lat) || !Number.isFinite(state.rally.lng)) return null;
    return {
      kind: 'rally',
      name: state.rally.label || 'Rally Point',
      status: 'RALLY',
      lat: state.rally.lat,
      lng: state.rally.lng,
      ts: state.rally.ts
    };
  }
  if (ref.kind === 'pin') {
    const pin = state.pins?.[ref.id];
    if (!pin || !Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) return null;
    return {
      kind: 'pin',
      id: ref.id,
      type: pin.type || 'spot',
      name: pin.label || PIN_TYPE_LABELS[pin.type] || 'Shared Pin',
      status: PIN_TYPE_LABELS[pin.type] || 'PIN',
      lat: pin.lat,
      lng: pin.lng,
      ts: pin.ts
    };
  }
  return null;
}

function stopProximityHaptics() {
  clearTimeout(state.proxHapticTimer);
  state.proxHapticTimer = null;
  state.wasRadarAligned = false;
}

function updateRadarVisualPulse(dist, aheadErr) {
  if (Number.isFinite(dist)) {
    const clamped = Math.min(200, Math.max(15, dist));
    const ratio = (clamped - 15) / (200 - 15);
    const pulseSec = (0.55 + ratio * 1.65).toFixed(2);
    els.radarDial?.style.setProperty('--radar-pulse-duration', `${pulseSec}s`);
    els.radarDial?.classList.add('is-pulsing');
  } else {
    els.radarDial?.classList.remove('is-pulsing');
  }

  const aligned = Number.isFinite(aheadErr) && aheadErr <= 15;
  els.radarDial?.classList.toggle('is-aligned', aligned);
  els.radarArrow?.classList.toggle('is-aligned', aligned);
}

function triggerRadarProximityHaptics(dist, aheadErr) {
  if (!Number.isFinite(dist) || !els.compassOverlay || els.compassOverlay.hidden) {
    stopProximityHaptics();
    return;
  }

  const now = Date.now();
  const isAligned = Number.isFinite(aheadErr) && aheadErr <= 15;
  if (isAligned && (!state.wasRadarAligned || now - state.lastAlignVibrateTs >= 1500)) {
    state.lastAlignVibrateTs = now;
    navigator.vibrate?.([40, 60, 40]);
  }
  state.wasRadarAligned = isAligned;

  const clamped = Math.min(200, Math.max(20, dist));
  const intervalMs = Math.round(300 + ((clamped - 20) / (200 - 20)) * 1700);

  if (now - state.lastProxVibrateTs >= intervalMs) {
    state.lastProxVibrateTs = now;
    if (!isAligned) {
      navigator.vibrate?.(35);
    }
  }

  if (!state.proxHapticTimer) {
    state.proxHapticTimer = setTimeout(() => {
      state.proxHapticTimer = null;
      const target = getActiveTarget();
      if (!target || !state.myCoords || !Number.isFinite(target.lat) || !Number.isFinite(target.lng)) {
        return;
      }
      const nextDist = haversineDistance(state.myCoords.lat, state.myCoords.lng, target.lat, target.lng);
      const nextBearing = calculateBearing(state.myCoords.lat, state.myCoords.lng, target.lat, target.lng);
      const nextRel = relativeArrowAngle(nextBearing, state.deviceHeading);
      const nextAhead = Math.min(nextRel, 360 - nextRel);
      triggerRadarProximityHaptics(nextDist, nextAhead);
    }, Math.max(250, intervalMs));
  }
}

function updateCompassHealthUi() {
  if (els.radarTiltWarning) {
    els.radarTiltWarning.hidden = !(state.compassState === 'active' && state.compassHealth.isTilted);
  }
  if (els.radarCalibrateBanner) {
    els.radarCalibrateBanner.hidden = !(
      state.compassState === 'active'
      && state.compassHealth.isJittery
      && !state.calibrateDismissed
    );
  }
}

function renderRadarGeometry() {
  const target = getActiveTarget();
  if (!target || !els.compassOverlay || els.compassOverlay.hidden) return;

  if (target.kind === 'member' && target.paused) {
    if (els.radarDistance) {
      els.radarDistance.textContent = 'PAUSED';
      els.radarDistance.classList.remove('is-close');
    }
    if (els.btnRadarFlare) els.btnRadarFlare.hidden = true;
    if (els.radarBearing) els.radarBearing.textContent = 'LOCATION SHARING PAUSED';
    updateRadarVisualPulse(null, null);
    stopProximityHaptics();
    return;
  }

  if (state.myCoords && Number.isFinite(target.lat) && Number.isFinite(target.lng)) {
    const dist = haversineDistance(state.myCoords.lat, state.myCoords.lng, target.lat, target.lng);
    const bearing = calculateBearing(state.myCoords.lat, state.myCoords.lng, target.lat, target.lng);
    const relAngle = relativeArrowAngle(bearing, state.deviceHeading);
    const aheadErr = Math.min(relAngle, 360 - relAngle);

    state.arrowVisualAngle = unwrapAngle(state.arrowVisualAngle, relAngle);
    state.ringVisualAngle = unwrapAngle(state.ringVisualAngle, -state.deviceHeading);

    const myAcc = Number.isFinite(state.myCoords.accuracy) ? state.myCoords.accuracy : 0;
    const theirAcc = Number.isFinite(target.acc) ? target.acc : 0;
    const closeThreshold = Math.max(myAcc, theirAcc, 15);
    const isClose = Number.isFinite(dist) && dist <= closeThreshold;

    if (els.radarDistance) {
      els.radarDistance.textContent = isClose ? 'NEARBY · LOOK AROUND' : formatDistance(dist);
      els.radarDistance.classList.toggle('is-close', isClose);
    }
    if (els.btnRadarFlare) {
      els.btnRadarFlare.hidden = !(isClose && target.kind === 'member');
    }
    if (els.radarBearing) {
      els.radarBearing.textContent = `${cardinalDirection(bearing)} · ${String(Math.round(bearing)).padStart(3, '0')}°`;
    }
    if (els.radarArrow) els.radarArrow.style.transform = `rotate(${state.arrowVisualAngle.toFixed(1)}deg)`;
    if (els.radarCompassRing) els.radarCompassRing.style.transform = `rotate(${state.ringVisualAngle.toFixed(1)}deg)`;

    updateRadarVisualPulse(dist, aheadErr);
    triggerRadarProximityHaptics(dist, aheadErr);
  } else {
    const targetMissingCoords = !Number.isFinite(target.lat) || !Number.isFinite(target.lng);
    if (els.radarDistance) {
      els.radarDistance.textContent = '-- m';
      els.radarDistance.classList.remove('is-close');
    }
    if (els.btnRadarFlare) els.btnRadarFlare.hidden = true;
    if (els.radarBearing) {
      els.radarBearing.textContent = targetMissingCoords ? 'NO GPS LOCATION' : 'WAITING FOR GPS';
    }
    updateRadarVisualPulse(null, null);
    stopProximityHaptics();
  }
}

function updateCompassControls() {
  if (!els.btnEnableCompass || !els.radarHeadingMeta) return;
  if (state.compassState === 'active') {
    els.btnEnableCompass.textContent = 'Compass Active';
    els.btnEnableCompass.disabled = true;
    els.radarHeadingMeta.textContent = `Live heading ${Math.round(state.deviceHeading)}°`;
  } else if (state.compassState === 'listening') {
    els.btnEnableCompass.textContent = 'Calibrating...';
    els.btnEnableCompass.disabled = false;
    els.radarHeadingMeta.textContent = 'Move phone in figure-8';
  } else if (state.compassState === 'denied') {
    els.btnEnableCompass.textContent = 'Enable Compass';
    els.btnEnableCompass.disabled = false;
    els.radarHeadingMeta.textContent = 'Compass denied · drag dial to turn';
  } else if (state.compassState === 'unavailable') {
    els.btnEnableCompass.textContent = 'Enable Compass';
    els.btnEnableCompass.disabled = false;
    els.radarHeadingMeta.textContent = 'No compass · drag dial to turn';
  } else {
    els.btnEnableCompass.textContent = 'Enable Compass';
    els.btnEnableCompass.disabled = false;
    els.radarHeadingMeta.textContent = CompassController.requiresPermission()
      ? 'Tap Enable Compass for live direction'
      : 'Tap Enable Compass or drag dial';
  }
}

function renderRadarOverlay() {
  const target = getActiveTarget();
  if (!target) {
    closeRadarOverlay();
    return;
  }

  const isMember = target.kind === 'member';
  if (els.radarName) els.radarName.textContent = target.name || (isMember ? 'Squad Member' : 'Pin');
  if (els.radarStatus) {
    els.radarStatus.textContent = target.status || (isMember ? 'Mainstage' : 'PIN');
    els.radarStatus.classList.toggle(
      'is-lost',
      target.status === 'Lost' || target.status === 'SOS' || target.kind === 'rally'
    );
  }
  if (els.radarAge) {
    els.radarAge.textContent = isMember
      ? formatAge(target.ts)
      : (target.kind === 'rally' ? `RALLY · ${formatAge(target.ts)}` : `PINNED · ${formatAge(target.ts)}`);
  }
  if (els.radarSubSep) els.radarSubSep.hidden = !isMember;
  if (els.radarBattery) {
    els.radarBattery.hidden = !isMember;
    if (isMember) {
      els.radarBattery.textContent = Number.isFinite(target.battery) ? `${target.battery}% battery` : 'Battery --%';
    }
  }
  if (els.radarQuickReplyRow) {
    els.radarQuickReplyRow.hidden = !isMember;
    if (isMember && els.radarQuickReplyRow.childElementCount === 0) {
      populateQuickReplyContainer(els.radarQuickReplyRow);
    }
  }
  if (els.radarNudgeRow) {
    els.radarNudgeRow.hidden = !isMember;
  }

  const now = Date.now();
  const isTargetFlashing = isMember && target.flare && Number.isFinite(target.flare.ts) && now - target.flare.ts < FLARE_WINDOW_MS;
  if (els.radarFlareBanner) {
    els.radarFlareBanner.hidden = !isTargetFlashing;
    if (isTargetFlashing) {
      const targetColor = getMemberColor(target.uid);
      if (els.radarFlareSwatch) {
        els.radarFlareSwatch.style.backgroundColor = targetColor.hex;
        els.radarFlareSwatch.classList.toggle('is-strobe', target.flare.mode === 'strobe');
      }
      if (els.radarFlareText) {
        els.radarFlareText.textContent = `${(target.name || 'SQUADMATE').toUpperCase()} IS FLASHING`;
      }
    }
  }

  const ageMs = Number.isFinite(target.ts) ? Math.max(0, now - target.ts) : Infinity;
  const isWarningOld = isMember && ageMs > STALE_WARNING_MS;
  if (els.radarStaleBanner) {
    els.radarStaleBanner.hidden = !isWarningOld;
    if (isWarningOld && els.radarStaleText) {
      els.radarStaleText.textContent = Number.isFinite(ageMs)
        ? `${Math.max(5, Math.floor(ageMs / 60_000))}M OLD · MAY HAVE MOVED`
        : 'NO GPS YET · TAP REQUEST PING';
    }
  }
  els.btnRadarRequestPing?.classList.toggle('is-highlighted', isWarningOld);

  renderRadarGeometry();
  updateCompassControls();
  updateCompassHealthUi();
}

function updateOverlayBodyLock() {
  const radarOpen = Boolean(els.compassOverlay && !els.compassOverlay.hidden);
  const flareOpen = Boolean(els.flareOverlay && !els.flareOverlay.hidden);
  const pinSheetOpen = Boolean(els.pinSheet && !els.pinSheet.hidden);
  const qrSheetOpen = Boolean(els.qrSheet && !els.qrSheet.hidden);
  const replySheetOpen = Boolean(els.replySheet && !els.replySheet.hidden);
  document.body.classList.toggle(
    'overlay-open',
    radarOpen || flareOpen || pinSheetOpen || qrSheetOpen || replySheetOpen
  );
}

function openRadarOverlay(targetOrUid) {
  const nextTarget = typeof targetOrUid === 'string'
    ? { kind: 'member', uid: targetOrUid }
    : targetOrUid;
  if (!nextTarget) return;

  setStatusPanelOpen(false);
  closePinSheet();
  state.lastFocusedBeforeRadar = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;
  state.activeTarget = nextTarget;
  state.arrowVisualAngle = 0;
  state.ringVisualAngle = 0;
  state.calibrateDismissed = false;
  els.compassOverlay.hidden = false;
  updateOverlayBodyLock();
  renderRadarOverlay();
  els.btnCloseRadar?.focus();

  clearInterval(state.seekingRefreshTimer);
  state.seekingRefreshTimer = null;
  if (nextTarget.kind === 'member' && state.session?.code && state.session?.uid) {
    setMemberSeeking(state.session.code, state.session.uid, { uid: nextTarget.uid, ts: Date.now() });
    state.seekingRefreshTimer = setInterval(() => {
      if (state.session?.code && state.session?.uid && state.activeTarget?.kind === 'member') {
        setMemberSeeking(state.session.code, state.session.uid, {
          uid: state.activeTarget.uid,
          ts: Date.now()
        });
      }
    }, SEEKING_REFRESH_MS);
  }
  syncLiveMode({ triggerRefresh: true });

  // On non-iOS browsers without explicit permission gate, auto-start sensor
  if (!CompassController.requiresPermission()) {
    compass.start();
  }
}

function closeRadarOverlay() {
  const wasSeekingMember = state.activeTarget?.kind === 'member';
  state.activeTarget = null;
  clearInterval(state.seekingRefreshTimer);
  state.seekingRefreshTimer = null;
  stopProximityHaptics();
  updateRadarVisualPulse(null, null);

  if (wasSeekingMember && state.session?.code && state.session?.uid) {
    setMemberSeeking(state.session.code, state.session.uid, null);
  }

  els.compassOverlay.hidden = true;
  updateOverlayBodyLock();
  if (state.viewMode !== 'map' || CompassController.requiresPermission()) {
    compass.stop();
    state.compassState = 'idle';
  }
  syncLiveMode();
  if (state.lastFocusedBeforeRadar && document.contains(state.lastFocusedBeforeRadar)) {
    state.lastFocusedBeforeRadar.focus();
  }
  state.lastFocusedBeforeRadar = null;
}

function setFlareMode(mode, { fromUser = false } = {}) {
  const reducedMotion = prefersReducedMotion();
  const requestedStrobe = mode === 'strobe';
  const nextMode = requestedStrobe && !reducedMotion ? 'strobe' : 'steady';
  state.flareMode = nextMode;

  if (requestedStrobe && reducedMotion && fromUser) {
    showToast('Reduced motion on — steady beacon active');
  }

  if (els.flareOverlay) {
    els.flareOverlay.classList.toggle('is-strobe', nextMode === 'strobe');
  }
  if (els.btnFlareSteady) {
    els.btnFlareSteady.classList.toggle('is-active', nextMode === 'steady');
    els.btnFlareSteady.setAttribute('aria-pressed', nextMode === 'steady' ? 'true' : 'false');
  }
  if (els.btnFlareStrobe) {
    els.btnFlareStrobe.classList.toggle('is-active', nextMode === 'strobe');
    els.btnFlareStrobe.setAttribute('aria-pressed', nextMode === 'strobe' ? 'true' : 'false');
  }
  if (els.flareModeHint) {
    if (reducedMotion) {
      els.flareModeHint.textContent = 'REDUCED MOTION · STEADY';
    } else {
      els.flareModeHint.textContent = nextMode === 'strobe'
        ? 'STROBE ON · HOLD UP'
        : 'STEADY · HOLD UP';
    }
  }

  if (state.isFlaring && state.session?.code && state.session?.uid) {
    setMemberFlare(state.session.code, state.session.uid, {
      ts: Date.now(),
      mode: nextMode
    });
  }
}

function openFlareOverlay() {
  if (!state.session || !els.flareOverlay) return;
  setStatusPanelOpen(false);
  state.lastFocusedBeforeFlare = document.activeElement instanceof HTMLElement
    ? document.activeElement
    : null;

  const color = getMemberColor(state.session.uid);
  els.flareOverlay.style.setProperty('--flare-bg', color.hex);
  els.flareOverlay.style.setProperty('--flare-ink', color.ink);
  if (els.flareName) {
    els.flareName.textContent = (state.session.name || 'UNLOST').toUpperCase();
  }

  state.isFlaring = true;
  els.flareOverlay.hidden = false;
  setFlareMode(state.flareMode || 'steady');
  updateOverlayBodyLock();
  syncWakeLock();

  clearInterval(state.flareRefreshTimer);
  state.flareRefreshTimer = setInterval(() => {
    if (state.isFlaring && state.session?.code && state.session?.uid) {
      setMemberFlare(state.session.code, state.session.uid, {
        ts: Date.now(),
        mode: state.flareMode
      });
    }
  }, FLARE_REFRESH_MS);

  els.btnFlareSteady?.focus();
}

function closeFlareOverlay() {
  const wasFlaring = state.isFlaring;
  state.isFlaring = false;
  clearInterval(state.flareRefreshTimer);
  state.flareRefreshTimer = null;
  els.btnFlareExit?.classList.remove('is-holding');

  if (els.flareOverlay) {
    els.flareOverlay.hidden = true;
    els.flareOverlay.classList.remove('is-strobe');
  }
  updateOverlayBodyLock();
  syncWakeLock();

  if (wasFlaring && state.session?.code && state.session?.uid) {
    setMemberFlare(state.session.code, state.session.uid, null);
  }
  if (state.lastFocusedBeforeFlare && document.contains(state.lastFocusedBeforeFlare)) {
    state.lastFocusedBeforeFlare.focus();
  }
  state.lastFocusedBeforeFlare = null;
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

async function performPing({ silent = false, showSyncToast = true, lastWords } = {}) {
  if (!state.session || state.isPinging) return;

  state.isPinging = true;
  els.navBtnPing?.classList.add('is-pinging');
  triggerPingRing();

  try {
    const isPaused = Boolean(state.session.paused);
    if (!isPaused) {
      const hadCoords = Boolean(state.myCoords);
      const coords = await acquirePosition();
      if (coords) {
        state.myCoords = coords;
      }

      if (!hadCoords && state.myCoords && state.map && Number.isFinite(state.myCoords.lat) && Number.isFinite(state.myCoords.lng)) {
        state.map.setView([state.myCoords.lat, state.myCoords.lng], 17, { animate: true });
        state.mapHasAutoFit = true;
      }
    }

    const now = Date.now();
    state.lastWrittenAt = now;
    if (!isPaused && state.myCoords && Number.isFinite(state.myCoords.lat) && Number.isFinite(state.myCoords.lng)) {
      state.lastWrittenCoords = { lat: state.myCoords.lat, lng: state.myCoords.lng };
      appendMyTrailPoint(state.myCoords, now);
    }

    const effectiveLastWords = typeof lastWords === 'boolean'
      ? lastWords
      : Boolean(state.session.lastWords);

    const { queued } = await pingMember(state.session.code, state.session.uid, {
      name: state.session.name,
      lat: isPaused ? null : (state.myCoords?.lat ?? null),
      lng: isPaused ? null : (state.myCoords?.lng ?? null),
      acc: isPaused ? null : (state.myCoords?.accuracy ?? null),
      status: state.session.status || 'Mainstage',
      battery: state.batteryLevel,
      ts: now,
      joinedAt: state.session.joinedAt,
      paused: isPaused,
      lastWords: effectiveLastWords,
      trail: state.myTrail
    });

    state.lastPingTs = now;
    if (state.session?.uid && !state.newlyAddedUids.has(state.session.uid)) {
      state.updatedMemberUids.add(state.session.uid);
    }
    updateSyncIndicator();
    renderSquadList();
    renderSquadMap();
    renderSosBanner();
    renderRadarOverlay();

    if (showSyncToast) {
      if (isPaused) {
        showToast('Location sharing paused');
      } else {
        showToast(queued ? 'Queued offline — will sync' : 'Spot pinged');
      }
    }
  } finally {
    state.isPinging = false;
    els.navBtnPing?.classList.remove('is-pinging');
  }
}

function startTimers() {
  stopTimers();
  state.autoPingTimer = setInterval(() => {
    if (document.visibilityState === 'visible' && state.session && !state.isLiveMode) {
      performPing({ silent: true, showSyncToast: false });
    }
  }, AUTO_PING_MS);

  state.freshnessTimer = setInterval(() => {
    if (!state.session) return;
    syncLiveMode();
    renderSosBanner();
    renderSeekingBanner();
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
  state.activeSeekers = [];
  state.knownSeekerUids.clear();
  state.dismissedSeekerUids.clear();
  state.myTrail = [];
  state.hasSentLastWords = Boolean(normalizedSession.lastWords);
  state.alertedSosUids.clear();
  state.activeSosTargetUid = null;
  state.activeMsgBanner = null;
  state.replyTargetUid = null;
  state.liveTimedOut = false;
  state.liveTriggerKey = '';
  state.liveLastRefreshTs = 0;
  state.lastWrittenAt = 0;
  state.lastWrittenCoords = null;
  state.pins = {};
  state.rally = null;
  state.lastSeenRallyTs = 0;
  state.rallyBannerDismissedTs = 0;
  state.hasLoadedInitialMeta = false;
  closeMapPinCard();
  closePinSheet();
  closeQrSheet();
  closeReplySheet();
  renderSosBanner();
  renderMsgBanner();
  renderSeekingBanner();
  renderRallyControls();
  syncLiveMode({ triggerRefresh: normalizedSession.status === 'Lost' || normalizedSession.status === 'SOS' });
  state.roomLeaderUid = isOwner ? normalizedSession.uid : null;
  state.leaderUid = resolveLeaderUid();

  if (els.lobbyView) els.lobbyView.hidden = true;
  if (els.squadView) els.squadView.hidden = false;
  if (els.headerSquadCode) els.headerSquadCode.textContent = normalizedSession.code;

  renderStatusChips();
  updateSyncIndicator();
  updateOfflineMapButton();

  if (isOwner && !isCreator) {
    setSquadLeader(normalizedSession.code, normalizedSession.uid);
  }

  state.unsubscribeMeta?.();
  state.unsubscribeMeta = subscribeSquadMeta(normalizedSession.code, ({ leaderUid, pins, rally }) => {
    if (leaderUid) {
      state.roomLeaderUid = isOwner ? normalizedSession.uid : leaderUid;
    } else if (!isOwner) {
      state.roomLeaderUid = null;
    }
    state.leaderUid = resolveLeaderUid();
    state.pins = pins && typeof pins === 'object' ? pins : {};

    const nextRally = rally && Number.isFinite(rally.lat) && Number.isFinite(rally.lng) ? rally : null;
    const prevRallyTs = state.lastSeenRallyTs;
    state.rally = nextRally;
    if (nextRally && Number.isFinite(nextRally.ts)) {
      if (state.hasLoadedInitialMeta && nextRally.ts > prevRallyTs) {
        showToast(`Rally point set: ${nextRally.label || 'Rally Point'}`);
        navigator.vibrate?.([140, 80, 140]);
      }
      state.lastSeenRallyTs = Math.max(state.lastSeenRallyTs, nextRally.ts);
    }
    state.hasLoadedInitialMeta = true;

    renderStatusChips();
    renderRallyControls();
    renderSquadList();
    renderSquadMap();
    if (els.compassOverlay && !els.compassOverlay.hidden) {
      renderRadarOverlay();
    }
  });

  state.unsubscribe?.();
  state.unsubscribe = subscribeSquad(normalizedSession.code, ({ members, hasPendingWrites }) => {
    const selfMember = members.find((m) => m.uid === state.session?.uid);
    const selfPresent = Boolean(selfMember);
    if (selfPresent) {
      state.hasSeenSelfInSquad = true;
      if (state.myTrail.length === 0 && Array.isArray(selfMember.trail) && selfMember.trail.length > 0) {
        state.myTrail = selfMember.trail
          .filter((pt) => pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng))
          .slice(-5);
      }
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
    handleIncomingSos(members);
    handleIncomingMessages(members);
    handleIncomingSeekers(members);
    renderStatusChips();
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

async function leaveSquadRoom({ skipRemoteLeave = false } = {}) {
  const leavingCode = state.session?.code;
  const leavingUid = state.session?.uid;

  stopTimers();
  state.unsubscribe?.();
  state.unsubscribe = null;
  state.unsubscribeMeta?.();
  state.unsubscribeMeta = null;
  closePinSheet();
  closeQrSheet();
  closeReplySheet();
  closeMapPinCard();
  closeFlareOverlay();
  closeRadarOverlay();
  stopLiveMode();
  setStatusPanelOpen(false);
  setViewMode('roster');
  for (const marker of state.mapMarkers.values()) {
    marker.remove();
  }
  state.mapMarkers.clear();
  for (const circle of state.mapCircles.values()) {
    circle.remove();
  }
  state.mapCircles.clear();
  for (const trailGroup of state.trailLayers.values()) {
    trailGroup.remove();
  }
  state.trailLayers.clear();
  for (const marker of state.pinMarkers.values()) {
    marker.remove();
  }
  state.pinMarkers.clear();
  if (state.rallyMarker) {
    state.rallyMarker.remove();
    state.rallyMarker = null;
  }
  for (const line of state.stageLines.values()) {
    line.remove();
  }
  state.stageLines.clear();
  if (state.map) {
    state.map.remove();
    state.map = null;
  }
  state.mapHasAutoFit = false;
  state.roomLeaderUid = null;
  state.leaderUid = null;
  state.pins = {};
  state.rally = null;
  state.lastSeenRallyTs = 0;
  state.rallyBannerDismissedTs = 0;
  state.hasLoadedInitialMeta = false;
  state.hasSeenSelfInSquad = false;
  state.knownMemberSnapshots.clear();
  state.newlyAddedUids.clear();
  state.updatedMemberUids.clear();
  state.activeSeekers = [];
  state.knownSeekerUids.clear();
  state.dismissedSeekerUids.clear();
  state.myTrail = [];
  state.hasSentLastWords = false;
  state.alertedSosUids.clear();
  state.activeSosTargetUid = null;
  state.activeMsgBanner = null;
  state.replyTargetUid = null;
  state.liveTimedOut = false;
  state.liveTriggerKey = '';
  state.liveLastRefreshTs = 0;
  state.lastWrittenAt = 0;
  state.lastWrittenCoords = null;
  state.members = [];
  renderSosBanner();
  renderMsgBanner();
  renderSeekingBanner();
  renderRallyControls();
  clearTimeout(state.pingRingTimer);
  state.pingRingTimer = null;
  els.navBtnPing?.classList.remove('is-ping-ring', 'is-pinging');
  clearSession();
  state.lastPingTs = null;

  els.squadView.hidden = true;
  els.lobbyView.hidden = false;
  els.inputSquadCode.value = '';

  if (leavingCode) {
    removeCreatedSquad(leavingCode);
  }

  if (!skipRemoteLeave && leavingCode && leavingUid) {
    await leaveSquadMember(leavingCode, leavingUid);
  }
}

function bindEvents() {
  els.btnCreateSquad?.addEventListener('click', async () => {
    const nickname = els.inputNickname?.value.trim() || '';
    if (!nickname) {
      showLobbyError('Enter a nickname');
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
      showLobbyError('Enter a nickname');
      els.inputNickname?.focus();
      return;
    }
    if (code.length !== 6) {
      showLobbyError('Enter a 6-character code');
      els.inputSquadCode?.focus();
      return;
    }

    els.btnJoinSquad.disabled = true;
    try {
      await initStore();
      const roomCheck = await checkSquadExists(code);
      if (roomCheck.offline) {
        showLobbyError('Offline — reconnect to join');
        return;
      }
      if (roomCheck.error) {
        showLobbyError('Slow signal — try joining again');
        return;
      }
      if (!roomCheck.exists) {
        showLobbyError('Squad not found — check code');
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

  els.btnCopyCode?.addEventListener('click', () => {
    if (!state.session?.code) return;
    openQrSheet();
  });

  els.qrSheetBackdrop?.addEventListener('click', closeQrSheet);
  els.btnCloseQrSheet?.addEventListener('click', closeQrSheet);

  els.btnQrCopy?.addEventListener('click', async () => {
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

  els.btnQrShare?.addEventListener('click', async () => {
    if (!state.session?.code) return;
    const code = state.session.code;
    const invite = buildInviteUrl(code);
    const text = `Join my UNLOST squad (${code}): ${invite}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'UNLOST Squad Invite', text, url: invite });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(invite);
      showToast('Copied invite link');
    } catch {
      showToast(`Squad code: ${code}`);
    }
  });

  els.btnSosOpenCompass?.addEventListener('click', () => {
    if (state.activeSosTargetUid) {
      openRadarOverlay(state.activeSosTargetUid);
    }
  });

  els.btnDismissMsgBanner?.addEventListener('click', () => {
    state.activeMsgBanner = null;
    renderMsgBanner();
  });

  els.statusQuickReplyGrid?.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.quick-reply-chip');
    if (!btn) return;
    const text = btn.dataset.replyText;
    if (!text) return;
    setStatusPanelOpen(false);
    await triggerQuickReply(text, 'all');
  });

  els.radarQuickReplyRow?.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.quick-reply-chip');
    if (!btn || state.activeTarget?.kind !== 'member') return;
    const text = btn.dataset.replyText;
    if (!text) return;
    await triggerQuickReply(text, state.activeTarget.uid);
  });

  els.replySheetBackdrop?.addEventListener('click', closeReplySheet);
  els.btnCloseReplySheet?.addEventListener('click', closeReplySheet);
  els.replySheetGrid?.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('.quick-reply-chip');
    if (!btn || !state.replyTargetUid) return;
    const text = btn.dataset.replyText;
    const targetUid = state.replyTargetUid;
    closeReplySheet();
    if (text) {
      await triggerQuickReply(text, targetUid);
    }
  });

  els.btnStatusPause?.addEventListener('click', () => {
    if (!state.session) return;
    const nextPaused = !state.session.paused;
    navigator.vibrate?.(14);
    saveSession({ ...state.session, paused: nextPaused });
    renderStatusChips();
    performPing({ silent: true, showSyncToast: true });
  });

  els.btnStatusEndSquad?.addEventListener('click', () => {
    if (!isCurrentUserLeader()) {
      showToast('Only the squad leader can end the squad');
      return;
    }
    if (els.btnStatusEndSquad) els.btnStatusEndSquad.hidden = true;
    if (els.endSquadConfirm) els.endSquadConfirm.hidden = false;
  });

  els.btnCancelEndSquad?.addEventListener('click', () => {
    if (els.endSquadConfirm) els.endSquadConfirm.hidden = true;
    if (els.btnStatusEndSquad) els.btnStatusEndSquad.hidden = false;
  });

  els.btnConfirmEndSquad?.addEventListener('click', async () => {
    if (!state.session?.code || !isCurrentUserLeader()) {
      showToast('Only the squad leader can end the squad');
      return;
    }
    const code = state.session.code;
    els.btnConfirmEndSquad.disabled = true;
    try {
      state.isLeavingVoluntarily = true;
      const res = await endSquadRoom(code);
      if (res?.ok === false) {
        state.isLeavingVoluntarily = false;
        showToast('Could not end squad — check signal');
        return;
      }
      await leaveSquadRoom({ skipRemoteLeave: true });
      showToast('Squad ended — all data deleted');
    } finally {
      els.btnConfirmEndSquad.disabled = false;
    }
  });

  els.btnDismissIosInstall?.addEventListener('click', () => {
    try {
      localStorage.setItem(IOS_INSTALL_DISMISSED_KEY, '1');
    } catch {
      // Ignore storage error
    }
    if (els.iosInstallSheet) els.iosInstallSheet.hidden = true;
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

  els.btnStatusFlare?.addEventListener('click', openFlareOverlay);

  const openRallyRadar = () => {
    if (!state.rally) {
      showToast('No rally point set');
      return;
    }
    openRadarOverlay({ kind: 'rally' });
  };
  els.btnRosterRally?.addEventListener('click', openRallyRadar);
  els.btnStatusRally?.addEventListener('click', openRallyRadar);
  els.btnRallyBannerGo?.addEventListener('click', openRallyRadar);
  els.btnDismissRallyBanner?.addEventListener('click', () => {
    if (state.rally && Number.isFinite(state.rally.ts)) {
      state.rallyBannerDismissedTs = state.rally.ts;
    }
    renderRallyControls();
  });

  els.btnStatusSms?.addEventListener('click', () => {
    setStatusPanelOpen(false);
    textMyLocation();
  });

  els.btnMapAddPin?.addEventListener('click', () => {
    if (!state.map) return;
    openPinSheet(state.map.getCenter());
  });

  els.btnMapDownload?.addEventListener('click', () => {
    downloadMapArea();
  });

  els.btnPinCardClose?.addEventListener('click', closeMapPinCard);
  els.btnPinNavigate?.addEventListener('click', () => {
    if (!state.selectedPin) return;
    const ref = state.selectedPin;
    closeMapPinCard();
    openRadarOverlay(ref);
  });

  els.btnPinDelete?.addEventListener('click', async () => {
    if (!state.selectedPin || !state.session?.code) return;
    const sel = state.selectedPin;
    if (sel.kind === 'rally') {
      if (!isCurrentUserLeader()) {
        showToast('Only the squad leader can clear the rally point');
        return;
      }
      const res = await setRallyPoint(state.session.code, null);
      if (res?.ok !== false) {
        closeMapPinCard();
        showToast('Rally point cleared');
      } else {
        showToast('Could not clear rally point');
      }
      return;
    }

    const pin = state.pins?.[sel.id];
    if (!pin) {
      closeMapPinCard();
      return;
    }
    if (!isCurrentUserLeader() && pin.by !== state.session.uid) {
      showToast('You can only delete your own pins');
      return;
    }
    const res = await removePin(state.session.code, sel.id);
    if (res?.ok !== false) {
      closeMapPinCard();
      showToast('Pin removed');
    } else {
      showToast('Could not remove pin');
    }
  });

  els.pinSheetBackdrop?.addEventListener('click', closePinSheet);
  els.btnClosePinSheet?.addEventListener('click', closePinSheet);

  els.pinTypeGrid?.addEventListener('click', (ev) => {
    const chip = ev.target.closest('.pin-type-chip');
    if (!chip) return;
    if (chip.dataset.pinType === 'stage' && !isCurrentUserLeader()) {
      showToast('Only the squad leader can place stage pins');
      return;
    }
    setPinSheetType(chip.dataset.pinType);
  });

  els.pinStagePicks?.addEventListener('click', (ev) => {
    const chip = ev.target.closest('.stage-pick-chip');
    if (!chip || !els.inputPinLabel) return;
    els.inputPinLabel.value = chip.dataset.stageName || '';
  });

  els.btnSavePin?.addEventListener('click', async () => {
    if (!state.session?.code || !state.pendingPinCoords) return;
    const type = state.selectedPinType || 'spot';
    if (type === 'stage' && !isCurrentUserLeader()) {
      showToast('Only the squad leader can place stage pins');
      return;
    }
    const rawLabel = (els.inputPinLabel?.value || '').trim();
    const label = rawLabel || (type === 'stage' ? STAGE_ONLY_NAMES[0] : (PIN_TYPE_LABELS[type] || 'Spot'));
    const coords = state.pendingPinCoords;
    els.btnSavePin.disabled = true;
    try {
      const res = await addPin(state.session.code, {
        type,
        label,
        lat: coords.lat,
        lng: coords.lng,
        by: state.session.uid,
        ts: Date.now()
      });
      if (res?.ok !== false) {
        closePinSheet();
        showToast(`Pinned ${label}`);
      } else {
        showToast('Could not save pin');
      }
    } finally {
      els.btnSavePin.disabled = false;
    }
  });

  els.btnSetRally?.addEventListener('click', async () => {
    if (!state.session?.code || !state.pendingPinCoords) return;
    if (!isCurrentUserLeader()) {
      showToast('Only the squad leader can set the rally point');
      return;
    }
    const label = (els.inputPinLabel?.value || '').trim() || 'Rally Point';
    const coords = state.pendingPinCoords;
    els.btnSetRally.disabled = true;
    try {
      const res = await setRallyPoint(state.session.code, {
        lat: coords.lat,
        lng: coords.lng,
        label,
        ts: Date.now(),
        by: state.session.uid
      });
      if (res?.ok !== false) {
        closePinSheet();
        showToast(`Rally point set: ${label}`);
      } else {
        showToast('Could not set rally point');
      }
    } finally {
      els.btnSetRally.disabled = false;
    }
  });

  els.btnDismissSeeking?.addEventListener('click', () => {
    for (const seeker of state.activeSeekers) {
      state.dismissedSeekerUids.add(seeker.uid);
    }
    renderSeekingBanner();
  });

  els.btnRadarFlare?.addEventListener('click', openFlareOverlay);

  els.btnDismissCalibrate?.addEventListener('click', () => {
    state.calibrateDismissed = true;
    updateCompassHealthUi();
  });

  els.btnFlareSteady?.addEventListener('click', () => setFlareMode('steady', { fromUser: true }));
  els.btnFlareStrobe?.addEventListener('click', () => setFlareMode('strobe', { fromUser: true }));

  if (els.btnFlareExit) {
    let holdTimer = null;
    let holdPointerId = null;

    const cancelHold = () => {
      clearTimeout(holdTimer);
      holdTimer = null;
      holdPointerId = null;
      els.btnFlareExit.classList.remove('is-holding');
    };

    const startHold = () => {
      if (holdTimer !== null) return;
      els.btnFlareExit.classList.add('is-holding');
      holdTimer = setTimeout(() => {
        cancelHold();
        navigator.vibrate?.(18);
        closeFlareOverlay();
      }, 500);
    };

    els.btnFlareExit.addEventListener('pointerdown', (ev) => {
      if (ev.button > 0 || holdPointerId !== null) return;
      ev.preventDefault();
      holdPointerId = ev.pointerId;
      els.btnFlareExit.setPointerCapture?.(ev.pointerId);
      startHold();
    });
    els.btnFlareExit.addEventListener('pointerup', (ev) => {
      if (ev.pointerId === holdPointerId) cancelHold();
    });
    els.btnFlareExit.addEventListener('pointercancel', cancelHold);
    els.btnFlareExit.addEventListener('lostpointercapture', cancelHold);

    els.btnFlareExit.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      if (!ev.repeat) startHold();
    });
    els.btnFlareExit.addEventListener('keyup', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') cancelHold();
    });
    els.btnFlareExit.addEventListener('blur', cancelHold);
    window.addEventListener('blur', cancelHold);
  }

  els.navBtnPing?.addEventListener('click', () => {
    navigator.vibrate?.(18);
    performPing({ silent: false, showSyncToast: true });
  });

  els.squadList?.addEventListener('click', async (ev) => {
    const replyBtn = ev.target.closest('button[data-reply-uid]');
    if (replyBtn) {
      ev.stopPropagation();
      openReplySheet(replyBtn.dataset.replyUid);
      return;
    }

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
      if (state.activeTarget?.kind === 'member' && state.activeTarget.uid === targetUid) {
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
    window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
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

  els.btnRadarSms?.addEventListener('click', () => {
    textMyLocation();
  });

  els.btnRadarRequestPing?.addEventListener('click', () => {
    if (state.activeTarget?.kind === 'member') sendPingRequest(state.activeTarget.uid);
  });

  els.btnRadarShareNudge?.addEventListener('click', () => {
    shareNudgeLink();
  });

  document.addEventListener('pointerdown', unlockAudio, { passive: true });
  document.addEventListener('click', unlockAudio);

  // Allow dragging the radar dial to simulate heading on desktop or sensorless devices
  let dialPointerId = null;
  let lastPointerAngle = 0;

  const getPointerAngle = (ev) => {
    const rect = els.radarDial.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI;
  };

  els.radarDial?.addEventListener('pointerdown', (ev) => {
    if (state.compassState === 'active' || dialPointerId !== null) return;
    dialPointerId = ev.pointerId;
    lastPointerAngle = getPointerAngle(ev);
    els.radarDial.setPointerCapture?.(ev.pointerId);
  });

  els.radarDial?.addEventListener('pointermove', (ev) => {
    if (ev.pointerId !== dialPointerId) return;
    const nextAngle = getPointerAngle(ev);
    const delta = nextAngle - lastPointerAngle;
    lastPointerAngle = nextAngle;
    state.deviceHeading = ((state.deviceHeading - delta) % 360 + 360) % 360;
    if (els.radarHeadingMeta) {
      els.radarHeadingMeta.textContent = `Simulated heading ${Math.round(state.deviceHeading)}°`;
    }
    renderRadarGeometry();
  });

  const stopDrag = (ev) => {
    if (!ev || ev.pointerId === undefined || ev.pointerId === dialPointerId) {
      dialPointerId = null;
    }
  };
  els.radarDial?.addEventListener('pointerup', stopDrag);
  els.radarDial?.addEventListener('pointercancel', stopDrag);
  els.radarDial?.addEventListener('lostpointercapture', () => {
    dialPointerId = null;
  });
  window.addEventListener('blur', () => {
    dialPointerId = null;
  });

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
    if (document.visibilityState === 'visible') {
      syncWakeLock();
      if (state.session) {
        syncLiveMode();
        if (!state.isLiveMode) {
          performPing({ silent: true, showSyncToast: false });
        }
      }
    }
  });

  document.addEventListener('click', (ev) => {
    if (!els.floatingStatusPanel || els.floatingStatusPanel.hidden) return;
    if (els.floatingStatusPanel.contains(ev.target) || els.navBtnStatus?.contains(ev.target)) {
      return;
    }
    setStatusPanelOpen(false);
  });

  const trapModalTab = (container, ev) => {
    if (ev.key !== 'Tab' || !container) return;
    const focusables = [...container.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')]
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
  };

  window.addEventListener('keydown', (ev) => {
    if (els.flareOverlay && !els.flareOverlay.hidden) {
      trapModalTab(els.flareOverlay, ev);
      return;
    }

    if (els.qrSheet && !els.qrSheet.hidden) {
      if (ev.key === 'Escape') {
        closeQrSheet();
        return;
      }
      trapModalTab(els.qrSheet, ev);
      return;
    }

    if (els.replySheet && !els.replySheet.hidden) {
      if (ev.key === 'Escape') {
        closeReplySheet();
        return;
      }
      trapModalTab(els.replySheet, ev);
      return;
    }

    if (els.pinSheet && !els.pinSheet.hidden) {
      if (ev.key === 'Escape') {
        closePinSheet();
        return;
      }
      trapModalTab(els.pinSheet, ev);
      return;
    }

    if (!els.compassOverlay.hidden) {
      if (ev.key === 'Escape') {
        closeRadarOverlay();
        return;
      }
      trapModalTab(els.compassOverlay, ev);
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
  const rawQueryCode = urlParams.get('squad') || '';
  const queryCode = rawQueryCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (queryCode && els.inputSquadCode) {
    els.inputSquadCode.value = queryCode;
  }

  await initStore();
  initBatteryMonitor();
  registerServiceWorker();
  maybeShowIosInstallGuide();

  const existing = loadSession();
  if (queryCode && existing?.code !== queryCode) {
    if (els.lobbyView) els.lobbyView.hidden = false;
    if (els.squadView) els.squadView.hidden = true;
    els.inputNickname?.focus();
    return;
  }

  if (existing) {
    enterSquadRoom(existing);
  } else {
    if (els.lobbyView) els.lobbyView.hidden = false;
    if (els.squadView) els.squadView.hidden = true;
  }
}

boot();
