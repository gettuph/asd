# Backlog: Aviation Situation Dashboard

Ideas and open items that are not yet built. Nothing here should be built until the owner approves it. When an item ships, remove it here and update `SPEC.md`.

## Approved, not yet built

Items the owner has said yes to that aren't built yet. Move an item here when it's approved; remove it when it ships.

- **Link Netlify to GitHub (`gettuph/asd`) for automatic deploys (approved 2026-11-27).** Connect Netlify (`aert2800wx`) directly to `gettuph/asd` (`main`) so pushing to GitHub publishes `site/` and `netlify/functions/` automatically without needing `scripts/deploy.py` or a separate Netlify API token for AI tools. Settings in Netlify (Site configuration → Build & deploy → Link repository): Publish directory `site`, Functions directory `netlify/functions`, Build command blank. Optional: add an ignore-builds rule so doc-only commits don't trigger a deploy. After linking, update `AGENTS.md` and `README.md` to reflect the Git-driven deploy workflow (run `npm test`, push to `main` or a preview branch, verify live `version.txt`).

## Needs a decision

- **Runway sketch fallback shows the opposite runway numbers (found 2026-12-01 while building v1.52; not fixed).** When the FAA footprints can't be loaded and nothing is cached, `sketchModel` draws from the `RUNWAYS` heading table and labels each end with the wrong designator: the end drawn in the direction of `le_hdg` is labelled `le` (e.g. "18" at the south end of 18/36) but carries the components for `he_hdg`, so the numbers are swapped while the headwind/crosswind values and the pill position are right for that physical end. Example, 1G0 with wind 143° true at 5 kt: the north end (the runway 18 threshold) shows "36 · Headwind 4 kt" with the pill, and the south end shows "18 · Tailwind 4 kt". The normal path (FAA footprints, caption "FAA runway footprints") is correct. Proposed fix: swap the names in the fallback (`name: r.he` at `a`, `name: r.le` at `b`) and add a test that compares fallback labels with the footprint labels for every airport. Would ship as the next version.

## Fixes and cleanup

- **NWS alerts in one call.** Alerts currently make one call per airport (17 calls every 15 min, including 1G0). A single area or zone query would be cheaper, but matching alerts to airports by zone geometry is fragile. Only worth doing if NWS rate limits become a problem.

## Waiting on outside changes

- **1G0 station antenna (expected mid-December 2026).** The DPD Productions VHF Air Blade indoor antenna (https://dpdproductions.com/collections/aviation-base-mobile-antennas/products/vhf-air-blade-indoor-antenna) is on order for the owner's 1G0 receiver (Raspberry Pi 5, ATIS Relay host software v0.2.2, Tuner gain auto; the station's upload token is a secret and never goes in the repo, chat, or docs). When it arrives: install it, run the audio Test in the app, and check that the 1G0 card keeps decoding (transcripts that don't read cleanly show as received only). To force an upload, restart the recorder (`sudo systemctl restart atis-relay`, or Stop then Start in the app). Questions the owner is holding for ATIS Relay (not sent): whether community reports can always carry a report time (the card falls back to a spoken "HHMM Z" only if `transcript_valid_at` is missing). `atis_relay_dial` still returns 404 for 1G0; the card doesn't need it while the station runs. The public page https://atisrelay.com/airports/1G0 is for people to compare by eye; the dashboard and AI tools must not read its HTML (Terms §5).

- **Per-airport NOTAM links.** These were removed because FAA NOTAM Search can't link directly to an airport. Revisit when the FAA's NOTAM system supports it (expected after the October update).

## Testing (next layer, not built)

- **Browser tests with Playwright** against saved AWC fixtures: no console errors, 17 cards (the 1G0 AWOS card plus 16 METAR cards), outage banner behaviour, open `<details>` surviving re-render, briefing view with no pane overlaps at 390×844 / 820×1180 / 1180×820 / 1920×1080, no CAVU iframe anywhere (it is a link since v1.42), disclaimers present.
- **Production smoke check** (run on command): live `version.txt` matches served `CURRENT_VERSION`; each `_redirects` proxy returns JSON; KTOL METAR present.

## Shelved ideas

Nothing right now.

## Ideas offered but not chosen

Nothing right now.
