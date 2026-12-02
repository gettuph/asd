#!/usr/bin/env node
// Live-site check for the Aviation Situation Dashboard. Run on command only:
//   npm run smoke                      # checks https://aert2800wx.netlify.app
//   npm run smoke -- <url>             # checks another address, e.g. a deploy-preview link
// It needs the internet, so it is NOT part of `npm test` (Netlify's build must stay offline).
// Checks:
//   1. The live version.txt matches the CURRENT_VERSION and <title> the live page serves.
//      Also reports whether it matches site/version.txt in this checkout (a warning, not a failure).
//   2. Every proxy in site/_redirects answers with JSON (one sample request each, as the app makes them).
//   3. The KTOL METAR is present (and warns if it is 75 minutes old or more).
// Exit code 0 = every check passed (warnings allowed); 1 = at least one check failed.
'use strict';
const fs = require('fs');
const path = require('path');

const BASE = (process.argv[2] || 'https://aert2800wx.netlify.app').replace(/\/+$/, '');
const REPO = path.resolve(__dirname, '..');
const UA = 'ASD-BGSU smoke check (https://github.com/gettuph/asd)';
const TIMEOUT_MS = 20000;

let failed = 0, warned = 0;
const pass = msg => console.log(`PASS  ${msg}`);
const warn = msg => { warned++; console.log(`WARN  ${msg}`); };
const fail = msg => { failed++; console.log(`FAIL  ${msg}`); };

async function get(p, { retries = 1, bust = false } = {}) {
  // bust: add ?t= to skip caches (page and version.txt only; NWS answers 400 to unknown parameters)
  const url = BASE + p + (bust ? (p.includes('?') ? '&' : '?') + 't=' + Date.now() : '');
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      const text = await r.text();
      if (r.status >= 500 && i < retries) { await new Promise(res => setTimeout(res, 3000)); continue; }
      return { status: r.status, type: r.headers.get('content-type') || '', text };
    } catch (e) {
      if (i < retries) { await new Promise(res => setTimeout(res, 3000)); continue; }
      return { status: 0, type: '', text: '', error: e.name === 'TimeoutError' ? `no answer in ${TIMEOUT_MS / 1000} s` : e.message };
    }
  }
}
const what = r => r.error ? r.error : `HTTP ${r.status}`;

// 1. Version
async function checkVersion() {
  const [v, page] = await Promise.all([get('/version.txt', { bust: true }), get('/', { bust: true })]);
  if (v.status !== 200) return fail(`version.txt: ${what(v)}`);
  if (page.status !== 200) return fail(`live page: ${what(page)}`);
  const live = v.text.trim();
  const cur = (page.text.match(/const CURRENT_VERSION = "(v[\d.]+)"/) || [])[1];
  const title = (page.text.match(/<title>[^<]*?(v[\d.]+)<\/title>/) || [])[1];
  if (live === cur && live === title) pass(`version: version.txt, CURRENT_VERSION, and <title> all say ${live}`);
  else fail(`version mismatch: version.txt ${live || '(empty)'}, CURRENT_VERSION ${cur || '(not found)'}, <title> ${title || '(not found)'}`);
  let repo = '';
  try { repo = fs.readFileSync(path.join(REPO, 'site', 'version.txt'), 'utf8').trim(); } catch { /* no checkout */ }
  if (repo && repo !== live) warn(`this checkout's site/version.txt says ${repo}, the live site says ${live} (unreleased change, build still running, or a failed build)`);
  else if (repo) pass(`this checkout's site/version.txt matches (${repo})`);
}

// 2. Proxies: one sample request per rule in site/_redirects, the way the app calls them.
const SAMPLES = {
  '/awc/metar/': '/awc/metar/ids=KTOL&format=json',
  '/awc/taf/': '/awc/taf/ids=KTOL&format=json',
  '/awc/pirep/': '/awc/pirep/format=json&bbox=38,-87,43,-80&hours=3',
  '/awc/airsigmet/': '/awc/airsigmet/format=json',
  '/awc/gairmet/': '/awc/gairmet/format=json',
  '/nws/alerts/': '/nws/alerts/active?point=41.391,-83.630&status=actual',
  '/tfr/': '/tfr/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=TFR:V_TFR_LOC&outputFormat=application/json&maxFeatures=200',
};
async function checkProxies() {
  const rules = fs.readFileSync(path.join(REPO, 'site', '_redirects'), 'utf8')
    .split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => l.split(/\s+/)[0].replace(/\*$/, ''));
  const missing = rules.filter(r => !SAMPLES[r]);
  for (const r of missing) fail(`proxy ${r}*: no sample request in tests/smoke.js; add one`);
  let metar = null;
  await Promise.all(rules.filter(r => SAMPLES[r]).map(async rule => {
    const res = await get(SAMPLES[rule]);
    if (res.status === 204) return warn(`proxy ${rule}*: answered 204 (no data right now); the upstream is up but sent nothing`);
    if (res.status !== 200) return fail(`proxy ${rule}*: ${what(res)}`);
    let body;
    try { body = JSON.parse(res.text); } catch { return fail(`proxy ${rule}*: answered, but not JSON (${res.type || 'no content type'}): ${res.text.slice(0, 80).replace(/\s+/g, ' ')}`); }
    const n = Array.isArray(body) ? `${body.length} items` : Array.isArray(body.features) ? `${body.features.length} features` : 'JSON';
    pass(`proxy ${rule}*: JSON, ${n}`);
    if (rule === '/awc/metar/') metar = body;
  }));
  return metar;
}

// 3. KTOL METAR
function checkKtol(metar) {
  if (!metar) return fail('KTOL METAR: no METAR reply to check (see the /awc/metar/ result above)');
  const m = Array.isArray(metar) && metar.find(x => x && x.icaoId === 'KTOL' && x.rawOb);
  if (!m) return fail('KTOL METAR: the METAR reply has no KTOL report');
  const t = m.obsTime ? m.obsTime * 1000 : Date.parse(m.reportTime || '');
  const age = Number.isFinite(t) ? Math.round((Date.now() - t) / 60000) : null;
  if (age !== null && age >= 75) warn(`KTOL METAR is ${age} min old (75 min or more is stale): ${m.rawOb}`);
  else pass(`KTOL METAR present${age !== null ? ` (${age} min old)` : ''}: ${m.rawOb}`);
}

(async () => {
  console.log(`Live-site check: ${BASE}\n`);
  await checkVersion();
  const metar = await checkProxies();
  checkKtol(metar);
  console.log(`\n${failed ? 'FAILED' : 'OK'}: ${failed} failed, ${warned} warning${warned === 1 ? '' : 's'}`);
  process.exit(failed ? 1 : 0);
})();
