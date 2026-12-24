# AGENTS.md

Instructions for AI agents and contributors working on the Aviation Situation Dashboard.

Read `INTENT.md` (why it exists and what to protect), `SPEC.md` (what it does), and `BACKLOG.md` (what is pending) before making changes. Update `SPEC.md` and `BACKLOG.md` when a change ships.

## Project at a glance

- One static page: `site/index.html` with inline CSS and JavaScript. No framework, no bundler, no build step.
- Everything Netlify serves lives in `site/` (the publish directory):
  - `_redirects`: Netlify reverse proxies.
  - `version.txt`: current version.
  - `manifest.json` and the icons.
- `netlify/functions/` holds server-side Netlify Functions (currently `atis.js`, the D-ATIS relay, and `awos.js`, the 1G0 AWOS relay). Every deploy uploads them with `site/`; a deploy without them would remove them from the live site.
- Repo root holds the docs (`AGENTS.md`, `INTENT.md`, `SPEC.md`, `BACKLOG.md`, `README.md`), `tests/`, `package.json`, `netlify.toml`, and `scripts/deploy.py`. Don't put served files at the root or docs inside `site/`.
- Hosted at https://aert2800wx.netlify.app (Netlify site `aert2800wx`). Since 2026-12-01 the site is linked to `gettuph/asd`: a push to `main` is the deploy. `netlify.toml` sets the publish and functions folders, runs `npm test` as the build command, and skips the deploy when nothing in `site/`, `netlify/`, or `netlify.toml` changed.

## Working with the owner

- The owner is a retired air traffic controller and aviation professor. Use correct aviation terms and plain language.
- If the owner says "don't change anything" or "just wondering," answer the question only. Don't edit code or deploy.
- Ask before adding new features. Make requested changes exactly as described, and don't add extras.
- Keep summaries short: the version number, what changed, and anything the owner needs to do.
- **Backlog items are not approval.** When the owner says to check `BACKLOG.md`, read it, pick the item(s) the owner points to (or the most relevant if unspecified), and reply with a short proposal: what would change, where, the version number it would ship as, and any trade-offs or questions. Build only after the owner says yes to that proposal. Never deploy straight from the backlog.

## Rules

1. **Keep the safety disclaimers.** The "situational awareness only, not for official flight planning" warning must stay, word for word, in the briefing view, the 1G0 Weather Station view, and on the main page.
2. **Don't bring back removed features** unless the owner asks:
   - classroom tips or `classroomMode`
   - the VFR/IFR summary callout
   - the wind callouts
   - per-airport NOTAM links
   - SUA "May be active" text
   - the lightning sky flash
   - METAR color coding
3. **Weather logic reads only the METAR body.** Split at ` RMK ` before checking for TS, SN, RA, FZ, and similar codes. Remarks are never weather.
4. **Never hide missing data.** Keep the last good data, show the stale or outage banners, and keep every airport card visible.
5. **Use authoritative data as published.** Don't simplify, estimate, or redraw TFR polygons. Show raw METAR, TAF, and NOTAM text as issued.
6. **Load performance:**
   - METARs and TAFs load first, and NWS alerts are delayed.
   - Use the Netlify proxy paths in `_redirects` before any third-party proxy. To add a new upstream, add a `_redirects` rule.
7. **No autoplay.** Nothing with audio or video loads until a click. The CAVU pre-duty brief iframe is created only when its modal is opened (Region tab, under PIREPs) and removed when it closes.
8. **Classroom controls stay discreet:** briefing view, 1G0 Weather Station (v1.64, right of briefing view), and fullscreen are dimmed (55% opacity) and placed to the left of the theme toggle.
9. **Mobile Safari:**
   - Don't combine `position: sticky` with `overflow: hidden` on the header.
   - Don't size images with `height: 100%` inside flex or grid panes. Use absolute positioning inside a sized pane.
10. **Keep functions at the top level.** After any large edit, confirm the braces balance and that `fetchData`, `fetchAlerts`, `checkTFRs`, and `fetchWindsAloft` are still global.
11. **Script order.** The modals (`#briefModal`, `#stationModal`, `#lookupModal`, `#alertModal`, `#tfrModal`) sit after the inline `<script>`, so `document.getElementById` on them returns `null` while the script runs. Never attach a top-level listener to them — use an inline `on…` attribute or wire it inside a function. One such line threw at load and froze the page on "Loading data…" (v1.32 draft). `npm test` checks for this.
12. **Airport reference data comes from the FAA where possible.** Runway geometry is the FAA ADDS footprint layer; the `RUNWAYS` heading table is only the offline fallback and `npm test` checks it against the FAA fixture. Airport coordinates were checked against the FAA `US_Airport` layer in v1.36 (KDUH had been 8 nm off). When adding an airport, take lat/lon and runway headings from FAA data, not memory.
13. **Third-party data terms.** Follow each provider's published terms before shipping a feature that uses it. For ATIS Relay (https://atisrelay.com/api_docs) this checklist is binding, and the D-ATIS panels, the 1G0 AWOS card, and the KTOL ATIS panel (v2.0) already implement it (`netlify/functions/atis.js`, `atisBodyHtml`; `netlify/functions/awos.js`, `renderAwosCard`, `ratisBodyHtml`): show "Data: ATIS Relay" linked to https://atisrelay.com wherever the data appears; show "Unofficial. Not for operational use. Confirm on frequency." next to it, word for word; show "NOT FOR OPERATIONAL USE" with FAA SWIM data (D-ATIS); never hide `official`, `call_status` (the 1G0 card leaves out only the normal "ready", by the owner's choice in v1.58), staleness, or other warnings the API returns; don't imply FAA approval; cache no longer than 24 hours and keep no archive; the key stays in the Netlify Functions (visitors must never be able to call the API with it); send a descriptive `User-Agent` with a contact; on `429`, wait at least `Retry-After` and back off (read it as seconds or an HTTP date; a 429 on any airport or on a recording pauses every call that function makes, since one key has one limit; v2.1); show ATIS Relay's messages from the newest reply even while an older report stays on screen (v2.1); never read the atisrelay.com website HTML; if dialing is ever added, enforce the Phone Line Policy (at most one dial per 10 minutes, one at a time) in the function. When adding D-ATIS airports, add them to both `ATIS_AIRPORTS` and the function's `ALLOWED` list, keep the 5-minute bucket cache, and check the daily request budget (1,000 on the current plan; worst case is about 144 per D-ATIS airport per day with a panel open all day, plus about 288 a day for 1G0 and about 144 a day for KTOL ATIS (10-minute bucket) with the page open around the clock, a few more for recordings played; with all four D-ATIS panels open all day that is about 1,008, so keep KTOL on its 10-minute bucket and don't add airports without rechecking. That 1,008 assumes the screens refresh in step: because the D-ATIS bucket is 5 minutes and each panel refreshes every 10, two screens whose panels are offset by 5 minutes use both buckets, and in the worst case, with all four panels open all day on staggered screens, it is about 4 × 288 + 288 + 144 = 1,584 a day (simulated in the v2.0 code review, not measured). Normal classroom use is far lower; check ATIS Relay's usage figures before adding airports). Read ATIS Relay only through its API: never read the HTML of atisrelay.com pages such as https://atisrelay.com/airports/1G0 (Terms §5); those pages are for people to compare by eye.
   The owner confirmed on 2026-11-16 that ATIS Relay's 2026-11-14 reply permits using the API in the dashboard for classroom purposes (see `INTENT.md`), so the dashboard may be shown in class with ATIS Relay data. The permission covers classroom teaching only; the checklist above still applies in full, and any later terms from ATIS Relay (for example an educator plan) take precedence.
14. **Airport order.** The ≤ 35 mi tab is 1G0, KTOL, KTDZ, KFDY, KDUH, with 1G0 first (owner, v1.52); the other tabs are alphabetical. 1G0 has no METAR or TAF: keep it out of the AWC ids (`IDS`) and render it with `renderAwosCard`.
15. **1G0 AWOS card.** Show the transcript as received, except for the two owner-approved display changes (v1.53): ATIS Relay's leading warnings move to the line above it (never dropped) and the station name reads "1G0 AWOS". Show the METAR-style line only under the label "Transcribed from AWOS — may contain errors". Decode only when every field reads cleanly; never guess a field. The one exception (owner, v1.70): a transcript that ends after the dew point with no altimeter at all decodes with the altimeter shown as missing ("Altimeter not in transcript"), never a guessed value. AWOS voice winds are magnetic: show them as magnetic and convert to true (`AWOS_MAG_VAR`) only for the runway sketch. The 1G0 Weather Station dial (v1.64) is magnetic north up by the owner's choice: the true-north runway drawing is turned by the variation to match, it shows runway numbers only (no wind components), and the favored end is still picked from true wind against true headings. The function never places a phone call and never sends the key anywhere but atisrelay.com.
16. **No secrets in the repo.** Netlify tokens and other credentials belong in a secure credential store. Never put them in code, commits, or docs.
17. **Browser tests (`tests/browser/`).** Run them only on command (`npm run test:browser`); nothing schedules them. Keep them out of `npm test` and the root `package.json` dependencies, so Netlify's build stays offline and installs nothing. Never save ATIS Relay replies as fixtures (no archive, rule 13); use made-up replies in the same shape.

## Versioning

- The format is `vMAJOR.MINOR`. Each deploy increases the second number (v1.30 → v1.31). The owner decides on major versions.
- When the browser-tab icon changes (`favicon.svg`, `favicon.ico`, `icon-32.png`), bump the `?v=` number on all three `<link rel="icon">` tags; browsers cache tab icons and won't refetch the same URL.
- On every release, update both `CURRENT_VERSION` in `index.html` and `version.txt` to the same value. The in-app update banner depends on it. The ATIS Relay `User-Agent` in `netlify/functions/atis.js` and `netlify/functions/awos.js` carries the same number (static checks enforce it).
- Small fixes made at the owner's request can keep the same version if the owner says so.

## Change workflow (required for every change)

1. Make the edit in `site/index.html`, along with `site/_redirects` and `site/version.txt` if needed.
2. Run `npm test` (static checks + unit tests, see `tests/README.md`). Fix failures before pushing. Add a test when you fix a parsing or math bug. Tests run on command and as Netlify's build command (owner's choice, 2026-12-01), so a failing test blocks the deploy. Don't add other CI or schedules unless the owner asks. Keep the tests offline (saved fixtures only); Netlify's build must not depend on outside services.
3. Test locally or on a preview: open a pull request against `main` and Netlify builds a deploy preview with its own link (`scripts/deploy.py --draft` also still works). There should be no console errors, METARs and TAFs should load, and every tab should render.
4. Check the layout on a phone, iPad portrait and landscape, desktop, and a 1920×1080 projector.
5. **Update the relevant docs** in the same commit as the change:
   - `SPEC.md`: what the app does now, including the version number at the top.
   - `BACKLOG.md`: remove items that shipped and add new ideas or open questions.
   - `INTENT.md`: new lasting decisions or principles.
   - `AGENTS.md`: new rules or lessons learned.
   - `README.md`: if the file list or deploy steps changed.
6. **Commit and push (or merge) to `main`** on `gettuph/asd` with a message that names the version, for example "v1.31: Larger TAF text in briefing view". The push is the deploy: Netlify runs `npm test` and publishes `site/` and `netlify/functions/`.
7. **Confirm the deploy:** check that the Netlify deploy for that commit is `ready` and that the live `version.txt` shows the new version.
8. **If the Netlify build fails,** the previous version stays live and `main` is ahead of the site. Fix it right away with a new commit, or revert, and tell the owner. Don't leave `main` and the live site out of step.
9. Big visual features should be self-contained so they can be rolled back in one deploy.

`main` on GitHub must match what is live on Netlify, except for the few minutes a build takes or while a failed build is being fixed. Docs-only and tests-only commits don't deploy and don't get a version bump.

**Backup deploy:** if Git deploys are down, `scripts/deploy.py` still uploads `site/` and `netlify/functions/` directly (see `README.md`). Push the same commit to `main` right after, so GitHub matches the live site.

## Known external issues (not bugs)

- AWC's API sometimes returns 204, empty, or slow responses. The app retries and shows the outage banner.
- aviationweather.gov blocks some cloud and datacenter IPs. Automated cloud browser tests may fail where classroom users won't.
- The airplanes.live map can be slow to load. That is on their end.
- Browsers can hold an old session after a deploy. The fix is to pull to refresh or hard-reload.
