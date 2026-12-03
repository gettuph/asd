'use strict';
// 1G0 Weather Station view (v1.64): magnetic-up wind dial with the runway drawing, large numbers, footer notice.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ctx, x } = require('./harness');
const { parseAwos, stationDialSvg, stationReadoutHtml, stationWind } = ctx;

const T = Date.parse('2026-12-01T20:57:55Z');
const wx = s => parseAwos(`WOOD COUNTY AIRPORT AWOS, 2057 Z, weather, ${s}, visibility 10, clear below 12000, temperature 6, dew point 1, altimeter 3020.`, T);
const APT = () => x.AIRPORTS.find(a => a.icao === '1G0');
const GEO = (() => { const fx = require('./fixtures/faa_runways.json'); return ctx.parseFaaRunways(fx['1G0'].features, APT().lat, APT().lon); })();
const RWYS = x.RUNWAYS['1G0'];
// bearing (0 = up, clockwise) of a point from the dial center
const brg = (px, py) => (Math.atan2(px - x.SK.cx, -(py - x.SK.cy)) * 180 / Math.PI + 360) % 360;
const axis = (a, b) => (brg(b.x - a.x + x.SK.cx, b.y - a.y + x.SK.cy)) % 180;   // 0–180 heading of a line
const lines = svg => [...svg.matchAll(/<line class="sk-rwy[^"]*"[^>]*x1="([-\d.]+)" y1="([-\d.]+)" x2="([-\d.]+)" y2="([-\d.]+)"/g)]
  .map(m => ({ a: { x: +m[1], y: +m[2] }, b: { x: +m[3], y: +m[4] } }));
const bug = svg => { const m = /class="stn-bug" points="([-\d.]+),([-\d.]+)/.exec(svg); return m ? brg(+m[1], +m[2]) : null; };

test('dial is magnetic north up: runway 10/28 (true 090.8°) drawn at about 098°, 18/36 (true 179.4°) at about 186°', () => {
  const svg = stationDialSvg(wx('wind 240 at 16'), RWYS, GEO);
  const axes = lines(svg).map(l => axis(l.a, l.b)).sort((a, b) => a - b);
  assert.equal(axes.length, 2);
  assert.ok(Math.abs(axes[0] - 6.4) < 0.6, `18/36 at ${axes[0] + 180}`);
  assert.ok(Math.abs(axes[1] - 97.8) < 0.6, `10/28 at ${axes[1]}`);
  assert.match(svg, /aria-label="Wind dial, magnetic north up\. Wind 240° magnetic at 16 kt\."/);
  for (const n of ['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33']) assert.match(svg, new RegExp(`class="stn-numeral[^"]*"[^>]*>${n}<`));
});

test('wind pointer sits on the ring at the broadcast (magnetic) direction', () => {
  for (const d of ['240', '130', '010', '360']) {
    const b = bug(stationDialSvg(wx(`wind ${d} at 8`), RWYS, GEO));
    assert.ok(b != null && Math.abs(((b - +d) % 360 + 540) % 360 - 180) < 0.5, `wind ${d}: pointer at ${b}`);
  }
});

test('runway numbers only, no wind components; favored end in green, picked from the true wind', () => {
  const m = wx('wind 240 at 16');
  assert.equal(m.wdir, 240); assert.equal(m.wdirTrue, 233);
  const svg = stationDialSvg(m, RWYS, GEO);
  assert.doesNotMatch(svg, /Headwind|Tailwind|XW /);
  for (const n of ['10', '28', '18', '36']) assert.match(svg, new RegExp(`>${n}</text>`));
  assert.equal((svg.match(/class="sk-pill"/g) || []).length, 1, 'one favored end');
  const best = ctx.bestRunwayEnd(ctx.sketchModel(RWYS, GEO).ends, 233, 16);
  assert.match(svg, new RegExp(`class="sk-pill-text">${best}</text>`));
  assert.equal(best, '28', 'same end the card picks (true wind 233 vs 28 at 270.8 true; 36 at 359.4)');
});

test('no pointer, arrow, or components when there is no wind to show (null, calm, variable)', () => {
  for (const m of [null, wx('wind calm'), wx('wind variable at 4')]) {
    const svg = stationDialSvg(m, RWYS, GEO);
    assert.doesNotMatch(svg, /stn-bug|sk-wind-head|Headwind|Tailwind|XW |sk-pill/);
    assert.equal(lines(svg).length, 2, 'runways still drawn');
  }
  assert.equal(stationWind(wx('wind calm')).kind, 'calm');
  assert.equal(stationWind(wx('wind variable at 4')).kind, 'vrb');
  assert.equal(stationWind(null).kind, 'none');
});

test('each runway number sits at its own runway end, no leader lines, inside the numerals', () => {
  for (const d of [0, 40, 90, 130, 180, 220, 270, 310]) {
    const svg = stationDialSvg(wx(`wind ${String(d || 360).padStart(3, '0')} at 12`), RWYS, GEO);
    assert.doesNotMatch(svg, /sk-leader/);
    const ends = lines(svg).flatMap(l => [l.a, l.b]);
    const labels = [...svg.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)"[^>]*font-size[^>]*>([^<]+)<\/text>/g)].map(m => ({ x: +m[1], y: +m[2], t: m[3] }));
    assert.deepEqual(labels.map(l => l.t).sort(), ['10', '18', '28', '36']);
    for (const l of labels) {
      const near = Math.min(...ends.map(e => Math.hypot(e.x - l.x, e.y - l.y)));
      assert.ok(near < 35, `wind ${d}: ${l.t} is ${near.toFixed(1)} from the nearest runway end`);
      assert.ok(Math.hypot(l.x - x.SK.cx, l.y - x.SK.cy) < 205, `wind ${d}: ${l.t} inside the numerals`);
    }
  }
});

test('readout: large numbers as broadcast (magnetic), gust and variable range', () => {
  const r = stationReadoutHtml(wx('wind 240 at 16, gusts 24, wind variable between 210 and 270'));
  const txt = r.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  assert.equal(txt, '240° MAG 16 KT G24 KT Varying 210°–270° magnetic');
  assert.equal(stationReadoutHtml(wx('wind calm')).replace(/<[^>]+>/g, '').trim(), 'CALM');
  assert.equal(stationReadoutHtml(wx('wind variable at 4')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), 'VRB 4 KT');
  assert.equal(stationReadoutHtml(null).replace(/<[^>]+>/g, '').trim(), '—');
});

test('footer carries the ATIS Relay notice and attribution', () => {
  x.setAwosState({ latest: { icao: '1G0', transcript: 'x', call_status: 'na', transcript_valid_at: new Date().toISOString() } });
  const f = ctx.stationFootHtml();
  assert.match(f, /Unofficial\. Not for operational use\. Confirm on frequency\./);
  assert.match(f, /Data: <a href="https:\/\/atisrelay\.com"/);
  assert.match(f, /Status: na/);
  x.setAwosState({});
});
