# Aviation Situation Dashboard (WxBrief)

Classroom aviation weather display for BGSU aviation instruction: METARs/TAFs, PIREPs, AIRMET/SIGMETs, winds aloft, NWS alerts, TFR warnings, radar, prog charts, and a full-screen briefing view.

**For instruction and situational awareness only. Not for official flight planning — obtain an approved weather briefing.**

Live site: https://aert2800wx.netlify.app

## Add to the Home Screen or Mac Dock
The site runs as its own app in a window without browser controls (`manifest.json` has `display: standalone`), with the same icon on the home screen and the Dock.

Home Screen:

- **iPad / iPhone, Safari:** open the site, tap Share (the square with the up arrow), then Add to Home Screen. Leave Open as Web App on if it's shown, keep or edit the name, and tap Add.
- **iPad / iPhone, Chrome:** open the site, tap Share in the address bar, then Add to Home Screen → Add.
- **Android, Chrome:** open the site, then ⋮ menu → Add to Home screen (or Install app) → Install.

Mac Dock:

- **Safari** (macOS Sonoma or later): open the site, then File → Add to Dock (or Share → Add to Dock), keep or edit the name, and click Add.
- **Chrome:** open the site, then ⋮ menu → Cast, Save, and Share → Install page as app (or the install icon in the address bar), and click Install. Chrome puts it in Applications; open it, then right-click its Dock icon → Options → Keep in Dock.

The in-app update banner still appears when a new version is released.

## Layout
- `site/` — everything Netlify serves (the publish directory)
  - `index.html` — the full app (single file)
  - `_redirects` — Netlify reverse-proxy rules for aviationweather.gov, api.weather.gov, and tfr.faa.gov
  - `version.txt` — current version; the app checks it to show an "update available" banner
  - `manifest.json`, `favicon.svg`, `favicon.ico`, `icon-*.png` — home-screen/PWA metadata and tab icon (`icon-72.png` / `icon-108.png` are the header logo)
- `netlify/functions/atis.js` — D-ATIS relay (holds the ATIS Relay key from the `ATIS_RELAY_KEY` environment variable; KDTW, KCLE, KCMH, KIND; one cached copy per airport per 5-minute bucket)
- `netlify/functions/awos.js` — 1G0 AWOS relay (same key; latest station transcript, one cached copy per 5-minute bucket, never dials; `?audio=` redirects to the current report's recording)
- `netlify.toml` — Netlify settings: publish `site/`, functions in `netlify/functions/`, `npm test` as the build command, skip deploys when nothing served changed
- `scripts/deploy.py` — backup deploy: uploads `site/` and `netlify/functions/` to Netlify with the file-digest API (`--draft` for a preview)
- `tests/`, `package.json` — static checks and unit tests (`tests/fixtures/` holds saved FAA runway footprints and sample ATIS Relay replies) (`npm test`, Node 20+, no dependencies). Run on demand and as Netlify's build command; nothing is scheduled. `tests/smoke.js` (`npm run smoke`) checks the live site on command; it needs the internet and isn't part of `npm test`. `tests/browser/` holds the Playwright browser tests (`npm run test:browser`, run on command; own `package.json`, one-time setup in `tests/README.md`).
- `AGENTS.md`, `INTENT.md`, `SPEC.md`, `BACKLOG.md` — project docs for contributors and AI agents

## Deploy
Static site, no build step. Netlify is linked to this repo: **a push to `main` deploys.** `netlify.toml` sets the publish directory (`site`), the functions directory (`netlify/functions`), and the build command (`npm test`). If a test fails, Netlify doesn't publish and the last good version stays live. Pushes that change nothing under `site/`, `netlify/`, or `netlify.toml` (docs or tests only) are skipped.

```sh
npm test                      # run locally first
git push origin main          # deploys
curl -s https://aert2800wx.netlify.app/version.txt
npm run smoke                 # optional: full live-site check (version, proxies, KTOL METAR)
```

For a preview, open a pull request against `main`; Netlify posts a deploy-preview link on it.

Backup, if Git deploys are down (then push the same commit to `main` so GitHub matches the site):

```sh
pplx credentials run custom-cred:<netlify-credential> -- python3 scripts/deploy.py --draft   # preview
pplx credentials run custom-cred:<netlify-credential> -- python3 scripts/deploy.py           # production
```

The Netlify token for the backup script comes from the credential store at run time; it is never stored in the repo. The ATIS Relay key lives only in Netlify (Site configuration → Environment variables → `ATIS_RELAY_KEY`, all contexts); rotate it there and on atisrelay.com together.

`_redirects` must keep the `?` before `:splat` on the AWC rules (for example `metar?:splat`); the app calls `/awc/metar/ids=...&format=json` and the proxy has to turn that path into a query string.
