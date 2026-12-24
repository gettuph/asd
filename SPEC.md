# Specification: Aviation Situation Dashboard

Current version: **v2.3** (`CURRENT_VERSION` in `site/index.html` and `site/version.txt`).
Reference point: 1G0, Wood County Airport, Bowling Green, OH (41.39, -83.63). All distances are in nautical miles from 1G0 unless noted.

## 1. Architecture

- One static file, `site/index.html` (HTML, CSS, and JavaScript inline). No framework and no build step. Everything served lives in `site/`; docs, tests, `netlify.toml`, and the backup deploy script sit at the repo root. A push to `main` on `gettuph/asd` deploys: Netlify runs `npm test` and publishes only if every test passes (since 2026-12-01).
- Hosted on Netlify (site `aert2800wx`). The publish directory is `site/`.
- `netlify/functions/atis.js` is a Netlify Function (Lambda-compatible) that relays D-ATIS from ATIS Relay. It holds the key (`ATIS_RELAY_KEY`, a Netlify environment variable, never in the repo), answers only for allow-listed airports (`ALLOWED`: KDTW, KCLE, KCMH, KIND — must match `ATIS_AIRPORTS`; a static check enforces it), and caches responses on Netlify's durable CDN cache. The dashboard asks for `?icao=XXXX&b=N`, where N is the current 5-minute time bucket (`BUCKET_S` = 300); the function accepts only the current bucket ±1 (anything else: 400 `bad_bucket`, not cached, no upstream call) and caches each bucket's answer for 600 s, and a warm instance reuses its last answer for 5 minutes. So ATIS Relay sees about one request per airport per 5 minutes, however many browsers are open or Refresh presses happen. Requests without `b` are cached 300 s. On `429` it waits at least `Retry-After` (seconds or an HTTP date, minimum 60 s, maximum a day) and, since v2.1, pauses every airport on that instance for that time (one key, one limit); a report it already holds is still served, and every refusal carries the remaining `Retry-After`.
- `netlify/functions/awos.js` (v1.52) relays the 1G0 AWOS transcript from ATIS Relay with the same key. It reads only `GET /api/atis_relay_airport?icao=1G0` and never places a phone call (the owner's receive-only station provides the reports). `?b=N` works like the D-ATIS bucket (current 5-minute bucket ±1, else 400 `bad_bucket`; each bucket cached 600 s on the durable CDN; warm-instance memo 300 s; `429` → wait at least `Retry-After` (seconds or an HTTP date, minimum 60 s, maximum a day); since v2.1 a `429` on a recording also starts the pause, recordings asked for during the pause get 503 with the remaining `Retry-After`, and a report already held is still served). Every top-level field passes through except the key-protected `audio` link and `feedback_token`; the `airport` record is trimmed to name, FAA ID, elevation, position, city, state; it adds `has_audio`, a default `notice` and `official: false`, and `fetched_at`. `?audio=<transcript_id>` (digits only, and only the current report, else 404 `audio_not_current`) asks ATIS Relay's audio link with the key, reads its redirect without following it (`redirect: 'manual'`, so the key goes only to atisrelay.com), and answers 302 to the signed file (which expires after 5 minutes); browser `no-store`, CDN cache 120 s.
  - **KTOL (v2.0):** the same function serves KTOL's ATIS from the owner's Toledo station with `?icao=KTOL` (`AIRPORTS` in the function; any other airport → 400 `airport_not_supported`; no `icao` means 1G0). KTOL uses a 10-minute bucket (`RATIS_BUCKET_S` = 600; current bucket ±1; each bucket cached 1,200 s on the CDN; warm-instance memo 600 s), so ATIS Relay sees about one KTOL request per 10 minutes. Same fields passed and dropped; recordings at `?icao=KTOL&audio=<transcript_id>`. A `429` on either airport pauses both.
- The FAA ADDS runway-footprint layer (`services6.arcgis.com/ssFJjBXIUyZDrSYZ/.../Runways/FeatureServer/0`) is fetched directly; it sends `Access-Control-Allow-Origin: *`, so no proxy rule is needed. Its quota is about 6000 request units per minute per client, so it is fetched once per 56 days, not per refresh.
- `_redirects` provides same-origin reverse proxies:

| Path | Upstream |
|---|---|
| `/awc/{metar,taf,pirep,airsigmet,gairmet}/` | `https://aviationweather.gov/api/data/...` |
| `/nws/*` | `https://api.weather.gov/*` |
| `/tfr/*` | `https://tfr.faa.gov/*` |

- Fetch order for AWC data: Netlify proxy first, then fallback to codetabs and allorigins. Each try has its own timeout (proxy timeout is 10 s).
- External libraries: Leaflet 1.9.4 (TFR map, OpenStreetMap tiles), loaded only when a TFR map is first opened (`loadLeaflet`; a failed load shows "Map unavailable…" and retries next time). Fonts: General Sans, JetBrains Mono.
- Other sources: Open-Meteo (BG high/low, and model winds aloft), ArcGIS FAA Special Use Airspace feature service, NWS radar, WPC prog charts, SPC outlook, airplanes.live, and the CAVU pre-duty brief (shown in a modal on click).
- PWA-lite: `manifest.json` and icons for Add to Home Screen (iPad/iPhone) and Add to Dock (Mac). There is no service worker.
  - The manifest's `display: standalone` opens the Dock or home-screen app in its own window without browser controls; the icon is `icon-180.png` (Safari, `apple-touch-icon`) or `icon-192/512.png` (Chrome, manifest).
  - Home Screen install:
    - **iPad / iPhone, Safari:** open the site, tap Share (the square with the up arrow), then Add to Home Screen. Leave Open as Web App on if it's shown, keep or edit the name, and tap Add.
    - **iPad / iPhone, Chrome:** open the site, tap Share in the address bar, then Add to Home Screen → Add.
    - **Android, Chrome:** open the site, then ⋮ menu → Add to Home screen (or Install app) → Install.
  - Mac Dock install:
    - **Safari** (macOS Sonoma or later): open the site, then File → Add to Dock (or Share → Add to Dock), keep or edit the name, and click Add.
    - **Chrome:** open the site, then ⋮ menu → Cast, Save, and Share → Install page as app (or the install icon in the address bar), and click Install. Chrome puts it in Applications; open it, then right-click its Dock icon → Options → Keep in Dock.
  - The version banner works the same in the installed app.

## 2. Airports

There are 17 airports in three distance groups. Each has ICAO code (FAA ID for 1G0), name, city, distance, latitude/longitude, and runway headings for wind components.

- **Local (35 mi or less):** 1G0, KTOL, KTDZ, KFDY, KDUH — in that order; 1G0 first (owner, v1.52). 1G0 has no METAR or TAF (its AWOS isn't on the FAA network), so it is left out of the AWC request ids (`IDS`) and shown as the AWOS card (§4a). Its header has no distance (it is the reference point).
- **Area (36–90 mi):** KADG, KDTW, KFWA, KJXN, KMFD
- **Region (more than 90 mi):** KAZO, KCLE, KCMH, KDAY, KGRR, KIND, KMIE
- KIND (181 mi, 158 nm) is outside the 150 nm hazard radius used for PIREPs, SIGMETs, and G-AIRMETs; the radius stays at 150 nm by the owner's choice.

## 3. Layout

- **Header:** ASD icon (since v1.46 the same artwork as the home-screen icon: `icon-72.png`, with `icon-108.png` for 3× screens, scaled from `icon-512.png`). Browser tab: `favicon.svg` (with `icon-32.png` as the PNG fallback) is a simplified version of the same icon since v1.47 — blue rounded square, sun, green radar sweep, white airplane — so it reads at 16–32 px. Since v1.48 there is also a `favicon.ico` (16/32/48, same design), because without one Netlify serves its own default icon at `/favicon.ico` and some browsers (Safari) use it; all three tab-icon links carry `?v=148` so browsers refetch — bump it whenever the tab icon changes.), title, and version. The clock line shows 12-hour local, 24-hour local, and Zulu time, followed by `BG ↑hi° ↓lo°`.
  - Clock colons blink once a second instead of showing running seconds, so the layout doesn't shift.
  - 24-hour time uses `hourCycle: 'h23'`, so midnight shows 00:xx.
  - Below 400 px wide the header padding and the gap between controls shrink (v1.64) so the station button fits a 360 px phone.
  - Controls, left to right: airport lookup box + Go (dimmed; collapses to a dimmed magnifier icon below 700 px), briefing view (dimmed), 1G0 Weather Station (dimmed compass icon, v1.64), fullscreen (dimmed, hidden if the browser doesn't support it), light/dark toggle, and refresh.
- **Tabs, in order:** Airports, Charts, Region, ADS-B. At 1024 px and wider, Airports, Charts, and Region show as three equal columns. **Desktop** (1024 px+ with a mouse or trackpad: `(hover: hover) and (pointer: fine)`, v1.50): the ADS-B map is not on the page; a "Live ADS-B Traffic" tile at the bottom of the Region column opens it in the media modal. **Tablets** 1024 px+ (touch, e.g. iPad landscape): ADS-B below the columns at 3/4 width, centered, so the strips on either side can still scroll the page (the map captures the wheel). An iPad used with a trackpad may count as desktop.
- **Banners, at the top as needed:** new version available, METAR outage, stale data, and TFR.

## 4. Airport cards

Each card shows, in this order. Every airport keeps its card once the first METARs are in (v2.2; AGENTS rule 4): an airport left out of a METAR reply keeps its last report for up to 24 hours (`mergeMetars`), with its age, stale warning and 3-hour gray-out; with no report at all the card says "No current METAR available" and still shows its TAF and ATIS panels.

1. **Header:** ICAO code, name, flight-category badge, and observation age.
   - Age color: green for 60 min or less, yellow for 61–74 min, red for 75 min or more. Past 48 hours the age reads in days ("3 days ago", v2.2; it used to go blank).
   - NWS alert badges sit on the right.
   - **Old reports (v1.71; `isOldReport`, `OLD_REPORT_MIN` = 180):** once the report is 3 hours or more past its observation time, the card shows "No new report in over 3 hours" above the report, and the raw METAR, decoded fields, and runway-winds sketch are grayed out (`.rpt-old`: half opacity, grayscale; still readable). The flight-category badge turns gray (`.cat-old`). The observation time and red age, the TAF, D-ATIS, and the stale banner are unchanged. Same rule on the 1G0 card (§7) and the briefing view's 1G0 pane (§9). It clears on the next render once a newer report arrives.
2. **Raw METAR:** monospace, not color-coded. It wraps only at spaces, never in the middle of a group.
3. **Decoded fields:** wind, visibility, sky, altimeter, temperature/dewpoint, and density altitude.
   - Sky wording:
     - `SKC` → "Clear"
     - `CLR` → "Clear below 12,000 ft"
     - `FEW040` → "Few at 4000 ft"
     - `SCT` → "Scattered at…"
     - `BKN030` → "Broken ceiling at 3000 ft"
     - `OVC` → "Overcast ceiling at…"
     - `VV` or `OVX` → "Indefinite ceiling at…"
     - The lowest layer is named; if it is few or scattered and a ceiling (the lowest `BKN`, `OVC`, or `VV`) is above it, the ceiling is named too (v1.66): `FEW029 OVC250` → "Few at 2900 ft, overcast ceiling at 25000 ft". The same wording is used on the 1G0 card, the lookup, the Briefing View, and the Weather Station view.
   - Density altitude is pressure altitude plus 120 × (OAT − ISA temperature). Pressure altitude comes from the altimeter setting, and field elevation from the AWC `elev` field.
4. **TAF** (tap to expand): each line is colored by flight category (VFR green, MVFR blue, IFR red, LIFR purple).
   - Visibility parsing must handle fractions and `M1/4SM`, and must not read times as visibility.
5. **D-ATIS** (collapsible; `ATIS_AIRPORTS`: KDTW, KCLE, KCMH, KIND — the airports in range that ATIS Relay has D-ATIS for; KDAY and KGRR have none): between the TAF and Runway winds. Collapsed by default; nothing is fetched until it is opened. Opening it calls `/.netlify/functions/atis?icao=XXXX&b=<5-min bucket>` for that airport only; while open it updates every 10 minutes (`ATIS_REFRESH_MS`; checked every 30 s, skipped while the tab is hidden), throttled per airport (60 s after a failure) so card re-renders can't loop.
   - Summary once loaded: "D-ATIS — Arrival I · Departure V" (KDTW and KCLE publish separate arrival and departure ATIS) or "D-ATIS — Information C" (KCMH, KIND). Before loading: "D-ATIS — arrival & departure" for airports in `ATIS_SPLIT` (KDTW, KCLE), plain "D-ATIS" for the rest. Single-ATIS airports show one "ATIS — Information C" block.
   - Top line (caution colors): "⚠️ Unofficial. Not for operational use. Confirm on frequency." — ATIS Relay's required notice, word for word, on its own.
   - Arrival and Departure blocks: "Arrival — Information I", issue time from `DATISTime` (DDHHMM UTC) with age, and the full ATIS text as issued, unedited. An ATIS more than 65 minutes old adds "This ATIS is more than an hour old and may be out of date." Airports with a single combined ATIS show one "ATIS" block.
   - Any other message ATIS Relay returns (a different `notice`, or unknown text fields) is shown, never dropped. A failed refresh keeps the last report and says "Couldn't refresh D-ATIS (reason). Showing the report received HHMMZ."; with nothing cached it says "D-ATIS unavailable right now (reason)." A reply that isn't readable D-ATIS (not an object, or a record without text) counts as a failed refresh and keeps the last report (v2.2). The browser's 12-second timeout covers reading the reply too (`fetchJsonT`, v2.2; also for 1G0 and KTOL). The last report is kept for at most 24 hours after it arrived, then dropped from the summary, the panel, and memory (`atisEntry`, `ATIS_KEEP_MS`; ATIS Relay terms, v2.1).
   - Footer: "Data: ATIS Relay" linked to https://atisrelay.com · "Digital ATIS from FAA SWIM — **NOT FOR OPERATIONAL USE**" (the FAA SWIM warning the API terms require, in bold, next to the source), " · Marked official by ATIS Relay" if `official` is ever true (v2.1), and a Refresh button on the right. Refresh fetches right away ("Refreshing…") but works at most once per 5 minutes after the last fetch (`ATIS_MANUAL_MS`); while locked it is dimmed and reads "Refresh available HHMMZ", and it re-enables itself when the lockout ends. The function enforces the same 5-minute window.
   - Also shown during an AWC outage (after the TAF), since it doesn't depend on AWC.
6. **Runway winds** (collapsible): a north-up SVG sketch (`runwaySketchSvg`) of the airport's actual runway layout. It is always shown when runway data exists.
   - **Geometry source:** the FAA ADDS "Runways" footprint layer (ArcGIS FeatureServer, public, CORS-open, no key), queried once per airport at page load by a ±0.03° envelope around the airport point (`fetchRunwayGeo`). Results are cached in `localStorage` (`asd.rwygeo.v3`; v3 in v1.52 added 1G0) for 56 days, the FAA's publication cycle. The nearest airport's polygons are kept; helipads (`H…`) and closed/unverified (`…X`) designators are dropped (`parseFaaRunways`). The caption reads "FAA runway footprints".
   - Each footprint polygon is reduced to its centerline and width (`ringAxis`, principal axis); the true heading comes from the geometry and the low-numbered end is the one whose outbound bearing matches its designator. Runways are drawn to scale in position, length, and orientation; pavement width is exaggerated to a minimum of 7 units so it reads on screen.
   - **Fallback:** if the FAA layer is unreachable and nothing is cached, the sketch uses the `RUNWAYS` heading table (lines through a common center) and the caption reads "Runway headings (FAA footprints unavailable)". Table headings are checked against the footprints in `npm test`. Each end is labelled with the runway whose threshold it is (the end drawn toward `le_hdg` is the `he` runway); before v1.53 the fallback showed the opposite numbers. `npm test` checks every end's label, heading, and position in both drawings.
   - A blue arrow points from the direction the wind blows **from** toward the center; the legend reads "Wind 060° at 7 kt" (plus "gusting N kt"). "N ↑" marks north.
   - **Labels:** parallel ends within 12° and 110 units share one label (`compactNames`: "03L/R · 04L/R"). Each label has the designator, "Headwind N kt" or "Tailwind N kt" (tailwind in red), and "XW N kt L/R" (amber ≥10 kt, red ≥15 kt), spelled out with no checkmarks, from the existing `windComponents` math on the sustained wind. `layoutLabels` starts each label just outside its runway end, pushes overlapping labels apart, keeps them inside the drawing and off the runway area, and draws a thin leader when a label ends up more than 14 units from its end.
   - The favored end (`bestRunwayEnd`: greatest headwind, ties to the smaller crosswind) gets a green pill and its runway is drawn darker.
   - ViewBox 440×360; the SVG fills the card up to 460 px wide, so label text runs from about 10.5 px on a phone to 15 px on a wide card.
   - Calm → sketch with designators only plus "Calm — no crosswind component"; Variable → sketch with designators only plus "Variable at X kt — crosswind component indeterminate". No arrow, no components, no pill in either case.
7. **No callouts** (removed earlier; the static checks keep them out): no fog, icing, altimeter, convective, precipitation or TAF-alternate callouts, no wind callouts and no VFR/IFR summary callout.

Open `<details>` panels (TAF, runway winds, SUA) must stay open through the 2-minute re-render.

### 4a. 1G0 AWOS card (v1.52)

Wood County's AWOS-3PT (120.725) isn't long-line disseminated. The owner's receive-only station records the broadcast and uploads it to ATIS Relay, which transcribes it. The card is first in the ≤ 35 mi tab and looks like the METAR cards:

1. **Header:** "1G0", "Wood County Regional · Bowling Green, OH", flight-category badge (only when the report decodes and has visibility and sky), report time and age from ATIS Relay's `transcript_valid_at` (age colors as for METARs), NWS alert badges.
2. **METAR-style line** (first in the card body since v1.54, like the raw METAR on other cards), labelled "Transcribed from AWOS — may contain errors" (v1.55; the decoded wind says "magnetic"), e.g. `1G0 012057Z 15005KT 10SM CLR 06/01 A3020` (no "AUTO" since v1.63, because the transcript doesn't say it), then the same decoded grid as METAR cards (wind, visibility, sky, altimeter in inHg, temperature, dew point, density altitude from the 673 ft field elevation). No TAF.
   - **Parser (`parseAwos`):** spoken or written numbers ("one five zero", "four thousand one hundred", "one half", "12,000"); wind calm / variable / gusts ("gust", "gusts", "peak gusts", "gusting", with or without "to"; "gusting" since v1.72) / "variable between"; visibility whole, fractions, mixed (including a numeral with a fraction word, "2 and 1 half", "3 quarters"; v1.68), "less than" (10 shows as 10+); present weather (light/heavy rain, snow, drizzle, freezing rain/drizzle, unknown precipitation, thunderstorm, fog, freezing fog, mist, haze, smoke) and "lightning distant …" (as `RMK LTG DSNT …`); sensor outages are remarks, never weather (v1.65): "thunderstorm" or "lightning … not available / missing / inoperative" → `TSNO`, freezing rain → `FZRANO`, precipitation → `PNO`, present weather → `PWINO`, at the end of the RMK group; weather said to be absent, ending, or beginning ("no thunderstorms", "rain ended") makes the report show as received; sky few/scattered/broken/overcast, or the abbreviations FEW/SCT/BKN/OVC (v1.61), in either order ("few 2500", "ceiling 4100 overcast", "11 thousand, SCT"), including a height right after the visibility, "clear below 12000" (also "12"; ATIS Relay's "SKC below 12000" reads the same, as `CLR`, v1.73; a bare "SKC" is not read), indefinite ceiling / vertical visibility (`VV`); minus temperatures; altimeter "3020" or "30.20"; "missing" for any sensor.
   - It decodes only when wind, visibility, sky, temperature, dew point, and altimeter all read cleanly: every mention of a field must give the same valid value (a repeated loop with a different number fails), wind in tens of degrees, gust above the wind, visibility ≤ 10, layer heights in hundreds of feet and rising, dew point not above temperature, altimeter 27–32 inHg (one exception, owner, v1.70: a transcript that simply ends after the dew point, with no altimeter anywhere in it, decodes with the altimeter marked missing: `A////` on the line and "Altimeter not in transcript" in the grid; density altitude is left out and the flight category still shows. An altimeter that is there but unreadable, or anything after the dew point, still fails). Otherwise the card shows the transcript and "Not every field could be read from this transcript, so it is shown as received only."
   - **Magnetic wind:** AWOS voice winds are magnetic (METARs are true). The card shows the broadcast direction ("150° magnetic at 5 kt"; the METAR-style line keeps the broadcast number). The Runway winds sketch is drawn on true north, so its arrow and components use magnetic + `AWOS_MAG_VAR` (−7, i.e. 7.0° W, NOAA WMM-2025 at 1G0, Dec 2026); its legend shows the magnetic wind.
3. **Warnings and transcript** (v1.55), below the decoded fields: ATIS Relay's warnings from the start of the transcript ("Altimeter unverified. METAR unavailable."; any leading sentence ending in "unverified" or "unavailable") on their own red line, then the transcript frame with the **Play AWOS Recording** button at its top left (when the shown report is the current one and has audio). The warnings are moved, never dropped.
   **Transcript:** as received, except that those leading warnings are moved to the line above the frame and the spoken station name ("WOOD COUNTY AIRPORT AWOS", "WOOD AWOS", "Wood County Airport automated weather…") reads "1G0" (`awosSplitTranscript`). The parser still reads the full transcript as received.
4. **Notice bar** (inside the transcript frame, under the transcript, since v1.57; on its own below the message when there is no report): "⚠️ Unofficial. Not for operational use. Confirm on frequency." (ATIS Relay's notice, word for word). A different `notice` or any unknown text field from ATIS Relay is shown below it, from both the report on show and the newest reply (`relayMsgs`, v2.1): when a reply has no transcript, the last report stays, but that reply's messages (for example "Station offline") show too, without repeats. Same in the Briefing View, the 1G0 Weather Station, and the KTOL ATIS panel.
5. **Attribution line** (under the notice, in the same place): "Data: ATIS Relay" (linked) · the station line (item 7) · "Status: <call_status>" only when it isn't the normal "ready" (e.g. "Status: na"; v1.58) · "Marked official by ATIS Relay" if `official` is ever true. The **Play AWOS Recording** button (top left inside the transcript frame) plays the report's recording through the function (one hidden `<audio id="awosAudio">` outside the cards, so the 2-minute re-render doesn't stop it); it reads "Loading recording…", "Pause recording", or "Recording unavailable — try again" while in use. A green emoji-style icon sits in front of the label: a play triangle, switching to a pause icon while the audio plays (inline SVG so it looks the same on every display; v1.62). Nothing plays without a click.
6. **Runway winds:** 10/28 (4,199 ft) and 18/36 (2,628 ft) from the FAA footprints, as on other cards.
7. **Station line** (v1.56; in the attribution line with a pip since v1.58; `awosStationLine`, `awosStationHtml`): "Station: last report 2251Z" followed by a coloured pip for the report's age: green 0–30 min, yellow 31–74 min, red 75 min or more, which adds "— may be offline" in red (75 = `AWOS_STALE_MIN`, the same cutoff as the stale warning). The pip's tooltip and screen-reader label give the age ("6 min ago", "just now"). After a reply with no transcript and no kept report: "Station: no recent report" with a red pip. Not shown while loading or when the relay failed with nothing cached (that message is already on the card). It is inferred from report times only: ATIS Relay has no station-status field, a phone request from the website also makes a report, and the station's upload timing isn't documented (see BACKLOG: 1G0 station status).

- **Last good report:** a reply with no transcript (ATIS Relay returns one only for the past hour) keeps the last report on the card; after 24 h it is dropped. Failed fetch: "Couldn't refresh 1G0 AWOS (reason). Showing the report received HHMMZ."; nothing yet: "Loading 1G0 AWOS…" or "1G0 AWOS unavailable right now (reason)."; no report: "No 1G0 AWOS report from the last hour."
- **Old report (v1.71):** at 3 hours, as on the METAR cards (§4): "No new report in over 3 hours", and the METAR-style line, decoded fields, transcript text, and runway sketch are grayed out, with a gray category badge. ATIS Relay's notice, the attribution and station line, ATIS Relay's warnings, the stale warning, and Play AWOS Recording are never grayed (AGENTS rule 13). Because the last report is kept only while the page is open and ATIS Relay returns a transcript only for the past hour, a freshly loaded page never shows a 1G0 report that old.
- **Stale:** at 75 minutes (same as METARs) the card says "This AWOS report is more than 75 minutes old and may be out of date." and the stale banner lists "1G0 AWOS ≥ 75 min old".
- **Station** (owner's receive-only receiver; notes as of 2026-12-01): Raspberry Pi 5 running ATIS Relay host software v0.2.2 (https://github.com/torrey-systems/atis-relay-host), Diamond antenna, gain issue solved. Its upload token is a secret and never goes in the repo, chat, or docs. To force an upload, restart the recorder (`sudo systemctl restart atis-relay`, or Stop then Start in the app). ATIS Relay's API has no station-status read; the owner decided on 2026-12-01 not to pursue one, so the station line (item 7) stays inferred from report times. `atis_relay_dial` returns 404 for 1G0, and the card doesn't use it.

### 4b. KTOL ATIS panel (v2.0)

The owner's second receive-only station (Toledo) records KTOL's ATIS (118.75) and uploads it to ATIS Relay, which transcribes it. KTOL has no FAA D-ATIS. On the KTOL airport card (`RELAY_ATIS_AIRPORTS`; not in the airport lookup, which shows only the METAR and TAF), between the TAF and Runway winds:

- **Collapsible panel** (`<details data-key="ratis-KTOL">`, closed by default, stays open or closed through re-renders). Summary: "ATIS (transcribed) — Information U · first seen 2255Z" (letter from `transcript_letter`; plain "ATIS (transcribed)" before a transcript arrives).
- **Inside:** the label "Transcribed from the KTOL ATIS broadcast — may contain errors", then the transcript as received in a frame (never decoded or edited: KTOL has a real METAR), with **Play ATIS Recording** at its top left (same button and behaviour as the 1G0 card: click only, one shared `<audio>`, only for the current transcript with audio). Under the transcript: ATIS Relay's notice word for word, "Data: ATIS Relay" (linked), "Status: <call_status>" (always shown, including "ready", per AGENTS rule 13), "Marked official by ATIS Relay" if `official` is true, and any other message ATIS Relay sends, from the transcript on show and the newest reply (v2.1).
- **First seen:** ATIS Relay sends no report time for these uploads (`transcript_valid_at` and `transcript_valid_time` are null), so the panel shows when this page first saw each transcript (by `transcript_id`). It resets when the page reloads. At 75 min after first seen: "This ATIS was first seen more than 75 minutes ago and may be out of date." At 3 h (`isOldReport`): "No new report in over 3 hours" and the transcript text is grayed out; the notice, attribution, status and Play button are not. After 24 h the transcript is dropped.
- **Refresh:** fetched with each weather refresh (at most once a minute, even while the panel is closed, so the summary letter is current) as `/.netlify/functions/awos?icao=KTOL&b=<10-min bucket>`; the function goes to ATIS Relay about once per 10 minutes. A reply without a transcript keeps the last one. Failed fetch: "Couldn't refresh KTOL ATIS (reason). Showing the transcript received HHMMZ."; nothing yet: "Loading KTOL ATIS…" or "KTOL ATIS unavailable right now (reason)."; no transcript: "No KTOL ATIS transcript from ATIS Relay right now."
- Not in the stale banner, the briefing view, or the 1G0 Weather Station.

## 5. Charts tab

- **Radar:** NWS RIDGE loops, including Central Great Lakes.
- **Surface analysis and prog charts:** WPC images. Links under a "Freezing level, icing & turbulence" divider go to the GFA freezing level, CIP icing, icing probability, and turbulence pages.
- **Convective & Center Wx card:**
  - SPC Day 1 outlook, full-size `day1otlk.png`.
  - Links to ZOB CWAs and all CWAs (NWS product viewer), AWC GFA Convective, and SPC Days 1–3.
- On desktop, clicking an image opens a lightbox up to 1400 px wide (or 92vw), with height capped at 88vh.

## 6. Region tab

Shown in this order:

1. **Special Use Airspace:** MOAs and restricted areas within 150 nm, from ArcGIS. Includes R-5502A/B and the Stinger MOA.
   - Collapsed by default. The header reads "Special Use Airspace" plus "⚠️ Always check NOTAMs" and a toggle that switches between "Click to view ▼" and "Click to close ◄".
   - Entries show name, type, altitudes, and published schedule, with no activity guess.
2. **Winds Aloft (9,000 ft and below):** FWA, CLE, and CMH at 3,000, 6,000, and 9,000 ft MSL: direction (nearest 10°), speed (kt), and temperature (°C); under 5 kt shows L&V. Since v1.45 the data is Open-Meteo model output (AWC's FD winds/temps tables were discontinued with the NAM retirement, NWS SCN 26-47, 3 Nov 2026): one request for all three stations, pressure levels 1000–700 hPa with geopotential heights, interpolated by height (winds as u/v components; levels below the station skipped; an altitude outside the levels shows —), using the forecast hour nearest now. Header: "Model · valid HHMMZ · fetched Nm ago". Footer: "Model winds/temps interpolated from Open-Meteo pressure levels · not an official winds aloft forecast" (Open-Meteo linked, as its licence requires). The stale banner flags it 2 h after its valid hour.
3. **SIGMETs:** within 150 nm, using point-in-polygon plus distance to the nearest edge.
4. **G-AIRMETs:** within 150 nm, at or below 10,000 ft, with the same polygon test.
5. **PIREPs:** within 150 nm, at or below FL100, up to 10, decoded for turbulence and icing. Urgent (UUA) and severe reports are highlighted.
6. **ATC Pre-Duty Brief:** the last card, under PIREPs. One link tile (control-tower icon, same `link-card` style as the Charts tab links): "CAVU ZOB Pre-Duty Weather Brief (video)". A click opens the media modal (v1.49), which creates the CAVU iframe (https://www.cavuwx.com/predutywx/zob/) only then; Cmd/Ctrl/Shift-click opens CAVU in a new tab instead. (Replaced the ATC Brief tab in v1.42.)
   - **Media modal** (`#mediaModal`, `openMediaModal(kind)`, shared with the desktop ADS-B map): header with the title, "Open on CAVU" link, and × (Esc and clicking outside also close); the iframe fills the body; footer "Briefing video from CAVU. It plays with audio; closing this window stops it." Up to 1200 px wide and the full window height on desktop; full screen with no margins at 700 px and below. Closing removes the iframe, so the video and audio stop. Pull-to-refresh is blocked inside it.

## 7. Alerts and banners

- **NWS alert badges:**
  - One call to `/nws/alerts/active?point=lat,lon` per airport, every 15 minutes.
  - The first call waits 5 s after page load (3 s after a manual refresh) so METARs and TAFs load first.
  - Covered event types are listed in `ALERT_TYPES`: tornado, severe thunderstorm, heat, winter and cold, dense fog, high wind and wind advisory, and air quality. Badge labels are not abbreviated when there's room.
  - Clicking a badge opens an opaque modal with the headline, description, instructions, expiration time in EST/EDT, and the issuing office. It closes with ×, a click on the overlay, or Escape.
- **Stale data banner** (purple):
  - Triggers when a METAR or the 1G0 AWOS report is 75 minutes old or more, a TAF has expired (`validTimeTo` is in the past), or the winds aloft model hour is more than 2 h old. It checks only after the first successful fetch, then every minute, and again as soon as each new METAR set arrives.
  - It judges only fresh data (v1.51): if our own copy is more than 3 minutes old and no refresh was tried in the last 2 minutes (a missed refresh, e.g. after sleep), the check runs a full refresh instead and decides on the new data. If that refresh fails, the next check shows the banner as before.
  - It lists the affected airports and says: "Check aviationweather.gov directly for current conditions."
- **METAR outage banner** (red):
  - Shown when AWC returns no data. All airport cards stay visible, and the last known data is kept.
  - Each card says: "AWC API not responding — no METAR data available. Check aviationweather.gov directly." TAFs still display.
  - The banner clears itself when data returns.
- **TFR banner:**
  - Lists active or scheduled TFRs within 75 nm of 1G0, from the FAA WFS feed, checked every 5 minutes. Each TFR name is a separate link.
  - Clicking a name opens a modal with two tabs:
    - **Map:** Leaflet map with the TFR polygon in red, a blue 1G0 marker labeled "1G0 — Bowling Green", and the view fitted to both.
    - **NOTAM text:** raw text from `/tfr/tfrapi/getNotamText`, cached after the first load.
  - The details list shows type, altitudes, times (UTC), facility, and NOTAM number.
  - The FAA detail link format is `https://tfr.faa.gov/tfr3/#detail/{series}/{number}`.
- **Version banner:** the app checks `/version.txt` at load and every 5 minutes. If the version differs from `CURRENT_VERSION`, a banner shows "A new version is available" with an Update Now button that hard-reloads the page.

## 8. Header weather theme

The header theme is based only on the KTOL METAR body, before `RMK`. Once KTOL's report is 3 hours or more old (v1.71, `headerMetar`), the header ignores it: the plain season and day/night background, no condition gradient, and no rain, snow, or lightning. The 1G0 Weather Station title bar shows the same theme and animation (§9b, v1.67).

- **Season palette:** winter steel blue, spring forest green, summer navy-blue, fall amber. It turns darker after 8 PM ET.
- **Condition overrides:** MVFR, IFR, LIFR, thunderstorm or CB, snow, dense fog, and an active Air Quality Alert each have their own gradient. Gradients fade over 2 seconds.
- **Text:** header text turns white once the theme applies, so it always contrasts with the background.
- **Animation work (v2.3):** at most about 30 frames a second, with motion scaled by elapsed time (same speed on 60 Hz and 120 Hz screens). The main header's animation pauses while the Briefing View or the 1G0 Weather Station covers it, and no lightning timers run while the page is hidden.
- **Precipitation animation (canvas):**
  - Rain (`-RA`/`DZ`, `RA`, `+RA`) uses 38, 75, or 110 particles.
  - Snow (`-SN`/`SG`, `SN`, `+SN`) uses 28, 52, or 80 particles.
- **Lightning:**
  - Bolts only for TS or CB in the METAR body (large and frequent). Remarks are never weather (owner, v2.2; AGENTS rule 3): `LTG DSNT`, `LTG VC`, `FRQ LTG`, `TSNO`, `TSE15` and the like start nothing. Before v2.2 lightning remarks scaled the bolts.
  - The background gradient also reads the body only (v2.2): "DSNT" in a remark used to pick the snow gradient, "TSE15" or "CB DSNT" the thunderstorm one.
  - Bolts fade in and out. There is no sky flash.
- **iOS:** the header must not use `overflow: hidden` together with sticky positioning. The canvas uses `translateZ(0)`.

## 9. Briefing view (full-screen modal)

- Opened by the dimmed grid icon to the left of the fullscreen button. Closes with ×, Escape, or the icon.
- Title: "Briefing View" (v1.60; no airport names — each pane names its airport).
- Top warning, verbatim: "⚠️ This information is for situational awareness only. It must not be used for official flight planning. Always obtain a proper weather briefing through approved sources."
- **Who it's for (owner, v1.59):** computers and the classroom's large widescreen TVs (16:9: 1920×1080, 2560×1440, 4K). The iPad and phone layouts below still exist but aren't needed and aren't maintained; don't spend effort on them.
- **Content:**
  - **1G0 AWOS** (first pane, since v1.59; it replaced the KTOL METAR): category badge and "Transcribed from AWOS — may contain errors" on one line, the METAR-style line, and the decoded fields as on the 1G0 card (wind magnetic), plus ATIS Relay's warnings ("Altimeter unverified. METAR unavailable."), the stale warning, and any other ATIS Relay message. A footer that never scrolls away holds "⚠️ Unofficial. Not for operational use. Confirm on frequency." and "Data: ATIS Relay · Station: last report HHMMZ" with the age pip. A transcript that doesn't decode is shown as received. At 3 hours the pane follows the old-report rule (§4): the note, grayed lines, and a gray badge; the footer is never grayed. Pane header: "1G0 AWOS" with report time and age. (`briefAwosHtml`)
  - **KTOL TAF** (second pane, header "KTOL TAF"), colored by category. There is no TAF for 1G0.
  - WPC 12-hour prog chart.
  - Central Great Lakes radar loop.
  - Local and Zulu clock.
- **Layouts:**
  - 1400 px and wider: 3 columns (1G0 AWOS over KTOL TAF, then the prog chart, then radar). Checked at 1920×1080, 2560×1440, and 3840×2160 with nothing scrolling; a 1280×720 screen uses the 2×2 layout and the 1G0 pane scrolls. The text column is 1.25× the width of each image column; the two images get equal width with no cropping or stretching.
  - iPad landscape: 2×2.
  - iPad portrait: METAR | TAF over the charts, scrollable.
  - Phone: single column.
- **Text size:** the raw METAR and the TAF always use the same size, scaled with viewport width: about 34 px on a 1920-wide display (`clamp(22px, 1.75vw, 36px)`), 20 px on an iPad in landscape, 16 px on a phone. Decoded METAR fields are one step smaller (about 27 px at 1920).
- **Row heights (1400 px and wider):** the 1G0 AWOS row sizes to its content up to 58 vh and the TAF row takes the rest (`grid-template-rows: fit-content(58vh) minmax(0,1fr)`). A typical 3-line METAR and a 7-period TAF both fit at 1080p without scrolling; an unusually long METAR borrows height from the TAF, which then scrolls. Panes scroll instead of clipping.
- **Images:** positioned absolutely inside their panes so Safari can't overflow the grid. Grid tracks use a minimum of 0.

## 9b. 1G0 Weather Station (full screen, v1.64)

- Opened by the dimmed compass icon to the right of the briefing view icon. Closes with ×, Escape, or the icon. The icon goes to full brightness while the view is open.
- Top warning, verbatim, as in the briefing view. Title "1G0 Weather Station", local and Zulu clock.
- **Header weather (v1.67):** the title bar follows the main header (§8): the same background, white text, and the same rain, snow, and lightning animation, all from the KTOL METAR. Its animation (`makeHeaderFx` on `#stationHead`) is made the first time the view opens and runs only while the view is open; the main header's animation is unchanged.
- **Who it's for (owner, v1.64):** computers, classroom displays (1920×1080, 2560×1440, 4K), tablets, and phones.
- **Data:** the same 1G0 AWOS report as the card (`awosShown`). It adds no requests. It re-renders when the AWOS refreshes, when the recording's play state changes, and every 30 s for the report age.
- **Wind pane** (header "Wind" / "Magnetic"):
  - Wind in large numbers above the dial, as broadcast: e.g. `240° MAG 16 KT G24 KT`, `VRB 4 KT`, `CALM`, or `—` when the transcript didn't decode. A broadcast "variable between" range shows under the numbers ("Varying 210°–270° magnetic").
  - **Dial, magnetic north up (owner, v1.64):** ticks every 10°, numerals N 3 6 E 12 15 S 21 24 W 30 33. A blue pointer on the ring at the broadcast (magnetic) direction; the variable range as a band on the ring. No pointer for calm, variable, missing, or undecoded wind.
  - The card's runway drawing (FAA footprints, or headings if the footprints are unavailable) sits inside the dial, turned 7° clockwise (`STN_ROT = -AWOS_MAG_VAR`) so it lines up with magnetic north, at 85% of its size so the labels have room. So 10/28 (true 090.8°) draws at about 098°, and 18/36 (true 179.4°) at about 186°. The center arrow and the green pill on the favored end are the card's; the favored end is picked from the true wind against the true runway headings, so it matches the card. Runway numbers only: no Headwind/Tailwind or XW labels, each number just beyond its own runway end, no leader lines (owner, v1.64).
  - Caption: "FAA runway footprints · magnetic north up" (or "Runway headings (FAA footprints unavailable) · magnetic north up").
  - Stale (older than 75 min): the numbers and dial dim and the stale warning shows under the numbers.
  - Old (3 hours or more, owner, v2.2): as on the 1G0 card, the numbers and dial are grayed (`.rpt-old`), and the AWOS pane shows "No new report in over 3 hours", a gray category badge, and a grayed METAR-style line, decoded fields and transcript. The notice, attribution, ATIS Relay's warnings and Play AWOS Recording are not grayed.
- **1G0 AWOS pane** (header "1G0 AWOS" with report time and age): category badge, NWS alert badges, "Transcribed from AWOS — may contain errors", the METAR-style line, decoded fields, ATIS Relay's warnings, refresh error, stale warning, other ATIS Relay messages, and the transcript with Play AWOS Recording (same button and state as the card; nothing plays until it's pressed).
- **Footer** (never scrolls away): "⚠️ Unofficial. Not for operational use. Confirm on frequency." and "Data: ATIS Relay · Station: last report HHMMZ" with the age pip, the status unless it is "ready", and "Marked official by ATIS Relay" only if the reply says so.
- **Layouts:**
  - Landscape 900 px and wider: wind pane and AWOS pane side by side (1.15 : 1); the dial fills the rest of the pane height. Checked at 1366×768, 1920×1080, 2560×1440, 3840×2160 with nothing scrolling.
  - Portrait (any width) or under 900 px: one scrolling column, wind first, square dial up to 68 vh. Checked at 820×1180 (iPad) and 390×844 (phone).
- The SVG is positioned absolutely inside a sized box (Safari). Pull-to-refresh is blocked inside the view.

## 9a. Airport lookup (modal)

- A text box (placeholder `LocID`, shown in mixed case, sized to fit it; 4 characters max) and a Go button in the header. Go or Enter opens a centered modal (max 780 px) with the station's current weather. Below 700 px the box is replaced by a magnifier icon that opens the same modal with the box focused and a prompt to enter an identifier.
- Top warning, verbatim: "⚠️ This information is for situational awareness only. It must not be used for official flight planning. Always obtain a proper weather briefing through approved sources."
- The modal header shows the identifier, the station name from AWC when available, and repeats the text box and Go button so another airport can be checked without closing.
- **Identifier handling (`normalizeIcao`):** trimmed, upper-cased, non-alphanumerics removed. A three-letter alphabetic ID gets a `K` prefix (TOL → KTOL). Anything else is sent as typed (CYYZ, EGLL, 1G0).
- **Content:** METAR (category badge, raw text, decoded fields including density altitude — the same `metarDetailHtml` block the briefing view uses, with the observation time and age), then the TAF colored by category with its issue time. Missing data shows "No METAR found for XXXX." / "No TAF issued for XXXX."; an unreachable AWC shows "Could not reach Aviation Weather Center. Try again in a moment."
- **Fetching:** only when Go is pressed, through the existing `/awc/metar/` and `/awc/taf/` proxies (`wxFetch`). Nothing is polled; the 16-airport refresh cycle is unaffected. A newer lookup supersedes a slower earlier one, and so does closing the box or opening it empty (v2.2). AWC's "204 No Content" (an unknown ID) is read as "no data", so "No METAR found" shows at once (v2.2).
- Closes with ×, Escape, or a click on the backdrop; closing clears both boxes so the `LocID` placeholder shows again. Pull-to-refresh is blocked inside it.
- Text size: raw METAR/TAF `clamp(14px, 1.1vw, 22px)`, decoded fields `clamp(13px, 1vw, 19px)`.

## 10. ADS-B tab

- **ADS-B (phones and tablets):** an airplanes.live iframe that loads automatically when it scrolls into view. All Traffic and BGSU Fleet toggles. BGSU Fleet (`filterCallSign=BG`) is the default.
- **ADS-B (desktop, v1.50):** the Region column's last card, "Live ADS-B Traffic", has one tile, "BGSU Fleet live map (≤ 10,000 ft)" (airplane icon; Cmd/Ctrl/Shift-click opens airplanes.live in a new tab). It opens the media modal titled "Live ADS-B Traffic (≤ 10,000 ft)" on the BGSU fleet, with All Traffic / BGSU Fleet buttons, "Open full map", a maximize button that fills the whole window (it becomes Restore), and ×; footer with the airplanes.live source line. The map loads only when the modal opens and is removed when it closes; the embedded bottom panel is hidden and never loads on desktop.

## 11. Refresh timing

| Item | Interval |
|---|---|
| METAR, TAF, PIREP, SIGMET, G-AIRMET | 2 min, plus one retry 8 s after an empty or failed METAR or TAF response. AWC's "204 No Content" is an empty list (v2.2: no PIREPs clears the old ones, with no fallback requests). An empty TAF reply keeps the last TAFs (v2.2). A cycle given up on after 60 s can't change anything when it finishes late (v2.2) |
| Radar, prog, and SPC images | 5 min, with a cache-buster per time slot (v2.3, `chartBust`): radar changes slot every 5 min, the prog and SPC charts every 15 min (the servers' own `max-age=900`), so an image asked for twice in one slot comes from the browser cache, and the Briefing View's radar is the same download as the main page's |
| TFR check | 5 min |
| Version check | 5 min |
| Airport lookup | on demand only (Go / Enter) |
| D-ATIS (KDTW, KCLE, KCMH, KIND) | per airport, only while its panel is open: on open, then every 10 min; Refresh button at most once per 5 min (function serves one cached copy per 5-min bucket) |
| 1G0 AWOS | with each 2-min weather refresh (at most once a minute), but after a good reply not again until the next 5-min bucket (v2.3: the function has nothing newer before then); after a failure, on the next cycle as before |
| KTOL ATIS (transcribed, v2.0) | the same, with its 10-min bucket (v2.3) |
| FAA runway footprints | once per page load, served from a 56-day localStorage cache. Since v2.3 a saved copy is used at once even past its date until a refetch works, a refetch where some airports fail keeps their old footprints, and such a partial result is retried in a day instead of 56 days |
| NWS alerts | 15 min |
| Winds aloft (Open-Meteo) | 60 min |
| BG high/low (Open-Meteo) | 60 min, and again at 00:01 Bowling Green time so the new day shows at once (v1.66; `msToBGMidnight`, which also lands on 00:01 on daylight-saving nights) |
| Stale data check | 1 min |
| Clocks | 1 s |

- **Pull-to-refresh** (touch): pulling 75 px or more reloads the page. Short pulls, `touchcancel`, and drags inside modals, maps, iframes, or scrolled areas reset without reloading.
- **Refresh button:** triggers a data refresh. Its icon spins while the refresh runs and for at least 1 second (`REFRESH_SPIN_MIN_MS`, v1.69), so a press is always visible even when the data comes back from cache in milliseconds.
- **Refresh presses (v2.3):** pressing Refresh again within a minute repeats only the weather (which coalesces anyway); the NWS alerts, TFRs, winds aloft and BG forecast run at most once a minute (`startedRecently`). Re-renders that produce the same HTML don't rewrite the cards or the Region column (`setHTMLPreservingDetails`), so a tap or a text selection isn't lost mid-rebuild.
- **Catching up (v1.51):** a full refresh (the same as the Refresh button) runs when the computer wakes from sleep (the page notices a gap of more than 90 s between its 15-s ticks), when a page is restored from the back/forward cache, when the network comes back, and when the stale check finds our copy out of date. Showing the tab or focusing the window refreshes only what is out of date (weather older than 60 s; winds aloft older than an hour or past its valid time). Resume refreshes are at most one per 30 s; since v2.3 a wake-from-sleep full refresh is held back only by another full one, so the visibility or focus event that fires first can't swallow it. A fetch cycle that has run for over 60 s (e.g. a request stalled during sleep) is abandoned and a new one starts (since v2.2 the abandoned cycle's late replies, outage banner, status line and retry are ignored); every AWC request's timeout stays armed until its body is read.
- **Load order (v1.45):** the five AWC requests start together and each product is shown as soon as it arrives (`renderSoon` coalesces renders), so airport cards appear when the METARs land instead of waiting for the slowest product; the status line and outage logic run once all five settle. Charts (radar, prog, SPC images) and Special Use Airspace start at page load, not after the weather data.

## 12. Display rules

- Light and dark modes. Use defined CSS variables only. A missing `--card` variable once made the alert modal transparent.
- On screens 1400 px and wider, airport cards use larger type (15 px raw text, 17 px names).
- HTML escaping uses a string regex, not DOM elements.

## 13. Acceptance checks before every deploy

1. No console errors on load. Test on a deploy preview first (open a pull request against `main`; a Netlify draft URL also works).
2. METARs and TAFs appear within a few seconds. Every airport card renders, even during an outage.
3. Bump the version in both `CURRENT_VERSION` and `version.txt`.
4. Check the layout at phone, iPad portrait, iPad landscape, desktop, and 1920×1080.
5. Check that remark text (for example `TSNO`, `LTG DSNT`, `FZRANO`) doesn't trigger a weather effect.
6. All functions stay at the top level. A missing `}` once nested every fetch function inside `renderRegional()` and broke the whole app.
7. Any element the script touches at load time (top-level `addEventListener`) must appear in the HTML before the `<script>`. The modals come after it; wire them with inline `on…` attributes or inside functions. A top-level listener on the lookup modal once threw at load and froze the whole page on "Loading data…" (caught on the v1.32 draft; now a static check).

## 14. Open questions

See `BACKLOG.md`.
