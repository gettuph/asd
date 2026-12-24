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
        .filter(c => !c.querySelector('.awos-body .awos-frame'))   // the 1G0 card (the KTOL ATIS panel has a frame too, v2.0)
        .filter(c => !/METAR|SPECI/.test((c.querySelector('.raw-metar') || {}).textContent || ''))
        .map(c => c.querySelector('.airport-name').textContent));
      assert.deepEqual(missingRaw, [], `cards without a raw METAR on the ${g} tab`);
    }
    await showGroup(d.page, 'local');
    assert.equal(await d.page.$$eval('#airportCards .card .awos-body .awos-frame', f => f.length), 1, '1G0 transcript frame');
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

// v1.64 1G0 Weather Station view
const stationParts = page => page.$$eval('#stationModal .stn-pane, #stationModal .stn-dialbox, #stationModal .stn-readout, #stationFoot, #stationModal .stn-disc', els => els.map(e => {
  const r = e.getBoundingClientRect(); const pb = e.querySelector(':scope > .stn-pb');
  return { name: e.id || e.className, x: r.x, y: r.y, w: r.width, h: r.height, scroll: pb ? pb.scrollHeight - pb.clientHeight : 0 };
}));
for (const [w, h] of [[1920, 1080], [2560, 1440], [3840, 2160]]) {
  test(`1G0 weather station at ${w}×${h}: dial and AWOS side by side, inside the screen, nothing scrolls`, async () => {
    const d = await openDashboard({ width: w, height: h });
    try {
      await d.page.click('#stationBtn');
      await d.page.waitForFunction(() => /1G0/.test(document.getElementById('stationInfo').textContent) && document.querySelector('#stationWind svg.stn-dial'));
      const parts = await stationParts(d.page);
      for (const p of parts) {
        assert.ok(p.w > 20 && p.h > 10, `${p.name} is visible`);
        assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= w + 1 && p.y + p.h <= h + 1, `${p.name} inside the screen`);
        assert.ok(p.scroll <= 1, `${p.name} scrolls by ${p.scroll}px`);
      }
      const [wind, info] = parts.filter(p => /stn-pane/.test(p.name));
      assert.ok(wind.x + wind.w <= info.x + 1, 'wind pane left of the AWOS pane');
      const dial = parts.find(p => /stn-dialbox/.test(p.name)), num = parts.find(p => /stn-readout/.test(p.name));
      assert.ok(num.y + num.h <= dial.y + 1, 'numbers above the dial');
      assert.ok(dial.h > h * 0.5, `dial is large (${Math.round(dial.h)}px)`);
      assert.equal(await d.page.$eval('#stationBtn', b => b.style.opacity), '1');
      await d.page.keyboard.press('Escape');
      assert.equal(await d.page.$eval('#stationModal', m => m.classList.contains('active')), false, 'Escape closes it');
      assert.equal(await d.page.$eval('#stationBtn', b => b.style.opacity), '0.55');
      assert.deepEqual(d.state.errors, []);
      assert.deepEqual(d.state.unexpected, []);
    } finally { await d.close(); }
  });
}

test('1G0 weather station: disclaimer, ATIS Relay notice and link, Play button, no autoplay, no new requests', async () => {
  const d = await openDashboard();
  try {
    await d.page.waitForFunction(() => awosGood);
    const reqs = [];
    d.page.on('request', r => reqs.push(r.url()));
    await d.page.click('#stationBtn');
    await d.page.waitForTimeout(400);
    const txt = await d.page.$eval('#stationModal', m => m.innerText);
    assert.ok(txt.startsWith(DISCLAIMER), 'disclaimer first, word for word');
    assert.ok(txt.includes(ATIS_NOTICE), 'ATIS Relay notice');
    assert.ok(await d.page.$('#stationFoot a[href="https://atisrelay.com"]'), '"Data: ATIS Relay" link');
    assert.match(txt, /1G0 Weather Station/);
    assert.match(txt, /\d{3}° ?MAG/, 'wind in large numbers, magnetic');
    assert.match(txt, /magnetic north up/);
    assert.ok(await d.page.$('#stationInfo [data-awos-play]'), 'Play AWOS Recording button');
    assert.equal(await d.page.$eval('#awosAudio', a => a.paused), true, 'recording not playing');
    assert.deepEqual(reqs, [], 'opening the view requests nothing');
  } finally { await d.close(); }
});

for (const [w, h] of [[390, 844], [820, 1180]]) {
  test(`1G0 weather station at ${w}×${h} (portrait): one scrolling column, dial first, nothing sideways`, async () => {
    const d = await openDashboard({ width: w, height: h });
    try {
      await d.page.click('#stationBtn');
      await d.page.waitForFunction(() => document.querySelector('#stationWind svg.stn-dial'));
      const parts = await stationParts(d.page);
      const [wind, info] = parts.filter(p => /stn-pane/.test(p.name));
      assert.ok(info.y >= wind.y + wind.h - 1, 'AWOS pane below the wind pane');
      const dial = parts.find(p => /stn-dialbox/.test(p.name));
      assert.ok(Math.abs(dial.w - dial.h) <= 2, 'square dial');
      assert.ok(dial.x >= 0 && dial.x + dial.w <= w + 1, 'dial inside the screen width');
      const side = await d.page.evaluate(() => { const g = document.querySelector('.stn-grid'); return [g.scrollWidth - g.clientWidth, document.documentElement.scrollWidth - innerWidth]; });
      assert.deepEqual(side, [0, 0], 'no sideways scroll');
      const foot = parts.find(p => p.name === 'stationFoot');
      assert.ok(foot.y + foot.h <= h + 1, 'footer notice stays on screen');
      assert.deepEqual(d.state.errors, []);
    } finally { await d.close(); }
  });
}

test('header fits a 360 px phone with the weather station button', async () => {
  const d = await openDashboard({ width: 360, height: 780 });
  try {
    const r = await d.page.evaluate(() => [document.documentElement.scrollWidth, document.getElementById('refreshBtn').getBoundingClientRect().right]);
    assert.ok(r[0] <= 360 && r[1] <= 360, `header ${r}`);
  } finally { await d.close(); }
});

test('Weather Station header shows the main header\'s background and precipitation, only while open (v1.67)', async () => {
  const d = await openDashboard();
  try {
    const p = d.page;
    // v2.2: change the stored KTOL METAR too, so a normal render (which re-reads it) keeps the injected weather,
    // and poll for the expected pixels with a deadline instead of trusting one fixed wait (the old test flaked)
    const setWx = raw => p.evaluate(raw => { const k = weatherData.metars.find(m => m.icaoId === 'KTOL'); k.rawOb = raw; _lastThemeKey = null; applyHeaderTheme(k); }, raw);
    const ink = sel => p.evaluate(sel => { const c = document.querySelector(sel); if (!c || !c.width) return 0; const x = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < x.length; i += 4) if (x[i] > 20) n++; return n; }, sel);
    const until = async (sel, ok, what, ms = 4000) => { const end = Date.now() + ms; let n; do { n = await ink(sel); if (ok(n)) return; await p.waitForTimeout(100); } while (Date.now() < end); assert.fail(`${what} (ink ${n})`); };
    await setWx('METAR KTOL 041452Z 27012KT 3SM SN OVC012 M02/M04 A2990');
    await p.evaluate(() => openStationModal());
    await until('#stationHead > canvas', n => n > 200, 'snow in the station header');
    assert.equal(await p.$eval('#stationHead', h => h.style.background), await p.$eval('.header', h => h.style.background), 'same background as the main header');
    await p.evaluate(() => render());   // a normal render must not cancel it
    await until('#stationHead > canvas', n => n > 200, 'snow survives a normal render');
    await setWx('METAR KTOL 041452Z 27012KT 5SM +RA OVC020 08/06 A2990');   // changes while open
    await p.waitForFunction(() => JSON.stringify(_fxState.precip) === JSON.stringify(['rain', 110]), null, { timeout: 4000 });
    await until('#stationHead > canvas', n => n > 200, 'rain in the station header');
    await setWx('METAR KTOL 041452Z 27012KT 10SM CLR 08/06 A2990');
    await until('#stationHead > canvas', n => n === 0, 'nothing when it stops');
    await setWx('METAR KTOL 041452Z 27012KT 3SM SN OVC012 M02/M04 A2990');
    await p.evaluate(() => closeStationModal());
    await until('#stationHead > canvas', n => n === 0, 'station header animation stops when the view closes');
    await until('.header > canvas', n => n > 200, 'main header keeps snowing');
    assert.deepEqual(d.state.errors, []);
  } finally { await d.close(); }
});

test('refresh icon spins for at least about a second, even when data comes back at once (v1.69)', async () => {
  const d = await openDashboard();
  try {
    await d.page.waitForFunction(() => document.querySelector('#refreshBtn svg').style.animation === '', null, { timeout: 5000 });   // the load's own spin has ended
    const log = await d.page.evaluate(async () => {
      const svg = document.querySelector('#refreshBtn svg'); const out = []; const t0 = performance.now();
      const mo = new MutationObserver(() => out.push([Math.round(performance.now() - t0), svg.style.animation ? 'on' : 'off']));
      mo.observe(svg, { attributes: true, attributeFilter: ['style'] });
      document.getElementById('refreshBtn').click();
      await new Promise(r => setTimeout(r, 2500)); mo.disconnect();
      return out;
    });
    const on = log.find(e => e[1] === 'on'), off = log.filter(e => e[1] === 'off').pop();
    assert.ok(on && on[0] < 100, `spin starts at once: ${JSON.stringify(log)}`);
    assert.ok(off && off[0] - on[0] >= 950 && off[0] - on[0] < 1600, `spin lasts about a second: ${JSON.stringify(log)}`);
    assert.equal(await d.page.$eval('#refreshBtn svg', s => s.style.animation), '', 'and then stops');
    assert.deepEqual(d.state.errors, []);
  } finally { await d.close(); }
});

test('KTOL ATIS panel (v2.0): collapsed with letter and first-seen time; opens to the label, transcript, Play button, notice and attribution; no autoplay', async () => {
  const d = await openDashboard();
  try {
    await waitForAlerts(d.page, d.state);
    const sum = d.page.locator('details[data-key="ratis-KTOL"] > summary');
    await sum.waitFor();
    assert.match(await sum.innerText(), /^ATIS \(transcribed\) — Information Q · first seen \d{4}Z$/);
    assert.equal(await d.page.$eval('details[data-key="ratis-KTOL"]', e => e.open), false, 'collapsed by default');
    await sum.click();
    const panel = d.page.locator('details[data-key="ratis-KTOL"] .atis-wrap');
    const text = await panel.innerText();
    assert.match(text, /Transcribed from the KTOL ATIS broadcast — may contain errors/);
    assert.match(text, /TOLEDO EXPRESS airport INFO Q, 1853 Z/);
    assert.ok(text.includes(ATIS_NOTICE));
    assert.match(text, /Data: ATIS Relay · Status: ready/);
    assert.equal(await panel.locator('a[href="https://atisrelay.com"]').count(), 1);
    const play = panel.locator('button[data-awos-play="2"][data-awos-icao="KTOL"]');
    assert.equal(await play.innerText(), 'Play ATIS Recording');
    // the panel is inside the KTOL card, after the TAF and before the runway winds
    const order = await d.page.evaluate(() => {
      const card = document.querySelector('details[data-key="ratis-KTOL"]').closest('.card');
      const keys = [...card.querySelectorAll('details')].map(e => e.dataset.key || e.querySelector('summary').textContent.trim());
      return { name: card.querySelector('.airport-name').textContent.trim(), keys };
    });
    assert.equal(order.name, 'KTOL');
    assert.ok(order.keys.indexOf('ratis-KTOL') > order.keys.findIndex(k => /^taf-/.test(k)) && order.keys.indexOf('ratis-KTOL') < order.keys.indexOf('rwy-KTOL'), JSON.stringify(order.keys));
    // nothing plays until Play is pressed; then the KTOL recording is asked for with its icao
    assert.deepEqual(d.state.audio, []);
    await play.click();
    await d.page.waitForTimeout(500);
    assert.ok(d.state.audio.some(u => /\/\.netlify\/functions\/awos\?icao=KTOL&audio=2$/.test(u)), JSON.stringify(d.state.audio));
    assert.deepEqual(d.state.errors.filter(e => !/audio|media|404|Failed to load resource/i.test(e)), []);
    assert.deepEqual(d.state.unexpected, []);
  } finally { await d.close(); }
});
