# Tests

Run on demand, and Netlify runs them as the build command on every deploy (`netlify.toml`): a failing test blocks the deploy. Nothing else is scheduled and there is no other CI. Keep them offline (saved fixtures only).

```sh
npm test               # static checks, then unit tests
npm run test:static    # node tests/static-checks.js
npm run test:unit      # node --test tests/*.test.js
```

Requires Node 20+. No dependencies to install.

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
- both safety disclaimers are present word for word, and the briefing view's is first;
- removed features stay removed (classroom tips, sky flash, callouts, NOTAM links);
- no autoplay: no CAVU iframe in static HTML, no ATC Brief tab or pre-duty panel, the CAVU tile sits under PIREPs in the Region tab and opens the media modal (modifier-click opens a new tab); the media modal has no iframe in its markup, empties its body on close, closes on Escape, and blocks pull-to-refresh;
- header control order and dimming;
- Mobile Safari rules (no sticky+overflow on `.header`, briefing images absolutely positioned, zero-minimum grid tracks, `max-content` rows);
- weather detection splits at ` RMK `; no `rawBody` typo;
- every `getElementById` target exists in the HTML (or is in the known dynamic list);
- every top-level `addEventListener` target appears in the HTML before the `<script>` (elements after it are `null` at load);
- D-ATIS: ATIS Relay notice word for word, NOT FOR OPERATIONAL USE, "Data: ATIS Relay" link, browser never calls atisrelay.com directly, function reads the key from the environment, allow-list, cache ≤24 h, 10-min auto update and 5-min Refresh lockout, client bucket matches the function's, requests carry the bucket, function User-Agent version matches version.txt, panel sits between TAF and Runway winds;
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
- `header-weather.test.js` — rain/snow/lightning detection from the METAR body only.
- `function-atis.test.js` — the D-ATIS Netlify Function with a fake `fetch` (no network): key only in the header and never in the response, User-Agent, allow-list, missing key, field pass-through, ≤24 h CDN cache, 429 back-off, warm-instance reuse, time bucket (current ±1 served and cached 600 s; others refused with no upstream call), server-side Refresh lockout. Fixture: `fixtures/atis_kdtw.json`.
- `misc.test.js` — D-ATIS panel (notice, attribution, letters, escaping, stale and failed-refresh messages, `atisIssued`, Refresh button lockout; `checkStaleMETARs` refreshes instead of showing the banner when our copy is old), winds aloft (`interpWindsAloft` height/vector interpolation, below-ground levels, L&V; `parseWindsAloft` on a saved Open-Meteo reply, `fixtures/openmeteo_winds.json`; `windsAloftUrl`), midnight clock, DST abbreviation, NWS alert table, proxy map, top-level entry points, `normalizeIcao`, `metarDetailHtml`.

## Adding a test

Pure functions are reached as `ctx.<name>`; script-scoped constants are exported through `x` in `harness.js` (add to `exportLine` if you need another). Objects created inside the VM have a different prototype, so wrap them in `plain()` before `deepEqual`.

## Not covered

Anything that needs a browser: rendering, layout at each viewport, pull-to-refresh, the briefing modal's DOM, live API responses. Those are still checked by hand on a Netlify draft before each deploy (see `AGENTS.md`).
