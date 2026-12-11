'use strict';
// v1.71: reports 3 h or older are grayed out with a gray category badge and a one-line note;
// the header drops KTOL's weather once KTOL's report is that old.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ctx, x } = require('./harness');

const MIN = 60000;
const zulu = ms => { const d = new Date(ms); return `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const metar = agoMin => {
  const t = Date.now() - agoMin * MIN;
  return { icaoId: 'KFDY', obsTime: Math.round(t / 1000), rawOb: `KFDY ${String(new Date(t).getUTCDate()).padStart(2, '0')}${zulu(t)}Z AUTO 22006KT 8SM -RA CLR M02/M03 A3018`,
    fltCat: 'VFR', wdir: 220, wspd: 6, visib: 8, clouds: [{ cover: 'CLR' }], temp: -2, dewp: -3, altim: 1022, elev: 248 };
};
const APT = icao => x.AIRPORTS.find(a => a.icao === icao);

test('isOldReport: cutoff is 3 hours', () => {
  const now = Date.now();
  assert.equal(ctx.OLD_REPORT_MIN, undefined, 'const is script-scoped, checked through isOldReport');
  assert.equal(ctx.isOldReport(now - 179 * MIN, now), false);
  assert.equal(ctx.isOldReport(now - 180 * MIN, now), true);
  assert.equal(ctx.isOldReport(Math.round((now - 200 * MIN) / 1000), now), true, 'seconds, as AWC obsTime');
  assert.equal(ctx.isOldReport(null, now), false);
});

test('METAR card: under 3 h is normal; 3 h+ is grayed with a gray badge and the note', () => {
  const fresh = ctx.renderAirportCard(APT('KFDY'), metar(170), null);
  assert.ok(!/rpt-old|cat-old|No new report in over 3 hours/.test(fresh));
  const old = ctx.renderAirportCard(APT('KFDY'), metar(181), null);
  assert.match(old, /class="cat-badge cat-VFR cat-old"/);
  assert.match(old, /<p class="old-note">No new report in over 3 hours<\/p><div class="rpt-old"><div class="raw-metar">KFDY/);
  assert.match(old, /<div class="rpt-old" style="margin-top:6px;display:grid/, 'runway sketch grayed');
  assert.equal((old.match(/No new report in over 3 hours/g) || []).length, 1);
});

test('1G0 card and briefing pane: 3 h+ grays the decoded lines, transcript and badge; notice and attribution stay normal', () => {
  const t = Date.now() - 190 * MIN;
  const tx = `Altimeter unverified. WOOD COUNTY AIRPORT AWOS, ${zulu(t)} Z, wind 150 at 5, visibility 10, clear below 12000, temperature 6, dew point 1, altimeter 3020.`;
  const d = { icao: '1G0', transcript: tx, transcript_id: 1, transcript_valid_at: new Date(t).toISOString(), call_status: 'ready', has_audio: true,
    notice: 'Unofficial. Not for operational use. Confirm on frequency.', official: false };
  x.setAwosState({ latest: d, good: d });
  const html = ctx.renderAwosCard(APT('1G0'));
  assert.match(html, /cat-old/);
  assert.match(html, /<p class="old-note">No new report in over 3 hours<\/p>/);
  assert.match(html, /<div class="rpt-old"><div class="awos-label">/);
  assert.match(html, /<div class="awos-text rpt-old">1G0 AWOS/);
  assert.match(html, /<div class="atis-notice awos-notice">⚠️ Unofficial/, 'notice not inside a grayed element');
  assert.match(html, /data-awos-play/, 'Play recording still offered');
  const brief = ctx.briefAwosHtml();
  assert.match(brief.body, /cat-old/);
  assert.match(brief.body, /No new report in over 3 hours<\/p><div class="rpt-old"><div class="raw-metar">1G0/);
  assert.ok(!/rpt-old/.test(brief.foot));
  // fresh report: none of it
  const f = { ...d, transcript: tx.replace(zulu(t), zulu(Date.now() - 5 * MIN)), transcript_valid_at: new Date(Date.now() - 5 * MIN).toISOString() };
  x.setAwosState({ latest: f, good: f });
  assert.ok(!/rpt-old|cat-old|old-note/.test(ctx.renderAwosCard(APT('1G0'))));
  x.setAwosState({});
});

test('header: KTOL report 3 h+ old gives no weather effects; under 3 h it still drives them', () => {
  const k = agoMin => ({ ...metar(agoMin), icaoId: 'KTOL', rawOb: metar(agoMin).rawOb.replace('KFDY', 'KTOL') });
  const saved = x.getWeatherData();
  x.setWeatherData({ ...saved, metars: [k(200)] });
  assert.equal(ctx.headerMetar(), null);
  x.setWeatherData({ ...saved, metars: [k(30)] });
  assert.equal(ctx.headerMetar().icaoId, 'KTOL');
  x.setWeatherData(saved);
});
