---
name: UNLOST
description: Night-field squad locator design system built for zero-hesitation scanning in dark, loud crowds.
colors:
  pitch-obsidian: "#0A0A0A"
  elevated-charcoal: "#111111"
  charcoal-hover: "#161616"
  nav-active-slate: "#222222"
  signal-white: "#F2F2F2"
  pure-white: "#FFFFFF"
  muted-ash: "#8C8C8C"
  dim-slate: "#6E6E6E"
  alert-crimson: "#FF1A1A"
  alert-crimson-tint: "rgba(255, 26, 26, 0.1)"
  hairline-border: "rgba(255, 255, 255, 0.16)"
  hairline-divider: "rgba(255, 255, 255, 0.14)"
typography:
  display:
    fontFamily: "sans-serif"
    fontSize: "clamp(38px, 10vw, 52px)"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.04em"
    fontFeature: "\"tnum\""
  headline:
    fontFamily: "sans-serif"
    fontSize: "22px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.03em"
  title:
    fontFamily: "sans-serif"
    fontSize: "18px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  body:
    fontFamily: "sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
  label:
    fontFamily: "sans-serif"
    fontSize: "11px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.12em"
rounded:
  none: "0px"
  pill: "9999px"
  full: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  base: "16px"
  lg: "20px"
  xl: "26px"
components:
  button-primary:
    backgroundColor: "{colors.signal-white}"
    textColor: "{colors.pitch-obsidian}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 20px"
    height: "50px"
  button-primary-hover:
    backgroundColor: "{colors.pure-white}"
    textColor: "{colors.pitch-obsidian}"
  button-glass:
    backgroundColor: "{colors.elevated-charcoal}"
    textColor: "{colors.signal-white}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 18px"
    height: "48px"
  button-glass-hover:
    backgroundColor: "{colors.charcoal-hover}"
    textColor: "{colors.signal-white}"
  input-glass:
    backgroundColor: "{colors.elevated-charcoal}"
    textColor: "{colors.signal-white}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "0 14px"
    height: "48px"
  status-chip:
    backgroundColor: "{colors.elevated-charcoal}"
    textColor: "{colors.signal-white}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 14px"
    height: "44px"
  status-chip-active:
    backgroundColor: "{colors.signal-white}"
    textColor: "{colors.pitch-obsidian}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 14px"
    height: "44px"
  status-chip-lost:
    backgroundColor: "{colors.alert-crimson}"
    textColor: "{colors.pure-white}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 14px"
    height: "44px"
  member-card:
    backgroundColor: "{colors.pitch-obsidian}"
    textColor: "{colors.signal-white}"
    rounded: "{rounded.none}"
    padding: "16px 14px"
    height: "76px"
  member-card-self:
    backgroundColor: "{colors.elevated-charcoal}"
    textColor: "{colors.signal-white}"
    rounded: "{rounded.none}"
    padding: "16px 14px"
    height: "76px"
  member-card-lost:
    backgroundColor: "{colors.alert-crimson-tint}"
    textColor: "{colors.signal-white}"
    rounded: "{rounded.none}"
    padding: "16px 14px"
    height: "76px"
  floating-nav:
    backgroundColor: "{colors.elevated-charcoal}"
    textColor: "{colors.muted-ash}"
    rounded: "{rounded.pill}"
    padding: "4px"
  floating-nav-ping:
    backgroundColor: "{colors.signal-white}"
    textColor: "{colors.pitch-obsidian}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 14px"
    height: "44px"
  toast:
    backgroundColor: "{colors.signal-white}"
    textColor: "{colors.pitch-obsidian}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "10px 16px"
---

# Design System: UNLOST

## Overview

**Creative North Star: "The Night-Field Beacon"**

UNLOST is built for a split-second glance under stage lights, glare, and crowd pressure. Its visual language strips the interface down to a flat monochrome hardware console anchored on dark OLED ink, razor-sharp `0px` structural edges, high-contrast telemetry numerals, and crisp `1px` hairlines so distance, stage status, and direction read immediately without hunting.

Motion and surface hierarchy are strictly functional rather than ornamental: surfaces stay flat at rest, while only the floating bottom navigation capsule and status drawer detach above scrolling content with deep shadow. Voice and microcopy follow a precise, calm, night-field beacon tone, reserving color urgency solely for distress states.

**Key Characteristics:**
- **Nocturnal monochrome precision:** Flat Pitch Obsidian (`#0A0A0A`) canvas paired with Elevated Charcoal (`#111111`) panels and Signal White (`#F2F2F2`) ink.
- **Sharp structural geometry:** Rigid `0px` corners across all cards, inputs, chips, buttons, and toasts, broken deliberately only by the thumb-zone pill navigation bar and circular compass dial.
- **Tabular telemetry:** All distances, bearings, ages, squad codes, and battery readouts lock to `tabular-nums` spacing for zero horizontal jitter.
- **One-handed reachability:** Minimum `44px` touch targets (`48px`–`50px` on primary form controls) anchored in a bottom floating capsule dock with safe-area padding.
- **Motion with escape hatches:** Fast `cubic-bezier(0.22, 1, 0.36, 1)` rise-ins, `25ms`-staggered card entries, `680ms` live-update flashes, and tactile `scale(0.97)` feedback, all cleanly suppressed under `prefers-reduced-motion: reduce`.

## Colors

A severe nocturnal monochrome palette where high-contrast white triggers primary action and a single high-luminance crimson signals distress.

### Primary
- **Signal White** (`#F2F2F2`): Primary interactive fill (`--primary-fill`), default ink (`--ink`), solid `PING` pill, active status chips, `YOU` tags, focus-visible outlines, and self map chevron. Pure White (`#FFFFFF`) serves exclusively as primary hover fill (`--primary-hover`) and white text atop active Alert Crimson surfaces.
- **Alert Crimson** (`#FF1A1A`): Distress accent (`--crimson`), used with Alert Crimson Tint (`rgba(255, 26, 26, 0.1)`) on `Lost` status chips, active `Lost` member card left bars/fills, and `Lost` map marker tags.

### Neutral
- **Pitch Obsidian** (`#0A0A0A`): Base viewport canvas (`--bg-canvas`), base `.glass-surface` background, roster card fill, map backdrop, and primary button text ink. Overlaid with a static `3.5%` opacity SVG fractal noise texture.
- **Elevated Charcoal** (`#111111`): Raised surface fill (`--surface-elevated`) for `.glass-sheet`, lobby card, sticky topbar, inputs, status chips, current-user `.is-self` card, floating navigation pill, and status drawer.
- **Charcoal Hover** (`#161616`): Subtle surface lift (`--surface-hover`) on hover and input focus states.
- **Nav Active Slate** (`#222222`): Active tab background inside the `#floating-nav` pill (`ROSTER` / `MAP` / open `STATUS`).
- **Muted Ash** (`#8C8C8C`): Secondary labels, timestamps, battery percentages, inactive nav buttons, and subtitle metadata (`--muted`).
- **Dim Slate** (`#6E6E6E`): Input placeholders, divider text, and lowest-emphasis section metadata (`--dim`).
- **Hairline Border & Divider** (`rgba(255, 255, 255, 0.16)` / `rgba(255, 255, 255, 0.14)`): Structural `1px` separation (`--border`, `--divider`) between dark surfaces without drop shadows.

### Named Rules
**The Alert Crimson Restraint Rule.** Alert Crimson is intended strictly for `Lost` / SOS alerts so distress reads unmistakably in a dark crowd. In the current stylesheet, crimson is also used on secondary indicators—the offline sync pill/dot, stale (`> 15 min`) age text, `<= 15%` battery warnings, leader `REMOVE` buttons, lobby error alerts, and the radar North tick—so future edits should avoid expanding non-SOS crimson further and consolidate secondary indicators toward Signal White/Muted Ash when refining.

## Typography

**Display Font:** `sans-serif` (system geometric sans)
**Body Font:** `sans-serif`
**Label/Mono Font:** `sans-serif` (`--mono: sans-serif`)

**Character:** Every text role uses the system `sans-serif` face for zero network font latency and crisp legibility at night, creating hierarchy purely through heavy `700`–`800` weights, tight negative tracking on large readouts, and wide uppercase tracking on micro-labels.

### Hierarchy
- **Display** (`800`, `clamp(38px, 10vw, 52px)`, `line-height: 1`, `letter-spacing: -0.04em`, `tabular-nums`): Live compass distance readout in the radar overlay.
- **Headline** (`800`, `22px`, `line-height: 1.2`, `letter-spacing: -0.03em`, uppercase): Radar target member name.
- **Title** (`800`, `18px`, `line-height: 1.2`, `letter-spacing: -0.02em`, uppercase): Squad roster member names, paired with `16px` (`700`) member distances.
- **Body** (`400`–`600`, `16px`, `line-height: 1.4`, `0em`): Default document text and input values (enforces `16px` minimum to prevent mobile browser auto-zoom on focus).
- **Label** (`700`–`800`, `9px`–`13px`, `line-height: 1.2`, `0.05em`–`0.2em` uppercase tracking): `13px` primary/secondary buttons, `12px` status chips, toasts, and squad code pills (`0.12em`), `11px` section labels, floating nav actions, `NUDGE`/`REMOVE` buttons, and status badges, down to `9px`–`10px` `YOU`/`LEADER` micro-tags and panel headers.

### Named Rules
**The Tabular Readout Rule.** All numeric telemetry—compass distance, bearing degrees, squad codes, member distance, ping age, battery percentage, and `ACTIVE` count—must carry `font-variant-numeric: tabular-nums` so live updates never shift adjacent layout edges.

## Layout

Single-column mobile-first shell anchored to `100dvh` with edge-to-edge vertical stacking and bottom thumb-zone clearance:
- **Viewports & Containers:** Mobile lobby centers inside `.lobby-shell` (`max-width: 480px`, `16px` side padding + `env(safe-area-inset-*)`). Active squad screen fills `.app-shell` (`max-width: 520px`, `16px` horizontal padding, `calc(env(safe-area-inset-bottom, 0px) + 104px)` bottom padding).
- **Breakpoint (`>= 768px`):** Lobby widens to `520px` with `.lobby-card` padding `32px 28px`; `.app-shell` widens to `680px` (`24px` horizontal padding, `120px` bottom padding); `#floating-nav` and `#floating-status-panel` expand from `max-width: 488px` to `632px`.
- **Z-index Layering & Viewport Lock:** Background noise canvas (`z-index: 0`), isolated Leaflet map container (`isolation: isolate; z-index: 1`, height `calc(100dvh - 220px)` on mobile and `calc(100dvh - 244px)` at `>= 768px`, `min-height: 260px` to guarantee zero vertical page scroll in Map view), sticky topbar (`z-index: 20`), fixed floating dock/drawer (`z-index: 30`), full-screen radar dialog (`z-index: 50`), and top toast (`z-index: 80`).

## Elevation & Depth

Surfaces are **flat by default**, using contrast steps between Pitch Obsidian (`#0A0A0A`) and Elevated Charcoal (`#111111`) bounded by crisp `1px` hairline borders (`rgba(255, 255, 255, 0.16)` / `0.14`) instead of ambient blur or drop shadows. Depth is reserved strictly for elements physically floating above the map or scrolling roster.

### Shadow Vocabulary
- **Floating Nav Capsule** (`box-shadow: 0 12px 32px rgba(0, 0, 0, 0.78)`): Anchors `#floating-nav` clearly above scrolling member cards and Leaflet map tiles.
- **Floating Status Drawer** (`box-shadow: 0 16px 36px rgba(0, 0, 0, 0.85)`): Separates the popped `#floating-status-panel` drawer above the nav bar and roster.
- **Self Map Marker Glow** (`filter: drop-shadow(0 0 6px rgba(242, 242, 242, 0.45))`): Ensures the rotating self directional chevron remains distinguishable over dense street lines.
- **Lost Member Bar** (`box-shadow: inset 3px 0 0 #FF1A1A`): Hard vertical crimson bar anchoring the left edge of `Lost` member cards.

### Named Rules
**The Flat-By-Default Rule.** Rest-state cards, headers, inputs, buttons, and chips carry `box-shadow: none` and `backdrop-filter: none`; structural separation relies on `1px` hairlines and obsidian-to-charcoal stepping, while heavy drop shadows appear only on floating dock overlays.

## Shapes

- **Brutalist Rectangles (`0px` radius):** Lobby card, topbar, code pill, sync pill, icon buttons, primary/glass buttons, form inputs, status chips, status drawer, squad roster list, member cards, `YOU`/`LEADER`/`STATUS` tags, `NUDGE`/`REMOVE` actions, map zoom controls, `RECENTER`, nearby handoff bar, and toast banners all enforce `border-radius: 0`.
- **Capsule Navigation (`9999px` radius):** Only `#floating-nav`, its circular home trigger (`44×44px`), inner `ROSTER`/`MAP`/`STATUS` tabs, and the solid right-hand `PING` pill (plus its expanding `::after` ring) use full `9999px` pill geometry.
- **Circular Instrument (`50%` radius):** The radar dial (`.radar-dial-wrap`) and its dashed concentric range rings form a true circle inside the full-screen overlay.
- **Geometric Markers & Emblem:** Inline SVG triangles mark locations on the map (`20×22` notched chevron for self; `18×18` outlined/crimson triangle for crewmates), and the brand lockup pairs geometric stroked `UNL ST` paths with a 16-vertex slanted techno star (`UNL✦ST`) inside a `-6°` rotated orbital ellipse.

### Named Rules
**The Capsule Exception Rule.** Keep `0px` corners across every operational card, input, button, and overlay panel; use `9999px` pill rounding exclusively on the bottom floating navigation bar so thumb navigation reads immediately as a distinct persistent instrument.

## Components

Every component is engineered for immediate tactile confirmation (`transform: scale(0.97)` on press, `110ms` `cubic-bezier(0.22, 1, 0.36, 1)`) and explicit keyboard accessibility (`2px solid #F2F2F2` outline with `2px` offset on `:focus-visible`).

### Buttons
- **Shape:** Sharp rectangular (`0px` radius) except circular/pill nav buttons (`9999px`).
- **Primary (`.btn-primary`):** Signal White (`#F2F2F2`) fill with Pitch Obsidian (`#0A0A0A`) uppercase text, `min-height: 50px`, `padding: 0 20px`, `13px` bold `800`, `0.08em` tracking. Disabled state drops to `opacity: 0.55`.
- **Glass Secondary (`.btn-glass`):** Elevated Charcoal (`#111111`) fill, `1px solid rgba(255, 255, 255, 0.16)`, Signal White text, `min-height: 48px`, `padding: 0 18px`.
- **Icon Button (`.icon-btn`):** `44×44px` square surface with `18×18px` SVG stroke icon (`Leave squad`, `Close radar`).
- **Card Quick Actions (`.member-nudge-btn`, `.member-remove-btn`):** `min-height: 44px`, `11px` uppercase monospace-style telemetry buttons (`0.08em` tracking). `NUDGE` inverts to Signal White on hover; Leader `REMOVE` uses crimson border (`rgba(255, 26, 26, 0.55)`) and fills Alert Crimson (`#FF1A1A`) on hover.
- **Hover / Focus:** Secondary buttons brighten to Charcoal Hover (`#161616`) with `rgba(255, 255, 255, 0.35)` border; focus rings render `2px solid #F2F2F2` with `2px` offset.

### Glass Surfaces
- Despite the legacy `.glass-surface` and `.glass-sheet` class names, both render as **opaque flat blocks** (`box-shadow: none`, `backdrop-filter: none`) on `#0A0A0A` or `#111111` bounded by `1px solid rgba(255, 255, 255, 0.16)` to eliminate backdrop compositing cost on dark festival screens.

### Chips & Status Drawer
- **Style:** `min-height: 44px`, `padding: 0 14px` (`0 11px` in drawer), Elevated Charcoal (`#111111`), `1px` border, `0px` corners, `11px`–`12px` uppercase `700`.
- **State:** Active chip flips to Signal White (`#F2F2F2`) with Pitch Obsidian ink (`800` weight). The `Lost` chip carries crimson border (`rgba(255, 26, 26, 0.55)`) and red text at rest, flipping to solid Alert Crimson (`#FF1A1A`) with `#FFFFFF` text when active.
- **Floating Status Drawer (`#floating-status-panel`):** Anchored above `#floating-nav` (`#111111`, `1px` `rgba(255, 255, 255, 0.22)` border, `12px` padding, `0 16px 36px rgba(0, 0, 0, 0.85)` shadow), entering via `180ms` `unlost-rise-in` (`8px` vertical rise).

### Cards / Containers
- **Lobby Card (`.lobby-card`):** `0px` corners, Elevated Charcoal (`#111111`), `26px 20px` padding (`32px 28px` at `>= 768px`), entering on load with `260ms` `unlost-rise-in`.
- **Squad Roster & Member Card (`.squad-list`, `.member-card`):** Single bordered vertical list (`1px solid rgba(255, 255, 255, 0.14)`) with edge-to-edge hairline-divided rows (`min-height: 76px`, `padding: 16px 14px`).
  - **Self row (`.is-self`):** Elevated Charcoal (`#111111`) fill, `YOU` inverted badge (`9px`), non-clickable cursor.
  - **Leader tag (`.leader-tag`):** Outlined `9px` badge (`1px solid rgba(255, 255, 255, 0.35)`).
  - **Stale state (`.is-stale`):** Dims card to `opacity: 0.52` after 15 minutes without ping.
  - **Lost state (`.is-lost`):** `rgba(255, 26, 26, 0.1)` tint + `3px` left Alert Crimson inset stripe.
  - **Animations:** Newly joined cards stagger via `.is-entering` (`220ms` rise-in, `25ms * var(--card-index)` capped at index 8); timestamp/status changes trigger `.is-updated` (`680ms` flash pulse without replaying on 10s timer ticks).

### Inputs / Fields
- **Style:** `min-height: 48px`, `padding: 0 14px`, Elevated Charcoal (`#111111`), `1px solid rgba(255, 255, 255, 0.16)`, `0px` radius, `16px` (`600` weight) text, `#6E6E6E` placeholder. Squad code input forces uppercase, `0.2em` tracking, and `tabular-nums`.
- **Focus:** Shifts to Charcoal Hover (`#161616`) and brightens border to `#F2F2F2`, with `:focus-visible` `2px` ring.
- **Error:** Inline `#lobby-error` banner (`10px 12px` padding, Alert Crimson tint fill, `1px solid #FF1A1A`, `12px` bold crimson text).

### Navigation
- **Sticky Topbar (`.topbar`):** Elevated Charcoal (`#111111`), `8px 8px 8px 10px` padding, houses compact `28px`-tall `UNL✦ST` SVG wordmark, copyable `44px`-tall squad code pill, live/syncing/offline status indicator (`LIVE` / `SYNCING` / blinking `OFFLINE`), and `44×44px` Leave button.
- **Floating Bottom Pill Nav (`#floating-nav`):** `9999px` capsule (`padding: 4px`, `#111111`, `1px solid rgba(255, 255, 255, 0.2)`, deep shadow) housing:
  1. Circular `44×44px` Home / Roster star button (`#0A0A0A` fill).
  2. Flexible centered link group (`ROSTER`, `MAP`, `STATUS`; `min-height: 44px`, `#222222` active fill + `rgba(255, 255, 255, 0.36)` border).
  3. Solid Signal White `PING` action pill (`min-height: 44px`, `padding: 0 14px`), pulsing opacity during GPS lock (`.is-pinging`) and firing an expanding non-layout-shifting `::after` ring (`520ms` `ping-ring-out`) on tap.

### Tactical Compass Radar Overlay
- Full-screen (`position: fixed; inset: 0; z-index: 50`) overlay with `#0A0A0A` `180ms` fade backdrop and `220ms` rising content sheet (`max-width: 520px`).
- Features header identity/battery/age metadata, circular dial (`min(62vw, 35dvh, 256px)`, `50%` radius, dashed inner range rings, crosshairs, smooth rotating `N/E/S/W` ring, and directional white chevron arrow with crimson tip), tabular Display distance + bearing badge, drag-to-simulate heading fallback, and bottom `Enable Compass`, `Request Ping` / `Share Nudge Link` (2-column grid), and `Refresh My GPS` actions.

### Dark Leaflet Map & Triangle Markers
- Monochrome OpenStreetMap tile pane (`grayscale(100%) invert(100%) contrast(108%) brightness(78%)`) inside `#0A0A0A` canvas with sharp `0px` `36×36px` zoom buttons, top-right `RECENTER` (`44px`), and bottom `<= 50 m` nearby compass-handoff banner (`#map-nearby-bar`).
- Markers use custom `divIcon` SVG triangles (`44×44px` rotating self chevron with white glow; `120×48px` crewmate triangles with `0px` uppercase `NAME · DIST` tag, dimmed at `opacity: 0.45` when stale or Alert Crimson when `Lost`).

### Toast Notification
- Fixed centered bar (`bottom: calc(env(safe-area-inset-bottom, 0px) + 78px)`, `84px` at `>= 768px`, `z-index: 80`), `10px 16px` padding, inverted Signal White (`#F2F2F2`) fill with Pitch Obsidian (`#0A0A0A`) uppercase text and `180ms` rise-in (`toast-rise-in`).

## Do's and Don'ts

### Do:
- **Do** keep all interactive targets (buttons, status chips, nav tabs, card quick actions, map nearby banner) at `min-height: 44px` or larger for one-handed walking taps at night.
- **Do** enforce `tabular-nums` on every live numeral (distances, ages, battery, bearings, squad codes) and `16px` minimum text on inputs to block iOS focus zoom.
- **Do** pair every haptic or audio alert (`navigator.vibrate`, oscillator chime) with a clear visual flash/toast so iOS Safari and noisy festival crowds receive equal signal.
- **Do** gate every keyframe and transition behind `@media (prefers-reduced-motion: reduce)` and prevent periodic freshness ticks from replaying `.is-entering` or `.is-updated`.
- **Do** keep `0px` square geometry on cards, inputs, chips, and containers, reserving `9999px` rounding solely for `#floating-nav` and `50%` for the circular compass dial.

### Don't:
- **Don't** introduce `backdrop-filter` blur, frosted glass gradients, decorative glowing blobs, or drop shadows on rest-state `.glass-surface`, `.member-card`, or `.lobby-card` blocks.
- **Don't** introduce new non-distress saturated accent colors or expand Alert Crimson (`#FF1A1A`) into decorative badges or primary CTAs; keep Alert Crimson focused on distress/urgency.
- **Don't** add frameworks, external CSS libraries (Tailwind/shadcn), web font imports, or build steps; keep UNLOST self-contained in native HTML/CSS/ES modules.
- **Don't** let the Leaflet map push document height past `100dvh`—maintain `isolation: isolate` and viewport-subtracted `#squad-map` height so Map view stays lock-fitted without vertical scrolling.
