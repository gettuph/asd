# Backlog: Aviation Situation Dashboard

Ideas and open items that are not yet built. Nothing here should be built until the owner approves it. When an item ships, remove it here and update `SPEC.md`.

## Approved, not yet built

Items the owner has said yes to that aren't built yet. Move an item here when it's approved; remove it when it ships.

Nothing right now.

## Needs a decision

Nothing right now.

## Fixes and cleanup

Nothing right now.

## Waiting on outside changes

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

- **NWS alerts in one call (shelved 2026-12-01).** Alerts currently make one call per airport (17 calls every 15 min, including 1G0). A single area or zone query would be cheaper, but matching alerts to airports by zone geometry is fragile. Only worth doing if NWS rate limits become a problem. Shelved by the owner because NWS rate limits haven't been a problem; revisit only if they are.

## Ideas offered but not chosen

Nothing right now.
