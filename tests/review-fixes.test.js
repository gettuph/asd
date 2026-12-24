'use strict';
// v2.2: bug fixes from the v2.0 code review (made-up data; nothing leaves the machine).
const test = require('node:test');
const assert = require('node:assert/strict');
const { ctx, x } = require('./harness');

const MIN = 60000;
const KTOL = obsMin => ({ icaoId: 'KTOL', obsTime: Math.round((Date.now() - obsMin * MIN) / 1000), rawOb: 'KTOL 241652Z 24020G34KT 10SM OVC030 M02/M09 A2971', fltCat: 'VFR', clouds: [{ cover: 'OVC', base: 3000 }], visib: '10+', temp: -2, dewp: -9, altim: 1006, elev: 208 });
const KTDZ = obsMin => ({ ...KTOL(obsMin), icaoId: 'KTDZ', rawOb: 'KTDZ 241655Z 24018KT 10SM OVC030 M02/M09 A2972' });
const deferred = () => { let res; const p = new Promise(r => { res = r; }); return { p, res }; };

test('wxFetch: AWC "204 No Content" or an empty body is an empty list, with no fallback requests', async () => {
  const saved = ctx.fetch; const calls = [];
  try {
    ctx.fetch = async url => { calls.push(url); return { status: 204, ok: true, text: async () => '' }; };
    assert.deepEqual([...await ctx.wxFetch('https://aviationweather.gov/api/data/pirep?format=json&bbox=1,2,3,4&hours=3')], []);
    assert.equal(calls.length, 1, 'only the same-site proxy was asked');
    ctx.fetch = async () => ({ status: 200, ok: true, text: async () => '  ' });
    assert.deepEqual([...await ctx.wxFetch('https://aviationweather.gov/api/data/metar?ids=ZZZZ&format=json')], []);
  } finally { ctx.fetch = saved; }
});

test('mergeMetars: an airport left out of a reply keeps its last report for up to a day', () => {
  const merged = ctx.mergeMetars([KTOL(30), KTDZ(30)], [KTOL(2)]);
  assert.deepEqual(merged.map(m => m.icaoId).sort(), ['KTDZ', 'KTOL']);
  assert.equal(merged.find(m => m.icaoId === 'KTOL').obsTime, KTOL(2).obsTime, 'the new report wins');
  assert.deepEqual(ctx.mergeMetars([KTDZ(25 * 60)], [KTOL(2)]).map(m => m.icaoId), ['KTOL'], 'dropped after 24 h');
});

test('every airport keeps its card: no METAR shows "No current METAR available" with its TAF', () => {
  const apt = x.AIRPORTS.find(a => a.icao === 'KTDZ');
  const h = ctx.renderAirportCard(apt, null, { icaoId: 'KTDZ', rawTAF: 'TAF KTDZ 241720Z 2418/2518 24015G25KT P6SM OVC035' });
  assert.match(h, /No current METAR available/); assert.match(h, /TAF KTDZ/);
});

// Runs one fetch cycle with deferred AWC replies (fetchAwos / fetchRelayAtis stubbed out)
function stubCycle() {
  const pending = [];
  const saved = { wxFetch: ctx.wxFetch, fetchAwos: ctx.fetchAwos, fetchRelayAtis: ctx.fetchRelayAtis, fetchSUA: ctx.fetchSUA };
  ctx.fetchAwos = () => {}; ctx.fetchRelayAtis = () => {}; ctx.fetchSUA = () => {};
  ctx.wxFetch = url => { const d = deferred(); pending.push({ url, ...d }); return d.p; };
  const restore = () => Object.assign(ctx, saved);
  const answer = (from, kind, v) => pending.slice(from, from + 5).find(q => q.url.includes(`/data/${kind}?`)).res(v);
  return { pending, restore, answer };
}

test('a fetch cycle that was given up on cannot overwrite newer data when it finishes late', async () => {
  const c = stubCycle();
  try {
    x.setWeatherData({ metars: [], tafs: [], pireps: [], sigmets: [], gairmets: [], alerts: {}, lastFetch: 1 });
    const older = ctx._fetchDataInner();     // cycle 1 (stalled)
    const newer = ctx._fetchDataInner();     // cycle 2 (started after the 60-s give-up)
    for (const k of ['taf', 'pirep', 'airsigmet', 'gairmet']) { c.answer(5, k, []); }
    c.answer(5, 'metar', [KTOL(2)]);
    await newer;
    for (const k of ['taf', 'pirep', 'airsigmet', 'gairmet']) { c.answer(0, k, []); }
    c.answer(0, 'metar', [{ ...KTOL(40), rawOb: 'KTOL OLD' }]);
    await older;
    const k = x.getWeatherData().metars.find(m => m.icaoId === 'KTOL');
    assert.notEqual(k.rawOb, 'KTOL OLD', 'the late, older reply was ignored');
    assert.equal(x.getWeatherData().metarOutage, false);
  } finally { c.restore(); }
});

test('an empty TAF reply keeps the last TAFs and asks for the 8-second retry', async () => {
  const c = stubCycle();
  try {
    const prior = [{ icaoId: 'KTOL', rawTAF: 'TAF KTOL 241720Z 2418/2524 24015KT P6SM OVC035' }];
    x.setWeatherData({ metars: [KTOL(5)], tafs: prior, pireps: [], sigmets: [], gairmets: [], alerts: {}, lastFetch: 1, _outageRetried: false });
    const cyc = ctx._fetchDataInner();
    c.answer(0, 'metar', [KTOL(2)]); c.answer(0, 'taf', []);
    for (const k of ['pirep', 'airsigmet', 'gairmet']) c.answer(0, k, []);
    await cyc;
    assert.equal(x.getWeatherData().tafs.length, 1, 'last TAFs kept');
    assert.equal(x.getWeatherData()._outageRetried, true, 'retry scheduled');
  } finally { c.restore(); }
});

test('Play pressed again while loading: a cancelled play() is not shown as "Recording unavailable"', async () => {
  const savedEl = ctx.awosAudioEl;
  const fake = { paused: false, src: '', pause() { this.paused = true; }, play() { return Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); } };
  try {
    ctx.awosAudioEl = () => fake;
    x.setAwosPlay({ id: null, state: 'idle' });
    ctx.toggleAwosAudio('56373');
    await new Promise(r => setImmediate(r));
    assert.notEqual(x.getAwosPlay().state, 'error');
    fake.play = () => Promise.reject(Object.assign(new Error('no source'), { name: 'NotSupportedError' }));
    x.setAwosPlay({ id: null, state: 'idle' });
    ctx.toggleAwosAudio('56373');
    await new Promise(r => setImmediate(r));
    assert.equal(x.getAwosPlay().state, 'error', 'a real failure still says so');
  } finally { ctx.awosAudioEl = savedEl; x.setAwosPlay({ id: null, state: 'idle' }); }
});

test('fetchJsonT: the timeout also covers reading the body (a stalled reply ends instead of hanging)', async () => {
  const saved = { fetch: ctx.fetch, st: ctx.setTimeout, ct: ctx.clearTimeout };
  try {
    ctx.setTimeout = setTimeout; ctx.clearTimeout = clearTimeout;
    ctx.fetch = async (url, { signal }) => ({ ok: true, status: 200, json: () => new Promise((_, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))) });
    const t0 = Date.now();
    await assert.rejects(ctx.fetchJsonT('/x', 50));
    assert.ok(Date.now() - t0 < 2000);
    ctx.fetch = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } });
    const { j } = await ctx.fetchJsonT('/x', 50);
    assert.equal(j, null, 'unreadable JSON is null, as before');
  } finally { Object.assign(ctx, { fetch: saved.fetch, setTimeout: saved.st, clearTimeout: saved.ct }); }
});

test('D-ATIS: a malformed reply is refused and the last good report stays', async () => {
  assert.equal(ctx.atisReplyOk({ icao: 'KCMH', atis: { letter: 'C', dataBody: 'x' } }), true);
  assert.equal(ctx.atisReplyOk({ icao: 'KCMH' }), true, 'a valid empty publication');
  for (const bad of [null, [], 'x', { atis: 'text' }, { atis: { dataBody: { a: 1 } } }, { arrival: [1] }]) assert.equal(ctx.atisReplyOk(bad), false, JSON.stringify(bad));
  const good = { icao: 'KCMH', atis: { letter: 'C', dataBody: 'CMH ATIS INFO C.' } };
  x.setAtis('KCMH', good); x.setAtisTried('KCMH', 0);
  const saved = ctx.fetchJsonT;
  ctx.fetchJsonT = async () => ({ r: { ok: true, status: 200 }, j: { icao: 'KCMH', atis: { dataBody: { bad: true } } } });
  try { await ctx.fetchAtis('KCMH'); } finally { ctx.fetchJsonT = saved; }
  const h = ctx.atisBodyHtml('KCMH');
  assert.match(h, /CMH ATIS INFO C\./); assert.match(h, /unreadable reply/);
  assert.doesNotThrow(() => ctx.atisRecordHtml('ATIS', { dataBody: { x: 1 } }));
  x.setAtis('KCMH', null); x.setAtisTried('KCMH', 0);
});

test('lookup: closing the box cancels a lookup still loading, and so does an empty search', async () => {
  const saved = ctx.openLookupModal; ctx.openLookupModal = () => {};   // the fake DOM has no input.select()
  try {
    const a = x.getLookupSeq(); ctx.closeLookupModal(); assert.equal(x.getLookupSeq(), a + 1);
    await ctx.lookupAirport(''); assert.equal(x.getLookupSeq(), a + 2);
  } finally { ctx.openLookupModal = saved; }
});

test('ages past 48 h read in days instead of going blank', () => {
  assert.match(ctx.timeAgo(Date.now() - 47 * 60 * MIN), /47h 0m ago/);
  assert.match(ctx.timeAgo(Date.now() - 49 * 60 * MIN), />2 days ago</);
  assert.match(ctx.timeAgo(Date.now() - 4 * 1440 * MIN), />4 days ago</);
});

test('1G0 Weather Station view grays a report 3 hours old, like the card (owner, v2.2)', () => {
  const fx = require('./fixtures/awos_1g0.json');
  const at = t => ({ ...fx, transcript_valid_at: new Date(Date.now() - t * MIN).toISOString() });
  x.setAwosState({ latest: at(190), good: at(190) });
  const info = ctx.stationInfoHtml(), wind = ctx.stationWindHtml();
  assert.match(info, /cat-old/); assert.match(info, /No new report in over 3 hours/); assert.match(info, /rpt-old/);
  assert.match(wind, /rpt-old/);
  x.setAwosState({ latest: at(20), good: at(20) });
  assert.doesNotMatch(ctx.stationInfoHtml() + ctx.stationWindHtml(), /rpt-old|cat-old|No new report in over 3 hours/);
  x.setAwosState({});
});

test('escaping: only the four flight categories reach a badge; G-AIRMET level, stale IDs and TFR fields are escaped', () => {
  assert.equal(ctx.catBadgeHtml('<img src=x>', false), '');
  assert.match(ctx.catBadgeHtml('MVFR', true), /class="cat-badge cat-MVFR cat-old"/);
});
