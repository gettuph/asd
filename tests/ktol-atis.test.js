'use strict';
// v2.0: KTOL ATIS from the owner's community station — collapsible panel on the KTOL card (made-up replies;
// ATIS Relay's terms forbid keeping an archive, so no real transcript is saved as a fixture).
const test = require('node:test');
const assert = require('node:assert/strict');
const { ctx, x } = require('./harness');

const MIN = 60000;
const TX = 'TOLEDO EXPRESS airport INFO Q, 1853 Z, wind 240 at 9, visibility 10, ceiling 2500 broken, temperature 4, dew point 1, altimeter 30.02. ILS RWY 25 approach in use. Advise on initial contact you have INFO Q.';
const reply = (over = {}) => ({ icao: 'KTOL', transcript: TX, transcript_letter: 'Q', transcript_valid_time: null, transcript_valid_at: null,
  call_status: 'ready', transcript_id: 70001, source: 'community', has_audio: true,
  notice: 'Unofficial. Not for operational use. Confirm on frequency.', official: false, data_source: 'ATIS Relay', ...over });
const KTOL = () => x.AIRPORTS.find(a => a.icao === 'KTOL');
const metar = { icaoId: 'KTOL', obsTime: Math.round((Date.now() - 20 * MIN) / 1000), rawOb: 'KTOL 231852Z 24009KT 10SM BKN025 04/01 A3002 RMK AO2',
  fltCat: 'MVFR', wdir: 240, wspd: 9, visib: '10+', clouds: [{ cover: 'BKN', base: 2500 }], temp: 4, dewp: 1, altim: 1016.6, elev: 208 };

test('KTOL is the only relayed ATIS airport', () => {
  assert.deepEqual([...x.RELAY_ATIS_AIRPORTS], ['KTOL']);
});

test('collapsed summary: transcribed, letter, first-seen time', () => {
  // Relative to now: the panel drops a transcript a day after first seen, so a fixed date would fail a day later
  const first = Date.now() - 10 * MIN;
  const hhmm = new Date(first).toISOString().slice(11, 16).replace(':', '');
  x.setRatisState({ latest: reply(), good: reply(), first });
  assert.equal(ctx.ratisSummary('KTOL'), `ATIS (transcribed) — Information Q · first seen ${hhmm}Z`);
  x.setRatisState({});
  assert.equal(ctx.ratisSummary('KTOL'), 'ATIS (transcribed)');
});

test('panel: label, transcript as received, Play ATIS Recording, notice, attribution and status', () => {
  const d = reply();
  x.setRatisState({ latest: d, good: d, first: Date.now() - 10 * MIN });
  const h = ctx.ratisBodyHtml('KTOL');
  assert.match(h, /^<div class="awos-label">Transcribed from the KTOL ATIS broadcast — may contain errors<\/div>/);
  assert.ok(h.includes(`<div class="awos-text">${TX}</div>`), 'transcript shown exactly as received');
  assert.match(h, /data-awos-play="70001" data-awos-icao="KTOL"/);
  assert.match(h, /<span>Play ATIS Recording<\/span>/);
  assert.match(h, /fill="#22a447"/, 'same green icon as the 1G0 button');
  assert.match(h, /<div class="atis-notice awos-notice">⚠️ Unofficial\. Not for operational use\. Confirm on frequency\.<\/div>/);
  assert.match(h, /Data: <a href="https:\/\/atisrelay\.com" target="_blank" rel="noopener">ATIS Relay<\/a> · Status: ready/);
  assert.ok(!/first seen more than|old-note|rpt-old/.test(h));
  assert.ok(!/METAR|KT |SM /.test(h.replace(TX, '')), 'nothing decoded');
});

test('panel: no Play button without audio or when the kept transcript is not the current one', () => {
  x.setRatisState({ latest: reply({ has_audio: false }), good: reply({ has_audio: false }) });
  assert.ok(!/data-awos-play/.test(ctx.ratisBodyHtml('KTOL')));
  x.setRatisState({ latest: reply({ transcript: null, transcript_id: null, call_status: 'na' }), good: reply() });
  const h = ctx.ratisBodyHtml('KTOL');
  assert.ok(!/data-awos-play/.test(h));
  assert.match(h, /Status: na/);
  assert.ok(h.includes(TX), 'last transcript kept');
});

test('panel: stale warning at 75 min after first seen; grayed with the note at 3 h; dropped after 24 h', () => {
  x.setRatisState({ latest: reply(), good: reply(), first: Date.now() - 74 * MIN });
  assert.ok(!/first seen more than/.test(ctx.ratisBodyHtml('KTOL')));
  x.setRatisState({ latest: reply(), good: reply(), first: Date.now() - 76 * MIN });
  assert.match(ctx.ratisBodyHtml('KTOL'), /This ATIS was first seen more than 75 minutes ago and may be out of date\./);
  x.setRatisState({ latest: reply(), good: reply(), first: Date.now() - 181 * MIN });
  const old = ctx.ratisBodyHtml('KTOL');
  assert.match(old, /<p class="old-note">No new report in over 3 hours<\/p>/);
  assert.match(old, /<div class="awos-text rpt-old">/);
  assert.match(old, /<div class="atis-notice awos-notice">/, 'notice never grayed');
  x.setRatisState({ latest: reply(), good: reply(), first: Date.now() - 25 * 60 * MIN });
  assert.equal(ctx.ratisShown('KTOL'), null);
});

test('panel: loading, errors, no transcript, extra ATIS Relay messages, escaping', () => {
  x.setRatisState({});
  assert.match(ctx.ratisBodyHtml('KTOL'), /Loading KTOL ATIS…/);
  x.setRatisState({ err: 'ATIS Relay not responding' });
  assert.match(ctx.ratisBodyHtml('KTOL'), /KTOL ATIS unavailable right now \(ATIS Relay not responding\)/);
  x.setRatisState({ latest: reply({ transcript: null }) });
  assert.match(ctx.ratisBodyHtml('KTOL'), /No KTOL ATIS transcript from ATIS Relay right now\./);
  x.setRatisState({ latest: reply(), good: reply(), err: 'network error' });
  assert.match(ctx.ratisBodyHtml('KTOL'), /Couldn't refresh KTOL ATIS \(network error\)/);
  x.setRatisState({ latest: reply({ warning: 'Station offline' }), good: reply({ warning: 'Station offline' }) });
  assert.match(ctx.ratisBodyHtml('KTOL'), /<p class="atis-warn">Station offline<\/p>/);
  x.setRatisState({ latest: reply(), good: reply({ transcript: 'INFO <b>X</b> & co', transcript_letter: '<i>' }) });
  assert.ok(!/<b>|<i>/.test(ctx.ratisBodyHtml('KTOL') + ctx.ratisSummary('KTOL')));
  x.setRatisState({});
});

test('KTOL card: the ATIS panel sits between the TAF and the runway winds; other cards have none', () => {
  x.setRatisState({ latest: reply(), good: reply() });
  const html = ctx.renderAirportCard(KTOL(), metar, { rawTAF: 'TAF KTOL 231720Z 2318/2418 24010KT P6SM BKN025' });
  const taf = html.indexOf('TAF — tap to expand'), at = html.indexOf('data-key="ratis-KTOL"'), rwy = html.indexOf('Runway winds');
  assert.ok(taf > 0 && at > taf && (rwy < 0 || rwy > at), `${taf} ${at} ${rwy}`);
  assert.match(html, /<details data-key="ratis-KTOL"><summary>ATIS \(transcribed\) — Information Q · first seen \d{4}Z<\/summary>/);
  const other = ctx.renderAirportCard(x.AIRPORTS.find(a => a.icao === 'KTDZ'), { ...metar, icaoId: 'KTDZ' }, null);
  assert.ok(!/ratis-/.test(other));
  x.setRatisState({});
});

test('first seen: set when a new transcript id arrives, kept while the same one repeats', async () => {
  x.setRatisState({});
  let n = 0; const replies = [reply(), reply(), reply({ transcript_id: 70002, transcript_letter: 'R' })];
  const saved = ctx.fetchJsonT;
  ctx.fetchJsonT = async url => { assert.match(url, /^\/\.netlify\/functions\/awos\?icao=KTOL&b=\d+$/); const body = replies[n++]; return { r: { ok: true, status: 200 }, j: body }; };
  const realNow = Date.now; let clock = Date.parse('2026-12-23T19:00:00Z');
  ctx.Date.now = () => clock;
  try {
    await ctx.fetchRelayAtis('KTOL');
    const f1 = x.getRatis().ratisGood.KTOL.first;
    clock += 10 * MIN; await ctx.fetchRelayAtis('KTOL');
    assert.equal(x.getRatis().ratisGood.KTOL.first, f1, 'same transcript keeps its first-seen time');
    clock += 10 * MIN; await ctx.fetchRelayAtis('KTOL');
    assert.equal(x.getRatis().ratisGood.KTOL.first, clock, 'a new transcript id restarts it');
    assert.equal(x.getRatis().ratisGood.KTOL.data.transcript_letter, 'R');
  } finally { ctx.Date.now = realNow; ctx.fetchJsonT = saved; x.setRatisState({}); }
});
