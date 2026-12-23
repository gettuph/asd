// Opens site/ in headless Chromium with every network request answered locally:
//   - files under site/ are served from disk (http://asd.test/...)
//   - data requests (AWC/NWS/TFR proxies, FAA ArcGIS, Open-Meteo) replay fixtures/capture.json
//   - the 1G0 AWOS and D-ATIS functions return made-up sample replies (ATIS Relay's terms forbid
//     keeping an archive of its data, so none is saved)
//   - images get a 1×1 placeholder, style sheets an empty one, frames a blank page
//   - anything else is refused and listed in `unexpected`, so a new outside dependency is noticed
// The page clock is fixed at the capture time, so report ages read the same on every run.
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { fixtureKey, isDataUrl } = require('./lib');

const SITE = path.resolve(__dirname, '..', '..', 'site');
const ORIGIN = 'http://asd.test';
const CAPTURE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'capture.json'), 'utf8'));
const NOW = Date.parse(CAPTURE.captured_at) + 60000;   // the page's "now": one minute after capture
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
// The app's own fallbacks when the Netlify proxy fails (direct AWC, then two public CORS proxies).
// They are only used in an outage, and always fail here, as they would if AWC were down.
const FALLBACK_HOSTS = ['aviationweather.gov', 'api.codetabs.com', 'api.allorigins.win'];
const TYPES = { '.html': 'text/html; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.js': 'text/javascript', '.css': 'text/css' };

// Made-up 1G0 AWOS reply in the shape netlify/functions/awos.js returns (report 4 minutes before capture).
function sampleAwos() {
  const t = new Date(Date.parse(CAPTURE.captured_at) - 4 * 60000);
  const hhmm = t.toISOString().slice(11, 16).replace(':', '');
  return {
    icao: '1G0',
    transcript: `Altimeter unverified. METAR unavailable. WOOD COUNTY Regional AWOS, ${hhmm} Z, weather, wind 130 at 4, visibility 10, clear below 12000, temperature 2, dew point 0, altimeter 30.18.`,
    transcript_letter: null, transcript_valid_time: Math.floor(t / 1000), transcript_valid_at: t.toISOString().replace(/\.\d+Z$/, 'Z'),
    call_status: 'ready', metar: null, taf: null, datis: null,
    airport: { name: 'WOOD COUNTY RGNL', faa_loc_id: '1G0', city: 'BOWLING GREEN', state_code: 'OH' },
    transcript_id: 1, source: 'phone', has_audio: true,
    notice: 'Unofficial. Not for operational use. Confirm on frequency.', official: false,
    fetched_at: new Date(NOW).toISOString(), data_source: 'ATIS Relay',
  };
}

// Made-up KTOL ATIS reply (v2.0) in the same shape: ATIS Relay sends no report time for community uploads.
function sampleKtolAtis() {
  return {
    icao: 'KTOL',
    transcript: 'TOLEDO EXPRESS airport INFO Q, 1853 Z, wind 240 at 9, visibility 10, ceiling 2500 broken, temperature 4, dew point 1, altimeter 30.02. ILS RWY 25 approach in use. Advise on initial contact you have INFO Q.',
    transcript_letter: 'Q', transcript_valid_time: null, transcript_valid_at: null, call_status: 'ready', metar: null, taf: null, datis: null,
    airport: { name: 'EUGENE F KRANZ TOLEDO EXPRESS', faa_loc_id: 'TOL', city: 'TOLEDO', state_code: 'OH' },
    transcript_id: 2, source: 'community', has_audio: true,
    notice: 'Unofficial. Not for operational use. Confirm on frequency.', official: false,
    fetched_at: new Date(NOW).toISOString(), data_source: 'ATIS Relay',
  };
}

let browser;
async function launch() { browser = browser || await chromium.launch(); return browser; }
async function closeBrowser() { if (browser) await browser.close(); browser = null; }

// mode.metar: 'ok' (fixture) or 'down' (the METAR proxy answers 503). Change it on the returned object mid-test.
async function openDashboard({ width = 1920, height = 1080, metar = 'ok', group = 'local' } = {}) {
  const b = await launch();
  const context = await b.newContext({ viewport: { width, height }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  const page = await context.newPage();
  const state = { mode: { metar }, errors: [], unexpected: [], missing: [], served: [], audio: [] };
  page.on('pageerror', e => state.errors.push(`page error: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error') state.errors.push(`console: ${m.text()}`); });

  await context.route('**/*', async route => {
    const req = route.request();
    const url = req.url();
    const u = new URL(url);
    const type = req.resourceType();
    if (u.origin === ORIGIN) {
      if (u.pathname.startsWith('/.netlify/functions/awos')) {
        if (u.searchParams.has('audio')) { state.audio.push(url); return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"audio_not_current"}' }); }
        const body = u.searchParams.get('icao') === 'KTOL' ? sampleKtolAtis() : sampleAwos();
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      }
      if (u.pathname.startsWith('/.netlify/functions/')) { state.unexpected.push(url); return route.fulfill({ status: 404, body: '' }); }
      if (state.mode.metar === 'down' && u.pathname.startsWith('/awc/metar/')) return route.fulfill({ status: 503, contentType: 'text/plain', body: 'Service Unavailable' });
      if (isDataUrl(url, ORIGIN)) return replay(route, url);
      const file = path.join(SITE, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
      if (file.startsWith(SITE) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
      }
      state.unexpected.push(url); return route.fulfill({ status: 404, body: '' });
    }
    if (isDataUrl(url, ORIGIN)) return replay(route, url);
    if (FALLBACK_HOSTS.includes(u.hostname)) {
      if (state.mode.metar !== 'down') state.unexpected.push(url);
      return route.fulfill({ status: 503, body: '' });
    }
    if (type === 'image') return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1X1 });
    if (type === 'stylesheet') return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (type === 'document') return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>placeholder</title>' });
    state.unexpected.push(url);
    return route.abort();
  });
  async function replay(route, url) {
    const key = fixtureKey(url, ORIGIN);
    const f = CAPTURE.responses[key];
    state.served.push(key);
    if (!f) { state.missing.push(key); return route.fulfill({ status: 404, body: '' }); }
    return route.fulfill({ status: f.status, contentType: f.type || 'application/json', body: f.body });
  }

  await page.clock.setFixedTime(NOW);
  await page.addInitScript(g => { try { localStorage.setItem('asd.group', g); } catch {} }, group);
  await page.goto(ORIGIN + '/', { waitUntil: 'load' });
  if (metar === 'ok') {
    await page.waitForFunction(() => /^Data fetched/.test(document.getElementById('status').textContent) && document.querySelectorAll('#airportCards .card').length >= 5, null, { timeout: 30000 });
  } else {
    await page.waitForFunction(() => document.getElementById('outageBanner').style.display === 'block', null, { timeout: 30000 });
  }
  return { page, context, state, close: () => context.close() };
}

// Waits until every airport's NWS alert request (they start 5 s after load) has been answered.
async function waitForAlerts(page, state) {
  const n = await page.evaluate(() => AIRPORTS.length);
  for (let i = 0; i < 40 && state.served.filter(k => k.startsWith('/nws/')).length < n; i++) await page.waitForTimeout(250);
  await page.waitForTimeout(500);
}

module.exports = { openDashboard, closeBrowser, waitForAlerts, CAPTURE, NOW };
