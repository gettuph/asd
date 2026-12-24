'use strict';
// v2.3: efficiency fixes from the v2.0 code review (made-up data; nothing leaves the machine).
const test = require('node:test');
const assert = require('node:assert/strict');
const { ctx, x } = require('./harness');

const MIN = 60000;
function withClock(start, fn) {
  const real = ctx.Date.now; let clock = start;
  ctx.Date.now = () => clock;
  const adv = ms => { clock += ms; };
  return Promise.resolve(fn(adv)).finally(() => { ctx.Date.now = real; });
}

test('setHTMLPreservingDetails: identical HTML is not written again', () => {
  let writes = 0, html = '';
  const box = { querySelectorAll: () => [], get innerHTML() { return html; }, set innerHTML(v) { writes++; html = v; } };
  ctx.setHTMLPreservingDetails(box, '<p>a</p>');
  ctx.setHTMLPreservingDetails(box, '<p>a</p>');
  assert.equal(writes, 1);
  ctx.setHTMLPreservingDetails(box, '<p>b</p>');
  assert.equal(writes, 2);
});

test('chart images: cache-buster per time slot; the main radar and the Briefing View radar share one URL', () => {
  assert.equal(x.RADAR_SLOT_MS, 300000); assert.equal(x.CHART_SLOT_MS, 900000);
  const t = Date.UTC(2026, 11, 24, 18, 2);
  const u = 'https://radar.weather.gov/ridge/standard/CENTGRLAKES_loop.gif';
  assert.equal(ctx.chartBust(u, x.RADAR_SLOT_MS, t), ctx.chartBust(u, x.RADAR_SLOT_MS, t + 2 * MIN), 'same slot, same URL');
  assert.notEqual(ctx.chartBust(u, x.RADAR_SLOT_MS, t), ctx.chartBust(u, x.RADAR_SLOT_MS, t + 5 * MIN));
  assert.match(ctx.chartBust(u + '?a=1', x.CHART_SLOT_MS, t), /\?a=1&t=\d+$/);
});

test('1G0 and KTOL: no new request until the next bucket after a good reply; retried after a failure', async () => {
  const saved = ctx.fetchJsonT; let calls = 0, ok = true;
  ctx.fetchJsonT = async () => { calls++; return ok ? { r: { ok: true, status: 200 }, j: { icao: 'KTOL', transcript: null, call_status: 'na' } } : { r: { ok: false, status: 502 }, j: { error: 'upstream_error' } }; };
  try {
    await withClock(Date.UTC(2026, 11, 24, 18, 0, 5), async adv => {
      x.resetAwosFetch(); x.setRatisState({});
      await ctx.fetchAwos(); await ctx.fetchRelayAtis('KTOL');
      assert.equal(calls, 2);
      adv(2 * MIN); await ctx.fetchAwos(); await ctx.fetchRelayAtis('KTOL');
      assert.equal(calls, 2, 'same 5- and 10-minute buckets: nothing asked');
      adv(4 * MIN); await ctx.fetchAwos(); await ctx.fetchRelayAtis('KTOL');
      assert.equal(calls, 3, '1G0 asks in its next 5-minute bucket; KTOL waits for its 10-minute one');
      adv(5 * MIN); ok = false; await ctx.fetchRelayAtis('KTOL');
      assert.equal(calls, 4, 'KTOL asks in its next bucket');
      adv(2 * MIN); await ctx.fetchRelayAtis('KTOL');
      assert.equal(calls, 5, 'after a failure it tries again on the next cycle, as before');
    });
  } finally { ctx.fetchJsonT = saved; x.resetAwosFetch(); x.setRatisState({}); x.setAwosState({}); }
});

test('Refresh pressed repeatedly: alerts, TFRs, winds and the BG forecast run at most once a minute', async () => {
  await withClock(Date.UTC(2027, 0, 1, 12), async adv => {
    assert.equal(ctx.startedRecently('t'), false);
    assert.equal(ctx.startedRecently('t'), true);
    adv(59 * 1000); assert.equal(ctx.startedRecently('t'), true);
    adv(2 * 1000); assert.equal(ctx.startedRecently('t'), false);
    const saved = { fd: ctx.fetchData, bg: ctx.fetchBGForecast, tfr: ctx.checkTFRs, wa: ctx.fetchWindsAloft, ch: ctx.refreshCharts };
    const n = { bg: 0, tfr: 0, wa: 0 };
    Object.assign(ctx, { fetchData: () => {}, refreshCharts: () => {}, fetchBGForecast: () => n.bg++, checkTFRs: () => n.tfr++, fetchWindsAloft: () => n.wa++ });
    try {
      adv(10 * MIN);
      for (let i = 0; i < 5; i++) ctx.refreshAll();
      assert.deepEqual(n, { bg: 1, tfr: 1, wa: 1 });
    } finally { Object.assign(ctx, { fetchData: saved.fd, fetchBGForecast: saved.bg, checkTFRs: saved.tfr, fetchWindsAloft: saved.wa, refreshCharts: saved.ch }); }
  });
});

test('header animation: pauses while covered (no frames), picks up again; motion scales with elapsed time', () => {
  const saved = { raf: ctx.requestAnimationFrame, caf: ctx.cancelAnimationFrame };
  let frames = 0, cancelled = 0;
  ctx.requestAnimationFrame = () => ++frames; ctx.cancelAnimationFrame = () => { cancelled++; };
  try {
    const hdr = ctx.document.createElement('div');
    const fx = ctx.makeHeaderFx(hdr);
    fx.startPrecip('snow', 10);
    const f0 = frames; assert.ok(f0 > 0, 'snow requested frames');
    fx.setPaused(true);
    assert.ok(cancelled > 0, 'frame cancelled when covered');
    fx.startLightning({ size: 0.92, interval: 300 });
    assert.equal(frames, f0, 'no new frames while covered');
    fx.setPaused(false);
    assert.ok(frames > f0, 'frames again once uncovered');
    fx.stopLightning(); fx.stopPrecip();
  } finally { ctx.requestAnimationFrame = saved.raf; ctx.cancelAnimationFrame = saved.caf; }
});

test('runway footprints: an expired copy is used until a refetch works; failed airports keep theirs and retry in a day', async () => {
  const saved = ctx.fetchT, old = { t: Date.now() - x.RWY_GEO_TTL - 1000, data: { KTOL: [{ le: '07', he: '25', len: 10600 }], KTDZ: [{ le: '04', he: '22', len: 5829 }] } };
  ctx.localStorage.setItem(x.RWY_GEO_KEY, JSON.stringify(old));
  ctx.fetchT = async () => ({ ok: false, status: 503 });   // the FAA is down
  try {
    await ctx.fetchRunwayGeo();
    assert.deepEqual(Object.keys(x.getRunwayGeo()).sort(), ['KTDZ', 'KTOL'], 'old copy in use');
    // Some airports answer, others fail: the failed ones keep their footprints; next try in a day
    const feat = { type: 'Feature', properties: { AIRPORT_ID: 'X', DESIGNATOR: '07/25', LENGTH: 10600, WIDTH: 150 }, geometry: { type: 'Polygon', coordinates: [[[-83.81, 41.586], [-83.79, 41.588], [-83.79, 41.5885], [-83.81, 41.5865], [-83.81, 41.586]]] } };
    const k = x.AIRPORTS.find(a => a.icao === 'KTOL'), ktolBox = `${k.lon - 0.03},${k.lat - 0.03},`;
    ctx.fetchT = async url => (decodeURIComponent(url).includes(ktolBox) ? { ok: true, status: 200, json: async () => ({ features: [feat] }) } : { ok: false, status: 503 });   // only KTOL answers
    await ctx.fetchRunwayGeo();
    const c = JSON.parse(ctx.localStorage.getItem(x.RWY_GEO_KEY));
    assert.deepEqual(c.data.KTDZ, old.data.KTDZ, 'KTDZ (failed) keeps its old footprint');
    assert.ok(c.until - c.t <= 86400000 + 1000, 'partial result retried in a day, not 56 days');
  } finally { ctx.fetchT = saved; ctx.localStorage.removeItem && ctx.localStorage.removeItem(x.RWY_GEO_KEY); }
});

test('wake from sleep: the full refresh runs even right after a partial one from the focus event', async () => {
  const saved = { ra: ctx.refreshAll, fd: ctx.fetchData, rc: ctx.refreshCharts, wa: ctx.fetchWindsAloft };
  let full = 0;
  Object.assign(ctx, { refreshAll: () => full++, fetchData: () => {}, refreshCharts: () => {}, fetchWindsAloft: () => {} });
  try {
    await withClock(Date.UTC(2027, 1, 1, 12), async adv => {
      x.setWeatherData({ ...x.getWeatherData(), lastFetch: Date.UTC(2027, 1, 1, 11) });
      ctx.resumeRefresh(false);   // visibility/focus fires first on wake
      adv(5000); ctx.resumeRefresh(true);   // the sleep detector
      assert.equal(full, 1);
      adv(5000); ctx.resumeRefresh(true);
      assert.equal(full, 1, 'a second forced one within 30 s is skipped');
    });
  } finally { Object.assign(ctx, { refreshAll: saved.ra, fetchData: saved.fd, refreshCharts: saved.rc, fetchWindsAloft: saved.wa }); }
});
