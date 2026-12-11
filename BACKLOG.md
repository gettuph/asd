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

  **Follow-up on 2027-01-08 (owner, 2026-12-11):** if the FAA still hasn't replied, draft a short follow-up email for the owner to send to NOTAMS@faa.gov, referring to the 2026-12-01 request ("NMS-API access request: BGSU School of Aviation classroom weather display"). The original email said the dashboard would query "only active NOTAMs," but the owner also wants closures starting within the next 6 hours; raise that with the FAA when they reply.

  **When the FAA replies:** the owner enters the credentials through the secure credential form (never in chat or the repo) and they go in a Netlify environment variable. Read them only in a new Netlify function. Keep requests under 100 an hour (17 airports every 15 minutes is 68), cache about 15 minutes, and keep no archive. Follow whatever terms the FAA sends. Before building, propose the exact card wording, the sketch marking (how a closed or partly closed runway looks), and the version. The FAA plans to switch NOTAMs to the ICAO format around late 2027 or early 2028, so the closure filter will need a recheck then.

- **Weather-station outage NOTAM banner (owner's idea, 2026-12-11; on hold by the owner).** When a report is old, find the airport's service NOTAM saying the AWOS/ASOS is out of service (keyword SVC; "AWOS", "ASOS", "AUTOMATED WX BCST SYSTEM" or "WX OBS" with "U/S", "NOT AVBL" or "OUT OF SERVICE") and show the NOTAM number, its own wording, and its end time (keep "EST") on the card, including 1G0. Example: KFDY NOTAM 12/011 "SVC AUTOMATED WX BCST SYSTEM U/S" until 14 Dec 2100Z. It would reuse the runway-closure NOTAM function's replies (no extra calls), so it needs the same FAA NMS-API access. Its partner piece, graying out reports 3 h or older, shipped in v1.71; the banner would follow the same 3 h trigger unless the owner decides otherwise. The 2026-12-01 email to the FAA said the dashboard would show only runway closures, so mention this wider use when the FAA replies or in the 2027-01-08 follow-up. Propose the wording and version before building.

- **KTOL ATIS from the owner's station (owner, 2026-12-01; waiting on the station).** The owner is setting up a second ATIS Relay station to upload KTOL's ATIS broadcast; ATIS Relay transcribes it, as it does for 1G0. KTOL has no FAA D-ATIS, so it isn't in the D-ATIS panels today (`ALLOWED` in `netlify/functions/atis.js` and `ATIS_AIRPORTS` in `site/index.html`: KDTW, KCLE, KCMH, KIND). **When the owner says the station is uploading:** check the reply from `atis_relay_airport?icao=KTOL` with the API key (transcript, `transcript_valid_at`, letter, `call_status`, audio), then propose the change before building: where it shows on the KTOL card (an ATIS panel like the D-ATIS ones, or a transcript frame like the 1G0 card), whether it gets a Play recording button, the label (it's a transcription, not FAA D-ATIS), which function serves it, and the version. Keep the ATIS Relay checklist (AGENTS rule 13: attribution, the unofficial notice word for word, `official`/`call_status`/staleness shown, ≤ 24 h cache, no archive), and check that the added calls stay within the key's limits (30 a minute, 1,000 a day) together with 1G0's. The new station's upload token is a secret: never in the repo, chat, or docs. **Version (owner, 2026-12-04):** the release that puts KTOL's ATIS on the site is **v2.0**, not the next v1.xx, in every place the version lives (`CURRENT_VERSION`, `<title>`, the header, `site/version.txt`, SPEC, and the `ASD-BGSU/2.0` User-Agent in both functions). The static checks already accept `v2.0`.

## Shelved ideas

- **NWS alerts in one call (shelved 2026-12-01).** Alerts currently make one call per airport (17 calls every 15 min, including 1G0). A single area or zone query would be cheaper, but matching alerts to airports by zone geometry is fragile. Only worth doing if NWS rate limits become a problem. Shelved by the owner because NWS rate limits haven't been a problem; revisit only if they are.

## Ideas offered but not chosen

Nothing right now.
