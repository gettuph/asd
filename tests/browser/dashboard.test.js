// Browser tests for the Aviation Situation Dashboard. Run on command only:
//   cd tests/browser && npm test        (or, from the repo root: npm run test:browser)
// See tests/README.md for setup. Everything runs offline against fixtures/capture.json.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { openDashboard, closeBrowser, waitForAlerts } = require('./harness');

const DISCLAIMER = '⚠️ This information is for situational awareness only. It must not be used for official flight planning. Always obtain a proper weather briefing through approved sources.';
const ATIS_NOTICE = 'Unofficial. Not for operational use. Confirm on frequency.';
const GROUPS = { local: 5, area: 5, region: 7 };   // 1G0 + 16 METAR airports = 17 cards

after(closeBrowser);

const cardNames = page => page.$$eval('#airportCards .card .airport-name', els => els.map(e => e.textContent.trim()));
async function showGroup(page, group) {
  await page.click(`#distTabs .chart-tab[data-dist="${group}"]`);
  await page.waitForFunction(g => document.querySelector(`#distTabs .chart-tab[data-dist="${g}"]`).classList.contains('active'), group);
}

test('loads with no console errors, no page errors, and no requests outside the fixtures', async () => {
  const d = await openDashboard();
  try {
    await waitForAlerts(d.page, d.state);
    for (const g of Object.keys(GROUPS)) await showGroup(d.page, g);   // at 1024 px and wider every panel (charts, region) is already on screen
    await d.page.waitForTimeout(500);
    assert.deepEqual(d.state.errors, [], 'console or page errors');
    assert.deepEqual(d.state.missing, [], 'data requests with no saved fixture (run `npm run capture` in tests/browser)');
    assert.deepEqual(d.state.unexpected, [], 'requests to places the tests don\'t know about');
  } finally { await d.close(); }
});

test('17 airport cards: 1G0 AWOS first, then the 16 METAR airports', async () => {
  const d = await openDashboard();
  try {
    const all = [];
    for (const [g, n] of Object.entries(GROUPS)) {
      await showGroup(d.page, g);
      const names = await cardNames(d.page);
      assert.equal(names.length, n, `${g} tab should show ${n} cards, shows ${names.join(', ')}`);
      all.push(...names);
    }
    assert.equal(all.length, 17);
    assert.equal(new Set(all).size, 17, 'no airport twice');
    assert.deepEqual(all.slice(0, 5), ['1G0', 'KTOL', 'KTDZ', 'KFDY', 'KDUH'], 'local order (AGENTS rule 14)');
    const expected = await d.page.evaluate(() => AIRPORTS.map(a => a.icao));
    assert.deepEqual([...all].sort(), [...expected].sort());
    // Every METAR card shows its raw METAR; the 1G0 card shows the transcript frame.
    for (const [g] of Object.entries(GROUPS)) {
      await showGroup(d.page, g);
      const missingRaw = await d.page.$$eval('#airportCards .card', cards => cards
        .filter(c => !c.querySelector('.awos-frame'))
        .filter(c => !/METAR|SPECI/.test((c.querySelector('.raw-metar') || {}).textContent || ''))
        .map(c => c.querySelector('.airport-name').textContent));
      assert.deepEqual(missingRaw, [], `cards without a raw METAR on the ${g} tab`);
    }
    await showGroup(d.page, 'local');
    assert.equal(await d.page.$$eval('#airportCards .card .awos-frame', f => f.length), 1, '1G0 transcript frame');
  } finally { await d.close(); }
});

test('outage banner: hidden with good data, shown when METARs fail, last good METARs kept', async () => {
  const d = await openDashboard();
  try {
    const banner = () => d.page.$eval('#outageBanner', e => e.style.display);
    assert.equal(await banner(), 'none', 'no banner with good data');
    const before = await d.page.$eval('#airportCards .card .raw-metar', e => e.textContent);   // first card is 1G0's frame
    const ktolBefore = await d.page.$$eval('#airportCards .card', cs => (cs.find(c => c.querySelector('.airport-name').textContent === 'KTOL').querySelector('.raw-metar') || {}).textContent);
    assert.match(ktolBefore, /KTOL/);
    d.state.mode.metar = 'down';
    await d.page.evaluate(() => fetchData());
    await d.page.waitForFunction(() => document.getElementById('outageBanner').style.display === 'block', null, { timeout: 30000 });
    assert.match(await d.page.$eval('#outageBannerText', e => e.textContent), /METAR DATA UNAVAILABLE/);
    const ktolAfter = await d.page.$$eval('#airportCards .card', cs => (cs.find(c => c.querySelector('.airport-name').textContent === 'KTOL').querySelector('.raw-metar') || {}).textContent);
    assert.equal(ktolAfter, ktolBefore, 'KTOL keeps its last good METAR during the outage');
    assert.equal(await d.page.$eval('#airportCards .card .raw-metar', e => e.textContent), before, '1G0 card unaffected');
    d.state.mode.metar = 'ok';
    await d.page.evaluate(() => { weatherData._outageRetried = false; return fetchData(); });
    await d.page.waitForFunction(() => document.getElementById('outageBanner').style.display === 'none', null, { timeout: 30000 });
  } finally { await d.close(); }
});

test('outage banner when METARs are unavailable from the first load', async () => {
  const d = await openDashboard({ metar: 'down' });
  try {
    assert.match(await d.page.$eval('#outageBannerText', e => e.textContent), /METAR DATA UNAVAILABLE/);
    assert.match(await d.page.$eval('#status', e => e.textContent), /METAR API unavailable/);
    // Cards still render (with a "not responding" note) so the room sees what is missing.
    assert.ok((await cardNames(d.page)).length >= 5);
  } finally { await d.close(); }
});

test('open <details> (TAF, Runway winds) stay open, and closed ones stay closed, after a re-render', async () => {
  const d = await openDashboard();
  try {
    const sel = k => `#airportCards details[data-key="${k}"]`;
    await d.page.click(`${sel('taf-KTOL')} > summary`);
    await d.page.click(`${sel('rwy-KTDZ')} > summary`);
    assert.equal(await d.page.$eval(sel('taf-KTOL'), e => e.open), true);
    await d.page.evaluate(() => renderAirportsOnly());
    await d.page.evaluate(() => fetchData());
    const open = await d.page.$$eval('#airportCards details[data-key][open]', ds => ds.map(e => e.dataset.key).sort());
    assert.deepEqual(open, ['rwy-KTDZ', 'taf-KTOL']);
    await d.page.click(`${sel('taf-KTOL')} > summary`);   // close it again
    await d.page.evaluate(() => renderAirportsOnly());
    assert.equal(await d.page.$eval(sel('taf-KTOL'), e => e.open), false, 'closed TAF stays closed');
    assert.equal(await d.page.$eval(sel('rwy-KTDZ'), e => e.open), true);
  } finally { await d.close(); }
});

for (const [w, h] of [[1920, 1080], [2560, 1440], [3840, 2160]]) {
  test(`briefing view at ${w}×${h}: four panes, no overlaps, nothing scrolls`, async () => {
    const d = await openDashboard({ width: w, height: h });
    try {
      await d.page.evaluate(() => openBriefModal());
      await d.page.waitForFunction(() => document.querySelectorAll('.brief-pane').length === 4 && /1G0/.test(document.getElementById('briefAwos').textContent));
      await d.page.waitForTimeout(300);
      const panes = await d.page.$$eval('.brief-pane', ps => ps.map(p => {
        const r = p.getBoundingClientRect(); const pb = p.querySelector('.pb');
        return { name: p.className.replace('brief-pane', '').trim(), x: r.x, y: r.y, w: r.width, h: r.height, scroll: pb ? pb.scrollHeight - pb.clientHeight : 0, hscroll: pb ? pb.scrollWidth - pb.clientWidth : 0 };
      }));
      for (const p of panes) {
        assert.ok(p.w > 50 && p.h > 50, `${p.name} is visible`);
        assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= w + 1 && p.y + p.h <= h + 1, `${p.name} inside the screen`);
        assert.ok(p.scroll <= 1, `${p.name} scrolls by ${p.scroll}px`);
        assert.ok(p.hscroll <= 1, `${p.name} scrolls sideways by ${p.hscroll}px`);
      }
      for (let i = 0; i < panes.length; i++) for (let j = i + 1; j < panes.length; j++) {
        const a = panes[i], b = panes[j];
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        assert.ok(ox <= 1 || oy <= 1, `${a.name} overlaps ${b.name}`);
      }
      assert.match(await d.page.$eval('#briefModal h2', e => e.textContent), /^Briefing View$/);
      assert.deepEqual(d.state.errors, []);
    } finally { await d.close(); }
  });
}

test('no CAVU video or other autoplay until a click', async () => {
  const d = await openDashboard();
  const cavu = [];
  d.page.on('request', r => { if (/cavuwx\.com/.test(r.url())) cavu.push(r.url()); });
  try {
    // At 1024 px and wider the Charts and Region panels are already on screen.
    await d.page.evaluate(() => openBriefModal());
    await d.page.waitForTimeout(500);
    const frames = await d.page.$$eval('iframe', fs => fs.map(f => f.getAttribute('src') || '').filter(Boolean));
    assert.deepEqual(frames.filter(s => /cavuwx/.test(s)), [], 'no CAVU iframe');
    assert.deepEqual(cavu, [], 'nothing requested from CAVU');
    assert.ok(await d.page.$('a[href*="cavuwx.com"]'), 'the CAVU link is there');
    assert.equal(await d.page.$$eval('video[autoplay], audio[autoplay]', e => e.length), 0, 'no autoplay media');
    assert.equal(await d.page.$eval('#awosAudio', a => a.paused), true, '1G0 recording not playing');
  } finally { await d.close(); }
});

test('disclaimers and ATIS Relay attribution are present, word for word', async () => {
  const d = await openDashboard();
  try {
    const top = await d.page.evaluate(() => document.body.innerText);
    assert.ok(top.includes(DISCLAIMER), 'main disclaimer');
    const card = await d.page.$eval('#airportCards .card', c => c.innerText);
    assert.ok(card.includes(ATIS_NOTICE), 'ATIS Relay notice on the 1G0 card');
    assert.ok(await d.page.$('#airportCards .card a[href="https://atisrelay.com"], #airportCards .card a[href="https://atisrelay.com/"]'), '"Data: ATIS Relay" link');
    assert.match(card, /Transcribed from AWOS — may contain errors/);
    await d.page.evaluate(() => openBriefModal());
    const brief = await d.page.$eval('#briefModal', m => m.innerText);
    assert.ok(brief.includes(DISCLAIMER), 'briefing view disclaimer');
    assert.ok(brief.includes(ATIS_NOTICE), 'ATIS Relay notice in the briefing view');
  } finally { await d.close(); }
});
