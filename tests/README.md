# Tests

Run on demand, and Netlify runs them as the build command on every deploy (`netlify.toml`): a failing test blocks the deploy. Nothing else is scheduled and there is no other CI. Keep them offline (saved fixtures only).

```sh
npm test               # static checks, then unit tests
npm run test:static    # node tests/static-checks.js
npm run test:unit      # node --test tests/*.test.js
```

Requires Node 20+. No dependencies to install.

## Browser tests (`npm run test:browser`)

Run on command only. They open the dashboard in headless Chrome (Playwright) with every request answered from saved data, so they need no internet once set up. They live in `tests/browser/` with their own `package.json`, so the root package (and Netlify's build) still installs nothing.

One-time setup (downloads Playwright and its Chrome, about 130 MB):

```sh
cd tests/browser
npm install
npx playwright install chromium
```

Then, from the repo root:

```sh
npm run test:browser          # or: cd tests/browser && npm test
```

It takes about a minute and checks:

1. The page loads with no console or page errors, and makes no request the tests don't know about.
2. 17 airport cards: 5 on the ≤ 35 mi tab (1G0 first, then KTOL, KTDZ, KFDY, KDUH), 5 on the next, 7 on the last; every METAR card shows its raw METAR.
3. Outage banner: hidden with good data; shown when the METAR proxy fails (from the first load, or later), with each card keeping its last good METAR; hidden again when METARs return.
4. An open TAF or Runway winds `<details>` stays open through a re-render, and a closed one stays closed.
5. Briefing View at 1920×1080, 2560×1440, and 3840×2160: four panes, inside the screen, no overlaps, nothing scrolls.
6. No CAVU video, iframe, or request, and no autoplaying media, until someone clicks.
7. The disclaimer (word for word) on the page and in the Briefing View, and ATIS Relay's notice and "Data: ATIS Relay" link on the 1G0 card.
8. 1G0 Weather Station at 1920×1080, 2560×1440, and 3840×2160: dial and AWOS side by side, numbers above the dial, inside the screen, nothing scrolls; Escape closes it and the header icon dims again.
9. 1G0 Weather Station: disclaimer first (word for word), ATIS Relay notice and link, wind in magnetic numbers, Play AWOS Recording button, nothing playing, and opening the view makes no requests.
10. 1G0 Weather Station at 390×844 and 820×1180 (portrait): one column, wind pane first, square dial, no sideways scroll, footer on screen.
11. The header fits a 360 px phone with the station button.
12. 1G0 Weather Station header (v1.67): the main header's background, and its snow or rain while the view is open (including a change while open, and surviving a normal render); nothing once the weather clears; the station animation stops when the view closes while the main header keeps going. Since v2.2 it changes the stored KTOL METAR and waits for the pixels with a deadline, instead of fixed waits.
13. The refresh icon spins at once on a press and for about a second (v1.69).
14. KTOL ATIS panel (v2.0): collapsed, with the letter and first-seen time; opened, it shows the label, transcript, Play ATIS Recording, ATIS Relay's notice and attribution, and nothing plays without a click.

**Saved data.** `tests/browser/fixtures/capture.json` holds one real page load's data (AWC, NWS alerts, TFRs, FAA runway and SUA layers, Open-Meteo), and the page clock is fixed at that capture time. Nothing from ATIS Relay is saved, because its terms forbid keeping an archive; `harness.js` makes up a 1G0 AWOS reply and a KTOL ATIS reply in the same shape. Images get a placeholder. If the app starts calling a new data address, test 1 fails with "no saved fixture"; refresh the data from the live site with:

```sh
cd tests/browser && npm run capture        # or: npm run capture -- <preview link>
```

## Live-site check (`npm run smoke`)

Run on command only. It isn't part of `npm test`, because it needs the internet and Netlify's build must stay offline.

```sh
npm run smoke                                   # the live site
npm run smoke -- https://<preview>--aert2800wx.netlify.app   # a deploy preview or other address
```

It checks:

1. The live `version.txt`, `CURRENT_VERSION`, and `<title>` all match. It also warns if this checkout's `site/version.txt` is different (a change not released yet, a build still running, or a failed build).
2. Every proxy in `site/_redirects` answers with JSON, using one sample request per rule, made the way the app makes it. A new rule without a sample in `tests/smoke.js` fails until one is added.
3. The KTOL METAR is present, with a warning if it is 75 minutes old or more.

Each line prints PASS, WARN, or FAIL. It exits 1 if anything failed. A 204 from a weather source is a warning: the source is up but had nothing to send.

## What is covered

**`static-checks.js`** reads `site/index.html`, `site/_redirects`, `site/version.txt`, and `site/manifest.json` and verifies:
- the inline script parses;
- `CURRENT_VERSION`, `<title>`, the header label, and `version.txt` all agree;
- both safety disclaimers are present word for word, the main page's warning banner is checked on its own (v2.2), and the briefing view's is first;
- removed features stay removed (classroom tips, sky flash, callouts, NOTAM links);
- no autoplay: no CAVU iframe in static HTML, no ATC Brief tab or pre-duty panel, the CAVU tile sits under PIREPs in the Region tab and opens the media modal (modifier-click opens a new tab); the media modal has no iframe in its markup, empties its body on close, closes on Escape, and blocks pull-to-refresh;
- header control order and dimming (lookup, briefing, 1G0 Weather Station, fullscreen);
- 1G0 Weather Station: disclaimer first, footer has the ATIS Relay notice and link and shows `call_status` unless "ready", dial is magnetic (`STN_ROT = -AWOS_MAG_VAR`), no fetch and no `.play()` in its code, closes on Escape, blocks pull-to-refresh;
- Mobile Safari rules (no sticky+overflow on `.header`, briefing images absolutely positioned, zero-minimum grid tracks, `max-content` rows);
- weather detection splits at ` RMK `; no `rawBody` typo;
- every `getElementById` target exists in the HTML (or is in the known dynamic list);
- every top-level `addEventListener` target appears in the HTML before the `<script>` (elements after it are `null` at load);
- D-ATIS: ATIS Relay notice word for word, NOT FOR OPERATIONAL USE, "Data: ATIS Relay" link, browser never calls atisrelay.com directly, function reads the key from the environment, allow-list, cache ≤24 h, 10-min auto update and 5-min Refresh lockout, client bucket matches the function's, requests carry the bucket, function User-Agent version matches version.txt, panel sits between TAF and Runway winds;
- ATIS Relay terms (v2.1): the four retained-report views use `relayMsgs`; D-ATIS 24-h drop and `official`; both functions read Retry-After dates, the D-ATIS function pauses every airport, the AWOS function pauses on a recording 429;
- KTOL ATIS (v2.0): function `AIRPORTS` matches 1G0 + `RELAY_ATIS_AIRPORTS`, 10-minute bucket on both sides, requests carry the icao and bucket, cache ≤24 h, the "may contain errors" label, notice word for word, "Data: ATIS Relay" link, status always shown, `official` shown, transcript shown as received (not decoded);
- airport lookup: modal exists with the disclaimer, repeats the text box and Go, fetches only on submit, blocks pull-to-refresh;
- desktop (wide + mouse/trackpad) hides the bottom ADS-B panel and shows the Region ADS-B tile, which opens the media modal on the BGSU fleet with maximize;
- resume / stale data: visibilitychange, pageshow, focus, online, and the sleep-gap ticker call `resumeRefresh`; `fetchData` drops a cycle older than 60 s; `wxFetch` keeps its timeouts armed through the body read; the stale banner is re-checked when METARs arrive;
- `_redirects` keeps the `?` before `:splat` on AWC rules and covers every proxy path the JS uses; no windtemp rule or code (FD tables discontinued);
- load order: Leaflet not in `<head>` (loaded on demand), charts and SUA start at init, each weather product renders as it arrives;
- manifest icons exist; no tokens committed anywhere in the repo (root, `site/`, `scripts/`, `tests/`); no `console.log`.

**Unit tests** load the real inline script into a Node VM with a fake DOM (`harness.js`) and exercise the pure functions:
- `taf.test.js` — `tafLineCat` flight categories (including the fraction-after-time-group and `M1/4SM` bugs), `colorTaf`.
- `metar.test.js` — ceilings (`OVX`), sky wording, `getCat` thresholds, altimeter inHg, density altitude, wind/temperature text, escaping.
- `runway.test.js` — headwind/crosswind math, best-runway choice, `RUNWAYS` table sanity, runway wind sketch (`runwayEnds`, `bestRunwayEnd`, north-up geometry, SVG output for wind / calm / variable, escaping), and the FAA footprint path (`parseFaaRunways`, `ringAxis`, `compactNames`, `layoutLabels` no-overlap check for all 15 airports, footprint vs. fallback output) against `fixtures/faa_runways.json`, a saved copy of the FAA ADDS Runways layer for our airports.
- `geo.test.js` — haversine, point-in-polygon, distance to polygon edge, `AIRPORTS` table.
- `header-weather.test.js` — rain/snow/lightning detection and the background gradient from the METAR body only (v2.2: lightning remarks and weather words in remarks change nothing).
- `old-report.test.js` — reports 3 h or older (v1.71): `isOldReport` cutoff, grayed METAR card (note, gray badge, grayed report and sketch), grayed 1G0 card and briefing pane with the ATIS Relay notice, attribution, and Play button left normal, and `headerMetar` dropping an old KTOL report.
- `function-atis.test.js` — the D-ATIS Netlify Function with a fake `fetch` (no network): key only in the header and never in the response, User-Agent, allow-list, missing key, field pass-through, ≤24 h CDN cache, 429 back-off, warm-instance reuse, time bucket (current ±1 served and cached 600 s; others refused with no upstream call), server-side Refresh lockout; v2.1: a 429 on one airport pauses the others with the remaining Retry-After, Retry-After as an HTTP date. Fixture: `fixtures/atis_kdtw.json`.
- `ktol-atis.test.js` — KTOL ATIS panel (v2.0): summary (letter, first seen), label, transcript as received, Play ATIS Recording only for the current transcript with audio, notice, attribution and status, stale warning at 75 min, gray at 3 h, dropped at 24 h, loading/error/no-transcript messages, extra ATIS Relay messages, escaping, placement on the KTOL card only, first-seen kept while the same transcript repeats.
- `efficiency.test.js` — v2.3: identical HTML not rewritten; chart cache-buster per slot, main and Briefing radar share a URL; 1G0/KTOL ask once per bucket after a good reply and retry after a failure; repeated Refresh runs alerts/TFR/winds/BG forecast at most once a minute; the header animation stops while covered and restarts; an expired runway copy is used until a refetch works, failed airports keep theirs and retry in a day; a wake-from-sleep full refresh isn't swallowed by a partial one.
- `review-fixes.test.js` — v2.2 bug fixes: AWC 204 / empty body is an empty list with no fallbacks; `mergeMetars` keeps a left-out airport up to 24 h; a card with no METAR still renders with its TAF; a late, given-up fetch cycle can't overwrite newer data; an empty TAF reply keeps the last TAFs and asks for the 8-s retry; a cancelled `play()` isn't shown as a failure (a real one is); `fetchJsonT` times out a stalled body; malformed D-ATIS refused with the last report kept; closing or emptying the lookup cancels a loading lookup; ages in days past 48 h; the Weather Station grays a 3-hour-old report; only the four flight categories reach a badge.
- `relay-terms.test.js` — ATIS Relay terms on the page (v2.1): `relayMsgs` (both replies, no repeats), a new warning shown with a kept report on the 1G0 card, Briefing View, Weather Station and KTOL panel; D-ATIS kept up to 24 h, then dropped from summary, body and memory; D-ATIS `official` shown only when true; D-ATIS letters escaped.
- `function-awos.test.js` — the AWOS function with a fake `fetch`, including KTOL (v2.0): `?icao=KTOL` on a 10-minute bucket, other airports refused with no upstream call, separate warm memos, a 429 on one airport pauses both, KTOL recordings for the current report only; v2.1: a recording 429 answers 503 with Retry-After and pauses later recordings and both airports, a report already held is still served during a pause, Retry-After as an HTTP date.
- `station.test.js` — 1G0 Weather Station (v1.64): magnetic-up dial (10/28 at about 098°, 18/36 at about 186°, numerals), wind pointer at the broadcast direction, runway numbers only (no wind components) with the favored end from true wind (same as the card), no pointer/arrow/pill for null, calm, or variable, each number at its own runway end with no leader lines, the large-number readout, footer notice and attribution.
- `misc.test.js` — D-ATIS panel (notice, attribution, letters, escaping, stale and failed-refresh messages, `atisIssued`, Refresh button lockout; `checkStaleMETARs` refreshes instead of showing the banner when our copy is old), winds aloft (`interpWindsAloft` height/vector interpolation, below-ground levels, L&V; `parseWindsAloft` on a saved Open-Meteo reply, `fixtures/openmeteo_winds.json`; `windsAloftUrl`), midnight clock, DST abbreviation, NWS alert table, proxy map, top-level entry points, `normalizeIcao`, `metarDetailHtml`.

## Adding a test

Pure functions are reached as `ctx.<name>`; script-scoped constants are exported through `x` in `harness.js` (add to `exportLine` if you need another). Objects created inside the VM have a different prototype, so wrap them in `plain()` before `deepEqual`.

## Not covered

Anything that needs a browser: rendering, layout at each viewport, pull-to-refresh, the briefing modal's DOM, live API responses. Those are still checked by hand on a Netlify draft before each deploy (see `AGENTS.md`).
