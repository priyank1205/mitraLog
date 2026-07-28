# Weekend Meetup Map: product and design overhaul

## Context

The app answers a real question well (where should five friends meet so nobody eats an unfair
commute) but it was assembled feature by feature from a spec, and it shows in three ways.

**It is single-player software for a multiplayer problem.** Friends, places and history all live in
one person's localStorage. A shared link carries only a venue and attendee ids, so a friend who
opens it loads *their* localStorage, which is the five fictional seed friends, and reads travel
times measured from the wrong homes. The one artifact the whole group actually touches is the one
nobody designed.

**Its best idea is buried.** Suggest is the product, but it is the second tab, gated behind an
objective dropdown that asks users to pick a scoring function, and tapping a result destroys the
other four. The travel ledger is the only idea here that no mapping app has, and it sits behind a
button, needs manual logging, and pays off only via a dropdown option most people will never select.

**The interface contradicts its own stated principles.** "Mobile first, one-handed" is written down;
the CSS ships 45 of 57 font-size declarations between 8px and 11px, monospace as the interface face,
and touch targets at 28px. "Colour is identity, collisions are a correctness bug" is written down;
there is no colour system, just 81 distinct hex literals, four of which are tokens.

The outcome we want: two designed products in one static site. An **organiser** tool that makes a
fair decision fast and shows its work, and an **invite** that a friend opens in a group chat and
understands in three seconds. Plus a design system underneath both that is worth putting a name on.

Constraints are unchanged and non-negotiable: zero cost, zero API keys, no Google Maps Platform,
static site, no backend, no em dashes, no fabricated data, the 1100ms request queue, the permanent
no-TTL cache.

---

## Decisions taken

| Question | Decision |
|---|---|
| Shared link | Full invite view. A separate, stripped, read-only screen. |
| Visual direction | Almanac, rebuilt. Night map, warm paper verdict, Fraunces figures. |
| Ledger | Becomes the spine. Balance is visible in the main flow. Objective dropdown dies. |
| Scope | All four: date and time, first-run setup, compare suggestions, designed waiting. |

### The invite carries results, not people

The invite encodes **the computed answer**, not the group's homes:

```
{ v:1, n:"Chisel", c:[12.9719,77.6412], w:"2026-08-01T19:00",
  p:[["Karthik",1440,2],["Aditi",1080,0], ...] }   // name, seconds, palette index
```

base64url in `#i=`, about 330 characters total for five people. This is better than shipping the
group four separate ways:

- **No home coordinates in the group chat.** Sharing a plan stops meaning sharing five addresses.
- **Zero network on open.** No OSRM calls, no queue wait, no failure mode. It renders instantly and
  works offline. This matters more than anything else about the invite.
- **Honest by construction.** The organiser measured these numbers. The invite says when.

The recipient taps their own name once. We keep that in `localStorage` under `weekend-meetup-me`,
so every future invite from that group highlights them with no setup at all. That single tap is the
entire onboarding for four of the five people in the group.

---

## Design system foundation

### Type

Two faces, seven steps. Kill monospace as the interface font: it is the single biggest reason the
app reads as a developer tool rather than something you use with friends. Fraunces is already
self-hosted and does the expressive work; a system sans stack costs zero bytes and renders better
than anything we could ship at 13px.

```
--font-ui:      system-ui, -apple-system, "Segoe UI", Roboto, sans-serif
--font-figure:  'Fraunces', Georgia, serif

--t-fine:   12px   attribution, legal            ui
--t-sm:     13px   metadata, secondary labels    ui
--t-body:   15px   default, buttons, list items  ui
--t-lead:   17px   venue name, sheet subheads    figure
--t-title:  22px   sheet titles                  figure
--t-figure: 30px   per-person minutes            figure
--t-hero:   48px   the worst trip                figure
```

Floor is 12px and it is used only for attribution. Everything a person reads to make a decision is
15px or larger. Touch targets are 44px minimum, no exceptions.

### Colour

Replace 81 literals with two six-step families plus accent and danger, then semantic aliases
(`--surface`, `--surface-raised`, `--text`, `--text-muted`, `--line`, `--focus`). Night for map
chrome, paper for the verdict panel. Starting values:

```
night   900 #0E140F  800 #141B15  700 #1C251D  600 #2A362B  500 #3F4E40  300 #7E8C7C  100 #D7DECE
paper   900 #1A2118  700 #4E5A49  500 #8C9885  300 #CBD4BA  200 #E4E9D2  100 #F2F5E3  050 #FBFCF2
lime    900 #17250F  400 #C7E870  200 #DEEFB0
danger  600 #A8402F  100 #F3DCD6
```

**Gate:** a script computes WCAG ratios for every pair actually used before these are final. Any
text pair under 4.5:1 either moves or gets demoted to non-text use. No token ships unverified.

### Friend palette

Colour is the only channel linking a route to a person, so this is correctness work. The current ten
fail on their own terms: `#c95172` / `#b450a5` / `#b2493b` are three reds, and `#3976c3` / `#4b8eaf`
are two blues, indistinguishable at 5px line weight on a dark tile.

Requirements: ten hues spread on **two** channels (hue and lightness, so they separate even when hue
does not), none in the yellow-green band the lime accent occupies, and every pair distinguishable
under simulated protanopia and deuteranopia.

**Gate:** a node script runs Viénot CVD simulation and pairwise ΔE across the set. The palette is
not final until every pair clears the threshold in normal vision and both CVD simulations.

**Second channel regardless.** Colour alone is never sufficient. Each route gets the friend's
initial in a small pill at its midpoint, the way transit maps label lines. `friendInitials()` in
`src/services/friendsStore.ts` already produces these, including the two-letter collision case.

### Space and motion

4px base: 4 / 8 / 12 / 16 / 20 / 24 / 32 / 48. Motion is CSS only, under the existing
`prefers-reduced-motion` block: sheet detent transitions, the existing route draw, and a number
crossfade when switching between compared candidates.

---

## Phases

Each phase is independently reviewable and leaves the app working.

### Phase 0. Security and correctness carried by the overhaul

Small, unglamorous, blocking. The link becomes the product in Phase 5, so these land first.

- **XSS via Leaflet tooltips.** `src/MapCanvas.tsx` passes `venue.name` and
  `${friend.name} · ${friend.home.label}` as strings to `bindTooltip`, which Leaflet assigns with
  `innerHTML`. The venue name already arrives from the URL hash, so this is reachable today.
  Fix by passing a DOM node with `textContent`. Promote the existing `escapeHtml` out of
  `MapCanvas.tsx` into `src/services/escapeHtml.ts` since divIcons still need the string form.
- **Ledger maths.** `travelTotals` in `App.tsx` seeds every friend at 0 and divides by the count of
  *all* friends, so someone who has never attended reads as maximally ahead. Correct model: per
  meetup, each attendee's delta is their duration minus that meetup's mean; balance is the sum of
  deltas. A non-attendee contributes nothing. Extract to `src/services/ledger.ts` with tests.
- **History cannot name a place.** `Meetup` stores `venueId` only, and a POI id is `poi-12345`.
  Add `venueName` and coordinates so the ledger and the group's history can say where they went.
- **One Overpass call, not three.** `suggest()` calls `findPois` once per fair zone, serially through
  the queue: three round trips and 2.2s of enforced gap for data one query returns. Combine the three
  `around:` clauses into a single query. Less latency for us, less load on a free server we have
  already been rate-limited by once.
- **Reflow.** `body { min-width: 360px }` with `main { overflow: hidden }` clips content at 200% zoom
  and on small viewports with no way to scroll to it.

### Phase 1. Foundation

Tokens, type scale, spacing, palette (both gates passed), and CSS restructured into
`@layer tokens, base, components, utilities` across `src/styles/`. Primitives in
`src/components/ui/`: `Button`, `Field`, `Metric`, `Chip`. No behaviour change in this phase, which
makes it reviewable as a pure diff of the visual language.

### Phase 2. Shell and information architecture

Sheets currently map to features and bury the primary objects: Friends and Places are two taps deep
behind a gear glyph, while Ledger gets a top-level button. Sheets should map to **objects**.

Six sheets become three:

| New sheet | Absorbs |
|---|---|
| **Group** | FriendSheet, LedgerSheet (as a Balance section), export and import |
| **Places** | PlacesSheet, SavePlaceSheet |
| **About and data** | cache size and clear, sources, reset |

The bottom panel becomes a proper three-detent sheet: peek (hero number and venue), half, full.
Drag plus tap-the-handle to cycle, about 40 lines of pointer handling, no dependency. This replaces
the fixed `max-height: 52dvh` that currently covers the map it is supposed to explain.

### Phase 3. Plan flow

- **When.** A meetup gets a time. Native `datetime-local`, styled, defaulting to the coming Saturday
  evening. No hand-rolled date picker: the platform ones are better and free. Time flows into the
  invite, the share message and the log. Stated once, not on every screen: time does not change the
  routing, which is free-flow.
- **Search consolidation.** One venue-picking surface covering search, saved places, friend homes,
  map pin and deep search, instead of today's five scattered entries. The action card stops occupying
  prime map space once a venue is chosen.
- **The share message.** Currently five lines of raw Google Maps URLs plus a coordinate line, which
  nobody sends to a group chat. Becomes a short human message plus one invite link.

### Phase 4. Suggest flow

This is the product, so it gets the most attention.

- **Staged progress.** `suggest()` becomes a pipeline in `src/services/suggest.ts` that reports
  phases. Critically, **the fair zone renders on the map the moment pass one returns**, roughly two
  seconds in, so the user sees the app reasoning instead of watching a disabled button for 25s.
  Stages: measuring the middle ground, looking for `<activity>` near it, timing everyone's trip.
- **Compare, and it is nearly free.** `SuggestedVenue.durationsSec` already holds every person's
  time for every candidate, so a full comparison table costs **zero additional network**. Only route
  geometry for the focused candidate needs fetching, and the permanent cache makes the second visit
  instant. Candidates persist when one is selected instead of being cleared.
- **Objective dropdown dies.** Ranking is always shortest-worst-trip, weighted toward whoever the
  ledger says is owed once history exists. The panel states which is happening in words:
  "Ranked by shortest worst trip, favouring Karthik who is owed 31 min." `total` is cut from the
  `Objective` union: it is the objective that makes one person suffer, and nobody chooses it.
- Internal vocabulary leaves the UI. "Fair zone" becomes "the middle".

### Phase 5. Invite

- `src/services/invite.ts`: `encodeInvite` / `decodeInvite`, with tests for round trip, damaged
  input, oversized payload and out-of-range palette index. Decoding is untrusted input from a URL:
  validate coordinates through the existing `toLatLng()` in `src/services/coords.ts`, bound every
  number, and fail to a stated "this invite link is damaged" rather than a crash.
- `src/views/InviteView.tsx`: when, where, your trip, the fairness line, navigate, and a quiet way
  to open the planner. Nothing else.
- The "which one are you" tap, persisted to `weekend-meetup-me`.
- Organiser session state moves from the hash to localStorage, so the URL means one thing only.
  Nothing has shipped from this repo yet, so the old `#v=` / `#a=` format needs no back-compat.

### Phase 6. Group, balance and first run

- Chips carry the running balance when history exists.
- Logging becomes one tap at the moment of decision ("We went here"). Today's button is disabled
  whenever a single route failed, silently and permanently. It states its reason instead.
- Balance is reframed off debt language and onto whose turn it is to have it easy.
- **First run.** Today the app opens on five fictional strangers presented as real. The sample group
  stays, because a portfolio piece must not open on an empty form, but it is **labelled as a sample**
  with one tap to replace it. Honest, and it keeps the demo.
- Real empty states: no friends, one friend, no venue, no history, no saved places, offline.

### Phase 7. Polish

Copy pass to one voice (dry, warm, precise). Accessibility: chips need real accessible names, since
the `<b>` is `display:none` on mobile and the label lives in a `title`; sheets need focus moved in
and trapped; backdrop dismissal moves off `mousedown`, which fires on touch scroll. Then contrast
and CVD validation re-run against the shipped values, and cross-device verification.

---

## Files

**New**

```
src/views/PlannerView.tsx, InviteView.tsx
src/services/invite.ts, ledger.ts, suggest.ts, escapeHtml.ts   (+ .test.ts for each of the first three)
src/components/GroupSheet.tsx, AboutSheet.tsx, CompareStrip.tsx, ProgressStages.tsx,
  VenuePicker.tsx, WhenField.tsx, ResultsPanel.tsx
src/components/ui/Button.tsx, Field.tsx, Metric.tsx, Chip.tsx
src/styles/tokens.css, base.css, components.css
```

**Heavily changed:** `src/App.tsx` (490 lines becomes a router between two views),
`src/MapCanvas.tsx` (tooltip fix, route labels, fair zone layer, rank badges instead of the current
radius-encodes-rank circles, which make a false spatial claim), `src/styles.css`,
`src/components/Sheet.tsx` (gains detents and focus management), `src/types.ts`.

**Merged away:** `FriendSheet`, `LedgerSheet` into `GroupSheet`; `SavePlaceSheet` into `PlacesSheet`;
`SettingsSheet` into `AboutSheet`.

**Reused, not rewritten.** The service layer is sound and tested; the overhaul is above it.
`requestQueue` (every new call still goes through it, unchanged), `cache.ts` (`matrixKey`,
`routeKey`, `clearRoutesFromOrigin`, still no TTL), `coords.ts` (`toLatLng` validates decoded invite
input), `api.ts` (`matrix`, `route`, `findPois`, `rankCandidates`, `matchesActivity`),
`tableMatrix.ts`, `format.ts`, `friendsStore.ts` (`friendInitials` drives both chips and the new
route labels), `placesStore.ts`, `palette.ts` (`FRIEND_COLOURS` indices are the invite's colour
encoding).

---

## Verification

**Automated**

- `npm test`. New suites for the invite codec (round trip, damaged input, oversized payload,
  out-of-range index), ledger maths (non-attendee contributes nothing, per-meetup mean), and the
  suggest pipeline's phase sequence with a stubbed fetch.
- Contrast script over every token pair in use, failing the build below 4.5:1 for text.
- CVD script over the friend palette, protanopia and deuteranopia, pairwise.
- `npm run build` clean, and `grep -rn "—\|–" src/ index.html` empty.

**In the browser**, against live OSRM and Overpass, at 360 / 390 / 768 / 1280:

1. First run shows the sample group labelled as a sample, and one tap starts replacing it.
2. Plan: pick a time, pick a venue, five routes render colour-coded with initial labels, the worst
   trip is the loudest thing on screen.
3. Suggest: the fair zone appears on the map within a few seconds of pressing, stages advance,
   candidates arrive, switching between two candidates redraws routes with **no new matrix call**
   (confirmed in the network panel, which is the specific claim worth proving).
4. Log the meetup, confirm the balance moves on the chips and in the Group sheet.
5. Copy the invite, open it in a fresh tab: **zero routing requests**, correct numbers, tap a name
   once and it persists across reloads.
6. Paste a damaged invite and a `<img onerror>` venue name: stated failure, no script execution.
7. Keyboard only: open each sheet, confirm focus enters and is trapped, Escape closes.

---

## Out of scope

Light mode (the direction commits to night chrome plus paper). Walking and transit times: the OSRM
demo server serves the car profile only, and inventing them would be fabricated data. Live traffic,
for the same reason. Any backend, sync or accounts: the invite link is deliberately the entire
multiplayer mechanism.
