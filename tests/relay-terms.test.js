'use strict';
// v2.1: ATIS Relay terms (AGENTS rule 13) on the page: new warnings are never hidden behind a kept report,
// D-ATIS is dropped 24 h after it arrived, and an affirmative `official` flag shows on D-ATIS too.
// Made-up replies only (ATIS Relay's terms forbid keeping an archive).
const test = require('node:test');
const assert = require('node:assert/strict');
const { ctx, x } = require('./harness');

const fx1g0 = require('./fixtures/awos_1g0.json');
const fxDtw = require('./fixtures/atis_kdtw.json');
const APT1 = () => x.AIRPORTS.find(a => a.icao === '1G0');
// A reply with no transcript that carries new messages from ATIS Relay
const empty = { icao: '1G0', transcript: null, transcript_id: null, call_status: 'na', has_audio: false,
  notice: 'Station feed interrupted. Confirm on frequency.', warning: 'Station offline', official: false };

test('relayMsgs: notice (when not the standard one) and unknown text fields from both replies, no repeats', () => {
  const a = { notice: 'Unofficial. Not for operational use. Confirm on frequency.', warning: 'Altimeter unverified', transcript: 'x' };
  const b = { notice: 'Station feed interrupted.', warning: 'Altimeter unverified', extra: 'Station offline', call_status: 'na' };
  assert.deepEqual([...ctx.relayMsgs(a, b)], ['Altimeter unverified', 'Station feed interrupted.', 'Station offline']);
  assert.deepEqual([...ctx.relayMsgs(null, undefined)], []);
});

test('1G0 card, Briefing View and Weather Station show a new warning while keeping the last report', () => {
  // Report time 10 min ago (the fixture's own date is weeks old and would be dropped after 24 h)
  const good = { ...fx1g0, transcript_valid_at: new Date(Date.now() - 10 * 60000).toISOString() };
  x.setAwosState({ latest: empty, good });
  const card = ctx.renderAwosCard(APT1());
  const brief = ctx.briefAwosHtml().body;
  const stn = ctx.stationInfoHtml();
  for (const [name, h] of [['card', card], ['briefing', brief], ['station', stn]]) {
    assert.match(h, /Station offline/, `${name}: new warning shown`);
    assert.match(h, /Station feed interrupted\. Confirm on frequency\./, `${name}: new notice shown`);
    assert.match(h, /13003KT|130° magnetic at 3 kt|wind 130 at 3/, `${name}: the last report is kept`);
    assert.match(h, /Altimeter unverified/, `${name}: the kept report's own warnings stay too`);
  }
  x.setAwosState({});
});

test('KTOL ATIS panel shows a new warning while keeping the last transcript', () => {
  const good = { icao: 'KTOL', transcript: 'TOLEDO EXPRESS airport INFO Q, 1853 Z.', transcript_letter: 'Q', transcript_id: 70001,
    call_status: 'ready', has_audio: true, notice: 'Unofficial. Not for operational use. Confirm on frequency.', official: false };
  x.setRatisState({ latest: { ...empty, icao: 'KTOL' }, good, first: Date.now() - 5 * 60000 });
  const h = ctx.ratisBodyHtml('KTOL');
  assert.match(h, /INFO Q/); assert.match(h, /Station offline/); assert.match(h, /Station feed interrupted/); assert.match(h, /Status: na/);
  x.setRatisState({});
});

test('D-ATIS: shown up to 24 h after it arrived, then dropped (summary and body), even after a failed refresh', () => {
  const H = 3600e3;
  x.setAtis('KDTW', fxDtw, 'ATIS Relay not responding', Date.now() - 23 * H);
  assert.match(ctx.atisSummary('KDTW'), /D-ATIS — (Arrival|Departure|Information)/);
  assert.match(ctx.atisBodyHtml('KDTW'), /Couldn't refresh D-ATIS/);
  x.setAtis('KDTW', fxDtw, 'ATIS Relay not responding', Date.now() - 25 * H);
  assert.equal(ctx.atisSummary('KDTW'), 'D-ATIS — arrival &amp; departure');
  const body = ctx.atisBodyHtml('KDTW');
  assert.doesNotMatch(body, /DTW DEP INFO/); assert.match(body, /D-ATIS unavailable right now/);
  assert.equal(x.getAtis('KDTW'), undefined, 'removed from memory, not only hidden');
  x.setAtis('KDTW', null);
});

test('D-ATIS: "Marked official by ATIS Relay" only when official is true; letters are escaped', () => {
  x.setAtis('KCMH', { icao: 'KCMH', atis: { letter: 'C', dataBody: 'CMH ATIS INFO C 1953Z.' }, official: false });
  assert.doesNotMatch(ctx.atisBodyHtml('KCMH'), /Marked official/);
  x.setAtis('KCMH', { icao: 'KCMH', atis: { letter: 'C', dataBody: 'CMH ATIS INFO C 1953Z.' }, official: true });
  const h = ctx.atisBodyHtml('KCMH');
  assert.match(h, /Marked official by ATIS Relay/); assert.match(h, /NOT FOR OPERATIONAL USE/); assert.match(h, /Unofficial\. Not for operational use\. Confirm on frequency\./);
  x.setAtis('KCMH', { icao: 'KCMH', atis: { letter: '<b>', dataBody: 'x' } });
  assert.equal(ctx.atisSummary('KCMH'), 'D-ATIS — Information &lt;b&gt;');
  x.setAtis('KCMH', null);
});
