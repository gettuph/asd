#!/usr/bin/env node
// Saves the data a real page load uses, so the browser tests can replay it offline.
//   cd tests/browser && npm run capture            # from the live site
//   npm run capture -- https://<preview>.netlify.app
// Writes fixtures/capture.json: { captured_at, source, responses: { <key>: { status, type, body } } }.
// Only data requests are saved (AWC/NWS/TFR proxies, FAA ArcGIS layers, Open-Meteo). Nothing from
// ATIS Relay is saved (its terms forbid an archive); the tests use a made-up 1G0 reply. Images, fonts, and style sheets are not; the tests stand in placeholders for those.
// Re-run it when the app starts calling a new data URL (the tests fail with "no fixture for …").
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { fixtureKey, isDataUrl } = require('./lib');

const SOURCE = (process.argv[2] || 'https://aert2800wx.netlify.app').replace(/\/+$/, '');
const OUT = path.join(__dirname, 'fixtures', 'capture.json');

(async () => {
  const origin = new URL(SOURCE).origin;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const responses = {};
  const pending = [];
  page.on('response', res => {
    const url = res.url();
    if (!isDataUrl(url, origin)) return;
    pending.push((async () => {
      let body = '';
      try { body = await res.text(); } catch { return; }   // redirects / aborted
      responses[fixtureKey(url, origin)] = { status: res.status(), type: res.headers()['content-type'] || '', body };
    })());
  });
  const capturedAt = Date.now();
  await page.goto(SOURCE + '/', { waitUntil: 'load' });
  // Wait for every airport group's data and the 1G0 card, then let the slower layers finish.
  await page.waitForFunction(() => document.querySelectorAll('#airportCards .card').length >= 5 && document.querySelector('.awos-frame, .awos-body'), null, { timeout: 60000 });
  await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
  // NWS alerts start 5 s after load (one request per airport); wait for all of them.
  const nAirports = await page.evaluate(() => AIRPORTS.length);
  for (let i = 0; i < 60 && Object.keys(responses).filter(k => k.startsWith('/nws/')).length < nAirports; i++) await page.waitForTimeout(500);
  await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
  await Promise.all(pending);
  await browser.close();

  const keys = Object.keys(responses).sort();
  if (!keys.some(k => k.startsWith('/awc/metar/'))) { console.error('No METAR reply was captured; not overwriting the fixtures.'); process.exit(1); }
  const sorted = {}; for (const k of keys) sorted[k] = responses[k];
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ captured_at: new Date(capturedAt).toISOString(), source: SOURCE, responses: sorted }, null, 1) + '\n');
  console.log(`Saved ${keys.length} responses from ${SOURCE} to ${path.relative(process.cwd(), OUT)} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB).`);
  for (const k of keys) console.log(`  ${responses[k].status}  ${k.slice(0, 120)}`);
})().catch(e => { console.error(e); process.exit(1); });
