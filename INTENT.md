# Intent: Aviation Situation Dashboard (ASD)

## What this is

The Aviation Situation Dashboard is a one-page web app that shows current aviation weather around Bowling Green, Ohio (1G0). It was built for BGSU aviation students and faculty, starting with AERT 2800 (Part 141 instrument ground school). It is used in two ways:

- On phones, tablets, and laptops, so students can check conditions before flying or class.
- On classroom projectors and large screens, so the instructor can discuss current weather with the room.

Live site: https://aert2800wx.netlify.app

## What it is not

The dashboard is for instruction and situational awareness only. It is not an official weather briefing and must not be used for flight planning. This warning appears in the app and must stay there.

## Who it serves

- Students learning to read METARs, TAFs, charts, PIREPs, advisories, and TFRs.
- The instructor (Micah Maziar), who presents it in class and owns every product decision.
- BGSU flight operations users who want a quick look at local conditions and the BGSU fleet on ADS-B.

## Guiding principles

These came out of the decisions made while building the app. When a new request is unclear, follow these.

1. **Accuracy over cleverness.** If a feature can show wrong information, remove it or make it safer. Examples:
   - The "Classroom tips" callouts were removed for good. The owner said there was too much liability if they were ever wrong.
   - The "Currently VFR/MVFR/IFR" summary was removed after it showed "clear skies" with a scattered layer.
   - Per-airport NOTAM links were removed because the FAA site could not deep-link to an airport.
   - SUA "May be active" status text was removed. The disclaimer at the top is enough.
2. **Use authoritative sources and show them as issued.** TFR polygons come straight from the FAA. Raw METAR, TAF, and NOTAM text is shown exactly as published.
3. **Tell users when the data is old or missing.** Never hide an airport or quietly show stale data. Keep the last good data, mark it as stale, and point users to aviationweather.gov.
4. **Fast and reliable on a classroom network.** Weather data loads first. Same-origin Netlify proxies are preferred over free third-party CORS proxies. Retry slow or empty responses.
5. **Plain, readable, not distracting.** Use plain-language decoding ("Broken ceiling at 3000 ft"). Large text on big screens. Animations stay subtle. The sky flash was rejected because it was distracting.
6. **Classroom controls stay out of the way.** The fullscreen and briefing-view buttons are dimmed so regular users aren't confused by them.
7. **Nothing plays on its own.** The ATC pre-duty briefing video is a link in the Region tab, not an embedded panel (owner decision, v1.42); since v1.49 the link opens it in a modal, which loads the video only after the click and removes it on close.
8. **Easy to roll back.** Big visual features, such as the weather-themed header, should be self-contained so they can be reverted in one deploy.

## Decisions to keep

| Decision | Reason |
|---|---|
| Single `index.html`, no build step | Simple to deploy and easy to review |
| Served files in `site/`, docs and tooling at the repo root | Keeps the publish directory clean; the deploy only ever uploads `site/` |
| Runway winds as a north-up sketch of the real layout, not a table | Students see the wind against the actual runways; the numbers stay on each runway end |
| D-ATIS through ATIS Relay, behind our own Netlify Function | The key must stay server-side, and a shared CDN cache limits upstream requests |
| D-ATIS updates every 10 min while open; Refresh at most once per 5 min, enforced by the function | Owner chose 10 min (D-ATIS rarely changes faster); the 5-minute time bucket keeps ATIS Relay requests low even with repeated Refresh presses |
| D-ATIS warnings: ATIS Relay's notice alone in the yellow bar; "NOT FOR OPERATIONAL USE" in the footer next to "Digital ATIS from FAA SWIM" | Both are required by the ATIS Relay API terms; owner didn't want the bar to say it twice (v1.41) |
| ATIS Relay data is used for classroom teaching only, under ATIS Relay's terms | ATIS Relay's personal plan doesn't cover school displays by default; the owner asked for educational permission and confirmed on 2026-11-16 that the founder's 2026-11-14 reply grants it. Attribution, the "Unofficial. Not for operational use. Confirm on frequency." notice, and the other API terms still apply |
| 1G0 AWOS card from the owner's receive-only station via ATIS Relay, first in the ≤ 35 mi tab (v1.52) | 1G0 is the field the class flies from, and its AWOS isn't on the FAA network, so there is no METAR. The station uploads each broadcast; ATIS Relay transcribes it. Owner chose first place, a Play recording button, and the same 75-minute stale cutoff as METARs |
| 1G0 transcript shown as received; decoded only when every field reads cleanly, labelled "Transcribed from AWOS — may contain errors" | Speech-to-text can mishear; the owner wanted it to look like the other cards but never to present a guess as data (owner's wording for the label) |
| 1G0 card (v1.53): ATIS Relay's warnings moved out of the transcript to a line above it, next to the Play recording button; station name shown as "1G0 AWOS" | Owner's request. The warnings stay visible (ATIS Relay terms); only their place changes |
| 1G0 card (v1.54): METAR-style line and decoded fields at the top, then warnings, Play recording, and transcript | Owner's request, so the card reads like the METAR cards |
| 1G0 card (v1.55): "Play AWOS Recording" button at the top left inside the transcript frame; label is just "Transcribed from AWOS — may contain errors" | Owner's request. The decoded wind still says "magnetic" |
| 1G0 station line at the bottom of the card, inferred from report times; "may be offline" after 75 minutes (v1.56) | Owner's choice of option 1. Option 2 (a real station status from ATIS Relay) was dropped by the owner on 2026-12-01. 75 minutes matches the stale cutoff, and the station's upload gaps of about 25 minutes are normal, so a shorter cutoff would raise false alarms |
| 1G0 card (v1.57): ATIS Relay notice and "Data: ATIS Relay · Status" line inside the transcript frame, under the transcript | Owner's request. They stay next to the ATIS Relay data, as the API terms require |
| 1G0 card (v1.58): "Status: ready" hidden; the station line replaces it, with an age pip (green 0–30, yellow 31–74, red 75+ min) instead of "(N min ago)" | Owner's request. "ready" is the normal state and ATIS Relay doesn't define it; any other status (e.g. "na") is still shown, because ATIS Relay's terms forbid hiding signs that data is unavailable |
| Briefing view (v1.59): 1G0 AWOS in the first pane in place of the KTOL METAR, KTOL TAF kept in the second; built for computers and the classroom's large widescreen TVs only | Owner's choice. Putting KTOL METAR+TAF and 1G0 together in the left column didn't fit at classroom text size at 1080p; iPad and phone versions of the briefing view aren't needed |
| Briefing view (v1.60): titled just "Briefing View", with no airport names in the title | Owner's request. The panes already name their airports |
| 1G0 decoder (v1.61): FEW/SCT/BKN/OVC read the same as the spelled-out words, and a cloud height may follow the visibility | ATIS Relay sometimes writes the METAR abbreviation ("11 thousand, SCT"). Each is an exact match, so this doesn't break the rule against guessing; a stray number after the visibility ("visibility 1 5") is still refused |
| 1G0 card (v1.62): green emoji-style play icon in front of "Play AWOS Recording", a green pause icon while it plays; drawn as inline SVG, not a real emoji | Owner's request. Real play/pause emoji are blue or gray on most systems and look different on each TV and browser |
| Git-driven deploys (2026-12-01): a push to `main` publishes, with `npm test` as Netlify's build command; docs-only and tests-only pushes are skipped | Owner's choice. Publishing no longer depends on an AI tool holding a Netlify token, and a failing test can't reach the classroom: the last good version stays live. Replaces "deploy first, then commit" |
| 1G0 Weather Station view (v1.64): opened from a dimmed header button next to the briefing view button, nothing else | Owner's choice. No #1g0 link |
| Station dial magnetic north up; runway drawing turned 7° to match; favored end still picked from true wind and true headings | Owner's choice. The pointer sits on the number the AWOS broadcasts; runways drawn from FAA true footprints, so 18/36 shows at about 186° magnetic |
| Station wind as large numbers above the dial, not a speed gauge | Owner's choice. The runway drawing fills the dial center, so the numbers go above it |
| Station dial shows runway numbers only, each at its runway end with no leader lines, and no wind components; favored end in green | Owner's choice after seeing the preview |
| Station view for computers, classroom displays, tablets, and phones | Owner's choice. Side by side on wide landscape screens, one scrolling column in portrait or under 900 px |
| Station view keeps Play AWOS Recording; ATIS Relay notice and attribution in a footer that never scrolls away | Owner's choice for the button (no autoplay); the footer meets AGENTS rule 13 |
| 1G0 METAR-style line (v1.63): no "AUTO" | Owner's catch. The transcript never says it, and the card adds nothing the broadcast didn't say |
| 1G0 sensor outages (v1.65) shown as METAR remark codes (`TSNO`, `FZRANO`, `PNO`, `PWINO`) | Owner chose this over dropping them. The decoder had read "thunderstorm information not available" as a thunderstorm; the codes are how a real METAR reports an outage, and the broadcast actually says it |
| Sky line names the ceiling above a few or scattered layer (v1.66) | Owner's request. "Few at 2900 ft" alone hid an overcast at 25,000 ft; for an instrument class the ceiling is the number that matters |
| 1G0 Weather Station header shows the main header's weather (v1.67): same background, rain, snow, and lightning, from KTOL | Owner's request ("like the main page's header does"). It mirrors the main header rather than reading 1G0's transcript, so the two headers never disagree and the KTOL-only header rule (§8) still holds |
| 1G0 transcript that ends after the dew point decodes with the altimeter missing (v1.70) | Owner chose option B. Clips or transcriptions sometimes stop before the altimeter; the ceiling and visibility matter most in class, and nothing is guessed: the altimeter shows as missing |
| Reports 3 h or older grayed out, with a gray category badge and "No new report in over 3 hours" (v1.71); the header drops KTOL's weather at the same age; 1G0 included | Owner's request after KFDY's ASOS stopped reporting for days: a bright VFR badge and full-color report looked current. Gray says "old" from across the room; the ATIS Relay notice and attribution stay full strength. The NOTAM out-of-service cross-reference is on hold (BACKLOG) |
| 1G0 decoder (v1.73): "SKC below 12000" reads as clear below 12000 (`CLR`) | Owner approved. ATIS Relay wrote it that way at 2351Z on 2026-12-22 and the whole report fell back to the transcript. Exact match only, like v1.61; `CLR`, not `SKC`, because an automated station reports clear below 12,000 ft |
| KTOL ATIS from the owner's Toledo station (v2.0): collapsible panel on the KTOL card, checked every 10 minutes, "first seen" time, "may contain errors" label, Play ATIS Recording like 1G0 | Owner's choices on 2026-12-23. ATIS Relay sends no report time for community uploads, so the page shows when it first saw each transcript. Transcript shown as received, never decoded (KTOL has a METAR). Status always shown, including "ready" (AGENTS rule 13; only the 1G0 card has the owner's exception). A 10-minute bucket keeps KTOL to about 144 requests a day |
| v2.1 code-review fixes for ATIS Relay's terms: newest reply's warnings shown with a kept report; D-ATIS dropped after 24 h; `official` shown on D-ATIS; a 429 anywhere pauses the whole function; Retry-After dates honoured | Owner approved the code review (2026-12-24) and asked for every item, shipped as v2.1 (terms), v2.2 (bugs), v2.3 (efficiency). AGENTS rule 13 says never hide warnings or `official`, cache ≤ 24 h, and wait at least Retry-After; the old code missed each in one place |
| v2.2: remarks are never weather, for lightning and the header background too | Owner's decision on 2026-12-24 when the review found AGENTS rule 3 and the lightning-from-remarks behavior in conflict. "LTG DSNT" no longer starts bolts |
| v2.2: the 1G0 Weather Station view grays a 3-hour-old report like the card | Owner approved in the code review: the view is for the classroom TV, where "gray says old from across the room" matters most |
| v2.2: an airport missing from a METAR reply keeps its last report (up to 24 h) instead of losing its card | AGENTS rule 4 (never hide an airport); its age, stale warning and gray-out tell the room how old it is |
| v2.3: chart images cached per time slot (radar 5 min, prog/SPC 15 min) instead of a new URL every refresh | About 22 MB an hour per screen (46 MB with the Briefing View) were mostly identical files; the 5-minute refresh is kept |
| v2.3: identical re-renders skipped; 1G0/KTOL asked once per bucket; Refresh repeats limited to once a minute; header animation paused under full-screen views and capped at 30 fps | Owner approved the code review's efficiency items. Nothing the class sees changes, except fewer lost taps and the same rain speed on every screen |
| 1G0 wind shown magnetic; converted to true (7° W) only for the runway sketch | AWOS voice winds are magnetic, METARs and the sketch are true; showing the broadcast number matches what pilots hear on 120.725 |
| Runway geometry from the FAA footprint layer, runways only | Taxiways and aprons add clutter without helping the wind picture; FAA data beats a hand-kept heading table (it caught two wrong headings and one wrong airport position) |
| Netlify `_redirects` reverse proxy for AWC, NWS, and FAA TFR data | Third-party CORS proxies caused 30-second loads and outages |
| Weather themes and animations read only the KTOL METAR body, before `RMK` | Remarks like `TSNO` and `LTG DSNT` caused false snow and thunderstorm triggers |
| TFR alerts cover active or scheduled TFRs within 75 nm of 1G0 | Owner's choice. Each TFR has its own modal, with no combined map |
| Winds aloft use only FWA, CLE, and CMH, at 9,000 ft and below | These were the closest FD stations (TOL, DET, and DTW are not in the FD product); kept the same after the switch to Open-Meteo |
| Winds aloft from Open-Meteo model data (v1.45) | AWC discontinued the FD winds/temps tables on 3 Nov 2026 (NAM retirement); owner chose Open-Meteo over removing the card. Labelled as model data, not an official forecast |
| Show each weather product as it arrives; charts, SUA at start; Leaflet on demand (v1.45) | A slow PIREP/TAF request held the airport cards back up to 13–23 s; cards now appear in about 0.6 s |
| ADS-B map loads automatically (no click-to-load) on phones and tablets | Owner's choice. Slow loads are an airplanes.live issue |
| Desktop ADS-B map in a maximizable modal, opened from the Region column (v1.50) | Owner's choice; phones and tablets unchanged. Desktop is detected as wide screen + mouse/trackpad so iPad landscape keeps its layout |
| Tablet (1024 px+, touch) ADS-B map at 3/4 width, centered | The map captures the mouse wheel; at full width there was nowhere left to scroll to the bottom of the page (owner, v1.43) |
| No service worker | Live data matters more than offline use. A version banner handles updates |

## Backlog

Shelved ideas and open items are in `BACKLOG.md`.

- **Regional radius is 150 nm.** PIREPs, SIGMETs, and G-AIRMETs all use 150 nm from 1G0 (owner decision, Nov 2026; an earlier 100 nm PIREP request is superseded).

- **Briefing view type is sized for the back of a classroom.** The raw METAR and TAF are always the same size and as large as the layout allows (owner request, Nov 2026, v1.29 and v1.31). When space is tight, prefer letting a pane scroll over shrinking the type.
