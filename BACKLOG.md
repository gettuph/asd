# Backlog: Aviation Situation Dashboard

Ideas and open items that are not yet built. Nothing here should be built until the owner approves it. When an item ships, remove it here and update `SPEC.md`.

## Approved, not yet built

Items the owner has said yes to that aren't built yet. Move an item here when it's approved; remove it when it ships.

- **Link Netlify to GitHub (`gettuph/asd`) for automatic deploys (approved 2026-11-27).** Connect Netlify (`aert2800wx`) directly to `gettuph/asd` (`main`) so pushing to GitHub publishes `site/` and `netlify/functions/` automatically without needing `scripts/deploy.py` or a separate Netlify API token for AI tools. Settings in Netlify (Site configuration → Build & deploy → Link repository): Publish directory `site`, Functions directory `netlify/functions`, Build command blank. Optional: add an ignore-builds rule so doc-only commits don't trigger a deploy. After linking, update `AGENTS.md` and `README.md` to reflect the Git-driven deploy workflow (run `npm test`, push to `main` or a preview branch, verify live `version.txt`).

## Needs a decision

Nothing right now.

## Fixes and cleanup

- **NWS alerts in one call.** Alerts currently make one call per airport (17 calls every 15 min, including 1G0). A single area or zone query would be cheaper, but matching alerts to airports by zone geometry is fragile. Only worth doing if NWS rate limits become a problem.

## Waiting on outside changes

- **1G0 station status from ATIS Relay (owner, 2026-12-01; not approved to build).** Show the real status of the owner's 1G0 station at the bottom of the 1G0 card, e.g. "Station: Listening · heartbeat 1 min ago". Today nothing in the API reports it: the status (Listening, Uploading, Waiting for setup, Needs attention, Stopped) and last upload time appear only in the host app on the Pi (https://github.com/torrey-systems/atis-relay-host), and the station's heartbeat (`POST /api/pi/{airport}/heartbeat`, sent with the station's upload token) can't be read back; https://atisrelay.com/api_docs lists no station, heartbeat, or last-upload endpoint. **Next step (owner):** ask Ford Davis (ATIS Relay) whether hosts could get a read endpoint or fields in the `atis_relay_airport` reply, such as the station's last heartbeat time, its app status, and its last upload time, and how often the station uploads (the README says only that it sends "unique clips"; the timing isn't documented). Not sent yet. When he adds it: retest with the owner's API key, then propose the card change (wording, placement, version) before building. The dashboard would read it through `netlify/functions/awos.js` with the API key, never the station's upload token.
- **1G0 station antenna (expected mid-December 2026).** The DPD Productions VHF Air Blade indoor antenna (https://dpdproductions.com/collections/aviation-base-mobile-antennas/products/vhf-air-blade-indoor-antenna) is on order for the owner's 1G0 receiver (Raspberry Pi 5, ATIS Relay host software v0.2.2, Tuner gain auto; the station's upload token is a secret and never goes in the repo, chat, or docs). When it arrives: install it, run the audio Test in the app, and check that the 1G0 card keeps decoding (transcripts that don't read cleanly show as received only). To force an upload, restart the recorder (`sudo systemctl restart atis-relay`, or Stop then Start in the app). Questions the owner is holding for ATIS Relay (not sent): whether community reports can always carry a report time (the card falls back to a spoken "HHMM Z" only if `transcript_valid_at` is missing). `atis_relay_dial` still returns 404 for 1G0; the card doesn't need it while the station runs. The public page https://atisrelay.com/airports/1G0 is for people to compare by eye; the dashboard and AI tools must not read its HTML (Terms §5).

- **Runway-closure NOTAMs (approved 2026-12-01; waiting on FAA access).** This replaces the old per-airport NOTAM links idea. The owner emailed NOTAMS@faa.gov on 2026-12-01 to ask for NMS-API access. That's the FAA's free NOTAM feed, and access is by request only (https://nms.aim.faa.gov/). FAA NOTAM Search can't be used: its search endpoint returned 403 to a server request, and it shows all NOTAMs anyway. The older FAA NOTAM API (external-api.faa.gov) is on the system being retired, so don't build on it. Owner's decisions:
  - Cover all 17 airports.
  - Show only runway-closure NOTAMs, including partial closures (e.g. "CLSD TO LANDING", "CLSD EXC TAX"); drop everything else.
  - Show a closure if it's in effect now or starts within the next 6 hours.
  - On each airport card, list the closed runway(s) and times, with the NOTAM text.
  - Mark the closure on the runway sketch.

  **When the FAA replies:** the owner enters the credentials through the secure credential form (never in chat or the repo) and they go in a Netlify environment variable. Read them only in a new Netlify function. Keep requests under 100 an hour (17 airports every 15 minutes is 68), cache about 15 minutes, and keep no archive. Follow whatever terms the FAA sends. Before building, propose the exact card wording, the sketch marking (how a closed or partly closed runway looks), and the version. The FAA plans to switch NOTAMs to the ICAO format around late 2027 or early 2028, so the closure filter will need a recheck then.

## Testing (next layer, not built)

- **Browser tests with Playwright** against saved AWC fixtures: no console errors, 17 cards (the 1G0 AWOS card plus 16 METAR cards), outage banner behaviour, open `<details>` surviving re-render, briefing view with no pane overlaps or scrolling at 1920×1080 / 2560×1440 / 3840×2160 (computers and classroom TVs only since v1.59), no CAVU iframe anywhere (it is a link since v1.42), disclaimers present.
- **Production smoke check** (run on command): live `version.txt` matches served `CURRENT_VERSION`; each `_redirects` proxy returns JSON; KTOL METAR present.

## Shelved ideas

Nothing right now.

## Ideas offered but not chosen

Nothing right now.
