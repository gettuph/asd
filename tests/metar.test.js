'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ctx } = require('./harness');
const { getCeil, skyDesc, getCat, fmtAlt, fmtDA, fmtWind, fmtTemp, esc } = ctx;

// ---- ceilings and sky ------------------------------------------------------------
test('getCeil: BKN/OVC/VV/OVX are ceilings, FEW/SCT are not', () => {
  assert.equal(getCeil([{ cover: 'FEW', base: 1500 }, { cover: 'SCT', base: 2500 }]), null);
  assert.equal(getCeil([{ cover: 'SCT', base: 2500 }, { cover: 'BKN', base: 3800 }]), 3800);
  assert.equal(getCeil([{ cover: 'OVC', base: 900 }]), 900);
  assert.equal(getCeil([{ cover: 'VV', base: 200 }]), 200);
  assert.equal(getCeil([{ cover: 'OVX', base: 200 }]), 200, 'AWC JSON uses OVX for indefinite ceiling');
  assert.equal(getCeil([]), null);
  assert.equal(getCeil(null), null);
});

test('skyDesc: wording for clear, layers, ceilings, indefinite', () => {
  assert.equal(skyDesc([]), 'Clear');
  assert.equal(skyDesc([{ cover: 'CLR' }]), 'Clear below 12,000 ft');
  assert.equal(skyDesc([{ cover: 'FEW', base: 5500 }]), 'Few at 5500 ft');
  assert.equal(skyDesc([{ cover: 'SCT', base: 2500 }, { cover: 'BKN', base: 3800 }]), 'Scattered at 2500 ft, broken ceiling at 3800 ft');   // v1.66 names the ceiling
  assert.equal(skyDesc([{ cover: 'BKN', base: 800 }]), 'Broken ceiling at 800 ft');
  assert.equal(skyDesc([{ cover: 'OVX', base: 200 }]), 'Indefinite ceiling at 200 ft');
});

// ---- flight category -------------------------------------------------------------
test('getCat thresholds', () => {
  assert.equal(getCat(10, 5000), 'VFR');
  assert.equal(getCat(6, 3100), 'VFR');
  assert.equal(getCat(5, 5000), 'MVFR');
  assert.equal(getCat(10, 3000), 'MVFR');
  assert.equal(getCat(3, 5000), 'MVFR');
  assert.equal(getCat(2.5, 5000), 'IFR');
  assert.equal(getCat(10, 900), 'IFR');
  assert.equal(getCat(10, 500), 'IFR');
  assert.equal(getCat(0.75, 5000), 'LIFR');
  assert.equal(getCat(10, 400), 'LIFR');
  assert.equal(getCat(null, null), 'VFR', 'missing data is treated as unlimited');
});

test('getCat tolerates the "10+" visibility string AWC returns', () => {
  assert.equal(getCat('10+', 5000), 'VFR');
});

// ---- altimeter -------------------------------------------------------------------
test('fmtAlt converts hPa to inches of mercury and passes inHg through', () => {
  assert.equal(fmtAlt(1013.25), '29.92" Hg');
  assert.equal(fmtAlt(1009.2), '29.80" Hg');
  assert.equal(fmtAlt(29.97), '29.97" Hg');
  assert.equal(fmtAlt(null), '—');
  assert.equal(fmtAlt(0), '—');
});

// ---- density altitude ------------------------------------------------------------
test('fmtDA: standard day at sea level is ~0 ft', () => {
  assert.ok(Math.abs(fmtDA(15, 1013.25, 0)) <= 5, String(fmtDA(15, 1013.25, 0)));
});
test('fmtDA: KTOL (206 m) hot day', () => {
  // PA = (29.92-29.92)*1000 + 676 = 676; ISA = 15 - 1.35 = 13.65; DA = 676 + 120*(30-13.65) = 2638
  const da = fmtDA(30, 1013.25, 206);
  assert.ok(Math.abs(da - 2638) <= 5, `got ${da}`);
});
test('fmtDA: low pressure raises DA', () => {
  assert.ok(fmtDA(15, 1000, 206) > fmtDA(15, 1013.25, 206));
});
test('fmtDA: missing inputs → null', () => {
  assert.equal(fmtDA(null, 1013, 206), null);
  assert.equal(fmtDA(15, null, 206), null);
  assert.equal(fmtDA(15, 1013, null), null);
});

// ---- wind / temperature text -----------------------------------------------------
test('fmtWind', () => {
  assert.equal(fmtWind({ wdir: 220, wspd: 11 }), '220° at 11 kt');
  assert.equal(fmtWind({ wdir: 40, wspd: 7 }), '040° at 7 kt');
  assert.equal(fmtWind({ wdir: 220, wspd: 11, wgst: 21 }), '220° at 11 kt, gusting 21 kt');
  assert.equal(fmtWind({ wdir: 'VRB', wspd: 3 }), 'Variable at 3 kt');
  assert.equal(fmtWind({ wdir: 0, wspd: 0 }), 'Calm');
  assert.equal(fmtWind(null), 'Calm');
});
test('fmtTemp shows C and F; negatives come through signed', () => {
  assert.equal(fmtTemp(14.4), '14.4°C (58°F)');
  assert.equal(fmtTemp(-5), '-5°C (23°F)');
  assert.equal(fmtTemp(null), '—');
});

// ---- escaping --------------------------------------------------------------------
test('esc escapes &, <, >, "', () => {
  assert.equal(esc('<b a="1">&</b>'), '&lt;b a=&quot;1&quot;&gt;&amp;&lt;/b&gt;');
  assert.equal(esc(null), '');
});

// v1.66: a few or scattered layer below a ceiling names the ceiling too (the lowest BKN/OVC/VV)
test('skyDesc names the ceiling above a few or scattered layer', () => {
  assert.equal(skyDesc([{ cover: 'FEW', base: 2900 }, { cover: 'OVC', base: 25000 }]), 'Few at 2900 ft, overcast ceiling at 25000 ft');
  assert.equal(skyDesc([{ cover: 'SCT', base: 2500 }, { cover: 'BKN', base: 3800 }, { cover: 'OVC', base: 6000 }]), 'Scattered at 2500 ft, broken ceiling at 3800 ft');
  assert.equal(skyDesc([{ cover: 'FEW', base: 300 }, { cover: 'VV', base: 500 }]), 'Few at 300 ft, indefinite ceiling at 500 ft');
  assert.equal(skyDesc([{ cover: 'FEW', base: 1000 }, { cover: 'SCT', base: 2500 }]), 'Few at 1000 ft', 'no ceiling: lowest layer only');
  assert.equal(skyDesc([{ cover: 'BKN', base: 800 }, { cover: 'OVC', base: 2000 }]), 'Broken ceiling at 800 ft', 'lowest layer is the ceiling');
  assert.equal(skyDesc([{ cover: 'OVC', base: 9000 }, { cover: 'FEW', base: 1500 }, { cover: 'BKN', base: 4000 }]), 'Few at 1500 ft, broken ceiling at 4000 ft', 'layers out of order');
});

// v1.66: the Bowling Green high/low refreshes at 00:01 local, including daylight-saving nights
test('msToBGMidnight lands on 00:01 America/New_York', () => {
  const at = t => { const ms = ctx.msToBGMidnight(Date.parse(t)); return [new Date(Date.parse(t) + ms).toLocaleString('en-US', { timeZone: 'America/New_York', hourCycle: 'h23' }), Math.round(ms / 60000)]; };
  assert.deepEqual(at('2026-12-04T04:59:00Z'), ['12/4/2026, 00:01:00', 2]);
  assert.deepEqual(at('2026-12-04T05:00:30Z'), ['12/4/2026, 00:01:00', 1], 'just after midnight: still today');
  assert.deepEqual(at('2026-12-04T05:01:30Z')[0], '12/5/2026, 00:01:00');
  assert.deepEqual(at('2026-07-04T12:00:00Z')[0], '7/5/2026, 00:01:00', 'summer (EDT)');
  assert.deepEqual(at('2026-03-08T06:30:00Z')[0], '3/9/2026, 00:01:00', 'spring-forward day');
  assert.deepEqual(at('2026-11-01T04:30:00Z')[0], '11/2/2026, 00:01:00', 'fall-back day');
});
