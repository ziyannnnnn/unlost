# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

A small group of friends (under 10 people) attending Tomorrowland who split up across festival stages and need to find each other reliably without trading phone numbers or setting up accounts.

## Product Purpose

UNLOST is a zero-login squad locator PWA. A user enters a nickname, creates or joins a verified 6-character squad room, shares a stage or utility status alongside their spot, nudges a crewmate to ping back, and walks straight toward them using a live directional compass radar or dark field map. Success means locating a friend in seconds with minimal taps, one-handed, even in poor or absent network signal.

## Positioning

A zero-login, zero-account night-field utility engineered specifically for festival crowd conditions: compact ~60-byte coordinate pings, offline queueing and persistent local caching, GPS-optional roster entry, and a directional compass lock-on that works locally even when remote data stalls.

## Operating Context

- Outdoors at night in loud, packed festival crowds with glare, darkness, and unstable or absent cell connectivity.
- Operated one-handed in a hurry, often while walking or holding a drink.
- Installed and run on both iOS Safari (Add to Home Screen PWA) and Android Chrome.
- Operated in **Operate** mode: clarity, contrast, and speed take priority over decoration.

## Capabilities and Constraints

### Core Capabilities
- Zero-login entry via nickname and verified 6-character squad codes (`createSquadRoom` + `checkSquadExists` reject mistyped, nonexistent, or deleted rooms).
- Unique case-insensitive nicknames enforced within each squad (`fetchSquadMembersOnce`).
- Leader role with persistent reclaim across reloads and single-tap member removal (`REMOVE`), plus automatic empty-room cleanup on voluntary leave (`leaveSquadMember`).
- 10 Tomorrowland stage and utility statuses (`Mainstage`, `Freedom`, `CORE`, `Crystal Garden`, `Codex`, `Papillon`, `Moosebar`, `Water`, `Meet at Exit`, `Lost`).
- Manual `PING`, 10-minute automatic visibility-aware background ping (`600_000 ms`), and `NUDGE` / `Request Ping` alerts with two-tone oscillator chime, vibration (where supported), toast notice, and automatic response ping within a 3-minute window.
- GPS-optional roster check-in (`pingMember` accepts `null` coordinates when location is unavailable or denied).
- Monochrome dark Leaflet field map (keyless OpenStreetMap tiles) with rotating self chevron, crewmate triangle markers, `<= 50 m` nearby compass handoff banner, and `RECENTER`.
- Full-screen Compass Lock-On directional radar with bearing, distance, stale indicator (`> 15 min`), `iOS` permission request, and drag-to-simulate fallback for sensorless devices.

### Technical & Cross-Device Constraints
- **Zero-build vanilla stack:** Vanilla HTML5, CSS3, and ES6 JavaScript modules only; zero build step, no frameworks, and no Tailwind or shadcn.
- **Offline-first:** Bad or absent signal is the normal case, not an edge case; Firestore `persistentLocalCache` and Service Worker shell caching (`sw.js`) must preserve usability offline.
- **Cross-OS parity:** Must work cleanly on both iOS Safari (Home Screen PWA) and Android Chrome. Because iOS Safari does not support `navigator.vibrate`, every haptic alert must pair with an unmistakable visual (and audio, when unlocked) signal.
- **Small squad scale:** Designed for intimate groups under 10 people rather than public crowd maps.
- **Demo Mode parity:** Live backend uses Cloud Firestore (`unlost7733`), and every new store function in `js/store.js` must maintain a working Local Demo Mode (`localStorage`) branch.

## Brand Commitments

- **Identity:** `UNLOST` with inline geometric `UNL✦ST` SVG wordmark (slanted orbital ring + techno star) and creator credit `by ziyannnn`.
- **Voice:** Precise, calm, night-field beacon. Short imperative telemetry labels, zero hype or filler copy.
- **Color Commitment:** Alert Crimson (`#FF1A1A`) is reserved for `Lost` / SOS alerts.

## Evidence on Hand

- App shell, markup, and PWA metadata: `index.html`, `manifest.json`, `sw.js`, `icons/icon.svg`.
- Stylesheet and design tokens: `css/style.css`.
- Application logic and storage/geometry modules: `js/app.js`, `js/store.js`, `js/geo.js`, `js/firebase-config.js`.
- No user analytics, testimonials, or field telemetry benchmarks exist in the repository; future documentation and UI work must not fabricate them.

## Product Principles

1. **Clarity and speed over decoration:** Every tap, badge, and readout exists to answer where a friend is and how to walk toward them right now.
2. **Offline is the default environment:** Assume weak cell towers; keep payloads minimal, queue writes locally, and render cached state without blocking navigation.
3. **One-handed night ergonomics:** Keep primary controls in the bottom thumb zone (`>= 44px` touch targets), eliminate vertical scrolling on map view, and keep high contrast on `#0A0A0A` OLED dark surfaces.
4. **Visual parity for every haptic:** Pair every vibration or audio chime with immediate, unmissable visual feedback so iOS Safari and loud crowds never miss an alert.
5. **Zero-dependency durability:** Plain ES modules and Demo Mode parity keep deployment, debugging, and offline execution predictable without build tooling.

## Accessibility & Inclusion

- Minimum `44×44px` hit targets on all buttons, chips, remove/nudge controls, and nav actions.
- High-contrast `#F2F2F2` foreground on `#0A0A0A` / `#111111` dark surfaces, tabular numbers (`tabular-nums`) for distances and timestamps, `16px` input text to prevent mobile zoom, and `2px` `:focus-visible` outlines.
- Full `@media (prefers-reduced-motion: reduce)` support disabling all entrance, stagger, flash, and pulse animations.
- Screen-reader support via `sr-only` wordmark text, `role="alert"` / `aria-live="polite"` regions, `radiogroup` status picker, and keyboard `Escape` + `Tab` trapping inside the radar dialog.
