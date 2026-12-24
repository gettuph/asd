'use strict';
// Netlify Function netlify/functions/awos.js — exercised with a fake fetch; nothing leaves the machine.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fixture = require('./fixtures/awos_1g0.json');
const fn = require(path.join(__dirname, '..', 'netlify', 'functions', 'awos.js'));
const SIGNED = 'https://ownnav-maps.s3.us-east-2.amazonaws.com/weather_reports/1G0-test.mp3?X-Amz-Signature=abc';

// routes: url -> { status, body, headers } (or a function returning one)
function fakeFetch(routes) {
  const calls = [];
  const f = async (url, opts = {}) => {
    calls.push({ url, opts });
    let r = routes[url.split('?')[0]] || { status: 404, body: {} };
    if (typeof r === 'function') r = r(url, opts);
    const h = r.headers || {};
    return { status: r.status, ok: r.status >= 200 && r.status < 300, headers: { get: k => h[k.toLowerCase()] ?? null }, json: async () => r.body };
  };
  f.calls = calls;
  return f;
}
const AIRPORT = 'https://atisrelay.com/api/atis_relay_airport';
const AUDIO = 'https://atisrelay.com/api/audio/FAKE-TOKEN';
const okRoutes = (over = {}) => ({ [AIRPORT]: { status: 200, body: fixture }, [AUDIO]: { status: 302, body: {}, headers: { location: SIGNED } }, ...over });
async function call(qs, { routes = okRoutes(), key = 'test-key', reset = true } = {}) {
  if (reset) fn._internals.reset();
  const saved = { fetch: global.fetch, key: process.env.ATIS_RELAY_KEY };
  global.fetch = fakeFetch(routes);
  if (key == null) delete process.env.ATIS_RELAY_KEY; else process.env.ATIS_RELAY_KEY = key;
  try {
    const res = await fn.handler({ queryStringParameters: qs });
    let json = null; try { json = JSON.parse(res.body); } catch {}
    return { res, json, calls: global.fetch.calls };
  } finally { global.fetch = saved.fetch; if (saved.key == null) delete process.env.ATIS_RELAY_KEY; else process.env.ATIS_RELAY_KEY = saved.key; }
}
const bucket = () => String(Math.floor(Date.now() / 1000 / fn._internals.BUCKET_S));

test('reads 1G0 with the key in X-Api-Key and a descriptive User-Agent; never dials; key never in the reply', async () => {
  const { res, calls } = await call({ b: bucket() });
  assert.equal(res.statusCode, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://atisrelay.com/api/atis_relay_airport?icao=1G0');
  assert.equal(calls[0].opts.headers['X-Api-Key'], 'test-key');
  assert.match(calls[0].opts.headers['User-Agent'], /^ASD-BGSU\/\d+\.\d+ \(\+https:\/\/aert2800wx\.netlify\.app\)$/);
  assert.ok(!calls.some(c => /dial/.test(c.url)));
  assert.doesNotMatch(res.body, /test-key/);
});

test('passes transcript, times, status and warnings through; drops audio link and feedback token; trims airport', async () => {
  const { json } = await call({ b: bucket() });
  assert.equal(json.transcript, fixture.transcript);
  assert.equal(json.transcript_id, fixture.transcript_id);
  assert.equal(json.transcript_valid_at, fixture.transcript_valid_at);
  assert.equal(json.call_status, 'ready');
  assert.equal(json.source, fixture.source);
  assert.ok(!('audio' in json) && !('feedback_token' in json));
  assert.doesNotMatch(JSON.stringify(json), /FAKE-TOKEN|FAKE-FEEDBACK/);
  assert.equal(json.has_audio, true);
  assert.equal(json.notice, 'Unofficial. Not for operational use. Confirm on frequency.');
  assert.equal(json.official, false);
  assert.deepEqual(Object.keys(json.airport).sort(), ['city', 'elevation', 'faa_loc_id', 'latitude', 'longitude', 'name', 'state_code']);
  const extra = await call({ b: bucket() }, { routes: okRoutes({ [AIRPORT]: { status: 200, body: { ...fixture, warning: 'Station offline' } } }) });
  assert.equal(extra.json.warning, 'Station offline');
});

test('bucket: only the current 5-minute bucket (±1) is served; others are refused without calling upstream', async () => {
  const cur = Number(bucket());
  for (const b of [String(cur - 1), String(cur + 1)]) assert.equal((await call({ b })).res.statusCode, 200);
  for (const b of [String(cur + 5), 'abc', '-1']) {
    const { res, calls } = await call({ b });
    assert.equal(res.statusCode, 400); assert.equal(calls.length, 0); assert.equal(res.headers['Cache-Control'], 'no-store');
  }
});

test('cache: durable CDN cache per bucket, never more than 24 h; warm instance memo avoids a second upstream read', async () => {
  const { res } = await call({ b: bucket() });
  const s = Number(/s-maxage=(\d+)/.exec(res.headers['Netlify-CDN-Cache-Control'])[1]);
  assert.match(res.headers['Netlify-CDN-Cache-Control'], /public, durable/);
  assert.ok(s <= 600 && s <= 86400);
  const again = await call({ b: bucket() }, { reset: false });
  assert.equal(again.calls.length, 0);
});

test('429: backs off for at least Retry-After (min 60 s) and does not call again meanwhile', async () => {
  const { res, json } = await call({ b: bucket() }, { routes: okRoutes({ [AIRPORT]: { status: 429, body: {}, headers: { 'retry-after': '120' } } }) });
  assert.equal(res.statusCode, 503); assert.equal(json.error, 'rate_limited'); assert.equal(res.headers['Retry-After'], '120');
  const again = await call({ b: bucket() }, { reset: false });
  assert.equal(again.calls.length, 0); assert.equal(again.res.statusCode, 503);
  const low = await call({ b: bucket() }, { routes: okRoutes({ [AIRPORT]: { status: 429, body: {}, headers: { 'retry-after': '5' } } }) });
  assert.equal(low.json.retry_after, 60);
});

test('errors: missing key, rejected key, upstream down, 204 (no report)', async () => {
  assert.equal((await call({ b: bucket() }, { key: null })).json.error, 'not_configured');
  assert.equal((await call({ b: bucket() }, { routes: okRoutes({ [AIRPORT]: { status: 401, body: {} } }) })).json.error, 'upstream_auth');
  assert.equal((await call({ b: bucket() }, { routes: { [AIRPORT]: () => { throw new Error('down'); } } })).json.error, 'upstream_unreachable');
  const none = await call({ b: bucket() }, { routes: okRoutes({ [AIRPORT]: { status: 204, body: null } }) });
  assert.equal(none.res.statusCode, 200); assert.equal(none.json.transcript, null); assert.equal(none.json.call_status, 'na');
});

test('audio: current report only; key sent to atisrelay.com only; browser redirected to the signed file; not stored', async () => {
  const id = String(fixture.transcript_id);
  const { res, calls } = await call({ audio: id });
  assert.equal(res.statusCode, 302);
  assert.equal(res.headers.Location, SIGNED);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  const s = Number(/s-maxage=(\d+)/.exec(res.headers['Netlify-CDN-Cache-Control'])[1]);
  assert.ok(s <= 240, 'cached redirect expires well before the 5-minute signed link');
  const audioCall = calls.find(c => c.url === AUDIO);
  assert.equal(audioCall.opts.redirect, 'manual', 'the redirect is read, not followed with the key');
  assert.equal(audioCall.opts.headers['X-Api-Key'], 'test-key');
  assert.ok(!calls.some(c => c.url.startsWith('https://ownnav-maps')), 'the function never fetches the signed file');
  for (const c of calls) assert.ok(c.url.startsWith('https://atisrelay.com/'), c.url);
  assert.doesNotMatch(res.body, /test-key/);
});

test('audio: bad or old ids are refused; expired link reported', async () => {
  for (const bad of ['abc', '1;2', '', '1'.repeat(20)]) assert.equal((await call({ audio: bad })).res.statusCode, 400);
  const old = await call({ audio: '123' });
  assert.equal(old.res.statusCode, 404); assert.equal(old.json.error, 'audio_not_current');
  assert.ok(!old.calls.some(c => c.url === AUDIO));
  const gone = await call({ audio: String(fixture.transcript_id) }, { routes: okRoutes({ [AUDIO]: { status: 404, body: {} } }) });
  assert.equal(gone.res.statusCode, 404); assert.equal(gone.json.error, 'audio_expired');
  const noKey = await call({ audio: String(fixture.transcript_id) }, { key: null });
  assert.equal(noKey.json.error, 'not_configured');
});

// ---- v2.0: KTOL ATIS from the owner's community station --------------------------------------------
const ktolBody = { ...fixture, transcript: 'TOLEDO EXPRESS airport INFO Q, 1853 Z, wind 240 at 9.', transcript_letter: 'Q', transcript_id: 70001,
  transcript_valid_time: null, transcript_valid_at: null, source: 'community' };
const ktolRoutes = (over = {}) => okRoutes({ [AIRPORT]: (url) => ({ status: 200, body: /icao=KTOL$/.test(url) ? ktolBody : fixture }), ...over });
const ktolBucket = () => String(Math.floor(Date.now() / 1000 / fn._internals.RATIS_BUCKET_S));

test('KTOL: reads icao=KTOL on a 10-minute bucket; reply says KTOL; 1G0 unchanged without ?icao', async () => {
  assert.equal(fn._internals.RATIS_BUCKET_S, 600);
  const { res, json, calls } = await call({ icao: 'KTOL', b: ktolBucket() }, { routes: ktolRoutes() });
  assert.equal(res.statusCode, 200);
  assert.equal(calls[0].url, 'https://atisrelay.com/api/atis_relay_airport?icao=KTOL');
  assert.equal(json.icao, 'KTOL'); assert.equal(json.transcript_letter, 'Q'); assert.equal(json.has_audio, true);
  assert.equal(json.notice, 'Unofficial. Not for operational use. Confirm on frequency.');
  assert.ok(!('audio' in json) && !('feedback_token' in json));
  const s = Number(/s-maxage=(\d+)/.exec(res.headers['Netlify-CDN-Cache-Control'])[1]);
  assert.ok(s <= 1200 && s > 600, `bucket URL cached past its 10-minute window (${s})`);
  const g = await call({ b: bucket() }, { routes: ktolRoutes() });
  assert.equal(g.calls[0].url, 'https://atisrelay.com/api/atis_relay_airport?icao=1G0'); assert.equal(g.json.icao, '1G0');
  assert.equal((await call({ icao: 'ktol', b: ktolBucket() }, { routes: ktolRoutes() })).json.icao, 'KTOL', 'case-insensitive');
});

test('KTOL: other airports refused without calling upstream; 5-minute buckets refused for KTOL', async () => {
  for (const icao of ['KDTW', 'KFDY', '1G0X', '../x']) {
    const { res, json, calls } = await call({ icao, b: ktolBucket() });
    assert.equal(res.statusCode, 400); assert.equal(json.error, 'airport_not_supported'); assert.equal(calls.length, 0);
  }
  const five = Math.floor(Date.now() / 1000 / 300);
  const r = await call({ icao: 'KTOL', b: String(five) }, { routes: ktolRoutes() });
  assert.equal(r.res.statusCode, 400); assert.equal(r.json.error, 'bad_bucket'); assert.equal(r.calls.length, 0);
});

test('KTOL and 1G0 keep separate warm memos; a 429 on one pauses both (one key, one limit)', async () => {
  await call({ icao: 'KTOL', b: ktolBucket() }, { routes: ktolRoutes() });
  const g = await call({ b: bucket() }, { routes: ktolRoutes(), reset: false });
  assert.equal(g.calls.length, 1, '1G0 not answered from the KTOL memo'); assert.equal(g.json.icao, '1G0');
  const again = await call({ icao: 'KTOL', b: ktolBucket() }, { routes: ktolRoutes(), reset: false });
  assert.equal(again.calls.length, 0); assert.equal(again.json.icao, 'KTOL');
  await call({ icao: 'KTOL', b: ktolBucket() }, { routes: okRoutes({ [AIRPORT]: { status: 429, body: {}, headers: { 'retry-after': '120' } } }) });
  const other = await call({ b: bucket() }, { reset: false });
  assert.equal(other.res.statusCode, 503); assert.equal(other.json.error, 'rate_limited'); assert.equal(other.calls.length, 0);
});

test('KTOL audio: ?icao=KTOL&audio=ID redirects to the signed file for the current KTOL report only', async () => {
  const ok = await call({ icao: 'KTOL', audio: '70001' }, { routes: ktolRoutes() });
  assert.equal(ok.res.statusCode, 302); assert.equal(ok.res.headers.Location, SIGNED);
  assert.ok(ok.calls.some(c => c.url === 'https://atisrelay.com/api/atis_relay_airport?icao=KTOL'));
  for (const c of ok.calls) assert.ok(c.url.startsWith('https://atisrelay.com/'), c.url);
  const wrong = await call({ icao: 'KTOL', audio: String(fixture.transcript_id) }, { routes: ktolRoutes() });
  assert.equal(wrong.res.statusCode, 404); assert.equal(wrong.json.error, 'audio_not_current', 'a 1G0 id is not a KTOL recording');
});

// ---- v2.1: ATIS Relay rate limits (AGENTS rule 13: wait at least Retry-After) --------------------------
test('v2.1 recording 429: answers 503 with Retry-After and pauses later recordings and both airports', async () => {
  const id = String(fixture.transcript_id);
  const first = await call({ audio: id }, { routes: okRoutes({ [AUDIO]: { status: 429, body: {}, headers: { 'retry-after': '240' } } }) });
  assert.equal(first.res.statusCode, 503); assert.equal(first.json.error, 'rate_limited');
  assert.equal(first.res.headers['Retry-After'], '240');
  const again = await call({ audio: id }, { reset: false });
  assert.equal(again.res.statusCode, 503); assert.ok(!again.calls.some(c => c.url === AUDIO), 'no second signing call');
  assert.ok(Number(again.res.headers['Retry-After']) <= 240 && Number(again.res.headers['Retry-After']) > 200);
  const ktol = await call({ icao: 'KTOL', b: ktolBucket() }, { routes: ktolRoutes(), reset: false });
  assert.equal(ktol.res.statusCode, 503); assert.equal(ktol.calls.length, 0, 'KTOL waits too');
});

test('v2.1 a report already held is still served during a pause; Retry-After as an HTTP date is honoured', async () => {
  await call({ b: bucket() });                       // 1G0 in the warm memo
  await call({ icao: 'KTOL', b: ktolBucket() }, { routes: okRoutes({ [AIRPORT]: { status: 429, body: {}, headers: { 'retry-after': '120' } } }), reset: false });
  const g = await call({ b: bucket() }, { reset: false });
  assert.equal(g.res.statusCode, 200); assert.equal(g.calls.length, 0);
  const hour = new Date(Date.now() + 3600e3).toUTCString();
  const d = await call({ b: bucket() }, { routes: okRoutes({ [AIRPORT]: { status: 429, body: {}, headers: { 'retry-after': hour } } }) });
  assert.ok(Number(d.res.headers['Retry-After']) >= 3590, `date read as ${d.res.headers['Retry-After']} s`);
  const rs = fn._internals.retryAfterS;
  assert.equal(rs('5'), 60); assert.equal(rs(null), 60); assert.equal(rs('junk'), 60); assert.equal(rs('999999'), 86400);
});
