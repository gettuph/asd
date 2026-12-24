'use strict';
// The header animation and background react to the METAR *body* only. Remarks (TSNO, LTG DSNT, etc.)
// are never weather (owner, v2.2; AGENTS rule 3); "TS" or "CB" in the body means thunderstorm at the station.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ctx } = require('./harness');

function detect(rawOb) {
  const calls = { precip: null, stopPrecip: false, ltg: null, stopLtg: false };
  ctx.startPrecip = (type, n) => { calls.precip = { type, n }; };
  ctx.stopPrecip = () => { calls.stopPrecip = true; };
  ctx.startLightning = cfg => { calls.ltg = cfg; };
  ctx.stopLightning = () => { calls.stopLtg = true; };
  ctx.applyHeaderTheme({ rawOb, icaoId: 'KTOL' });
  return calls;
}

test('rain in body → rain; light vs heavy sets particle count', () => {
  assert.equal(detect('METAR KTOL 051652Z 22011KT 3SM -RA BR OVC008 14/12 A2980 RMK AO2').precip.type, 'rain');
  assert.ok(detect('METAR KTOL 051652Z 22011KT 3SM -RA OVC008 14/12 A2980 RMK AO2').precip.n <
            detect('METAR KTOL 051652Z 22011KT 1SM +RA OVC008 14/12 A2980 RMK AO2').precip.n);
});
test('snow in body → snow', () => {
  assert.equal(detect('METAR KTOL 051652Z 36011KT 1/2SM SN OVC005 M02/M04 A2990 RMK AO2').precip.type, 'snow');
});
test('no weather → precipitation stopped', () => {
  const c = detect('METAR KTOL 101752Z 25004KT 10SM CLR 17/06 A3000 RMK AO2 SLP161');
  assert.equal(c.precip, null); assert.equal(c.stopPrecip, true);
});
test('remarks never trigger precipitation (TSNO, SNINCR-style tokens, RA in RMK)', () => {
  assert.equal(detect('METAR KTOL 051652Z 22011KT 10SM CLR 14/06 A2980 RMK AO2 TSNO').precip, null);
  assert.equal(detect('METAR KTOL 051652Z 22011KT 10SM CLR 14/06 A2980 RMK AO2 RAB05E20').precip, null);
  assert.equal(detect('METAR KTOL 051652Z 22011KT 10SM CLR 14/06 A2980 RMK AO2 SNINCR 1/3').precip, null);
});

test('TS or CB in the body → station lightning (largest, most frequent)', () => {
  const c = detect('SPECI KTOL 110403Z 24013KT 10SM TS FEW055 SCT110 24/21 A2997 RMK AO2 LTG DSNT ALQDS');
  assert.ok(c.ltg, 'lightning started');
  assert.ok(c.ltg.size >= 0.9);
  assert.ok(detect('METAR KTOL 110353Z 24013KT 10SM FEW055CB 24/21 A2997 RMK AO2').ltg, 'CB in the sky group');
});
// Owner, v2.2: remarks are never weather (AGENTS rule 3), so lightning remarks no longer start bolts
test('lightning remarks (LTG DSNT, VC, FRQ, OCNL, CONT) and TSNO / TSE15 → no lightning', () => {
  for (const rmk of ['LTG DSNT W', 'LTG VC NE', 'FRQ LTGICCG VC', 'OCNL LTG DSNT', 'CONT LTG', 'TSNO', 'TSB05E15', 'CB DSNT S', 'TCU DSNT NW']) {
    const c = detect(`METAR KTOL 110353Z 24013KT 10SM FEW055 24/21 A2997 RMK AO2 ${rmk}`);
    assert.equal(c.ltg, null, rmk); assert.equal(c.stopLtg, true, rmk);
  }
});
// The header background (gradient) reads the body only too (v2.2: "DSNT" contains "SN", "TSE15" contains "TS")
function gradient(rawOb, fltCat = 'VFR') {
  const doc = ctx.document, orig = doc.querySelector;
  const hdr = orig.call(doc, '.header');
  doc.querySelector = sel => (sel === '.header' ? hdr : orig.call(doc, sel));
  try { ctx.applyHeaderTheme({ rawOb, icaoId: 'KTOL', fltCat }); } finally { doc.querySelector = orig; }
  return hdr.style.background;
}
test('header gradient: weather in the body changes it; the same weather words in remarks do not', () => {
  const body = 'METAR KTOL 110353Z 24013KT 10SM FEW055 24/21 A2997';
  const clear = gradient(`${body} RMK AO2`);
  assert.ok(clear, 'a gradient was set');
  for (const rmk of ['LTG DSNT W', 'TCU DSNT NW', 'VISNO RWY25', 'SNE12', 'TSE15', 'CB DSNT S', 'SNINCR 1/3', 'TSNO']) {
    assert.equal(gradient(`${body} RMK AO2 ${rmk}`), clear, rmk);
  }
  assert.notEqual(gradient('METAR KTOL 110353Z 24013KT 3SM -SN FEW055 M01/M04 A2997 RMK AO2'), clear, 'snow in the body');
  assert.notEqual(gradient('METAR KTOL 110353Z 24013KT 10SM TS FEW055CB 24/21 A2997 RMK AO2'), clear, 'thunderstorm in the body');
});
test('no METAR at all does not throw', () => {
  assert.doesNotThrow(() => ctx.applyHeaderTheme(null));
});
