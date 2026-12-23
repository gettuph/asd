'use strict';
// 1G0 AWOS card (v1.52): transcript parser, magnetic wind, card contents, stale cutoff.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ctx, x } = require('./harness');
const { parseAwos, awosNormalize, awosWindText, renderAwosCard, awosIsStale } = ctx;

const T = Date.parse('2026-12-01T20:57:55Z');
const P = (text, t = T) => parseAwos(text, t);
const REAL_2057 = 'Altimeter unverified. METAR unavailable. WOOD COUNTY AIRPORT AWOS, 2057 Z, weather, wind 150 at 5, visibility 10, clear below 12000, temperature 6, dew point 1, altimeter 3020.';
const REAL_2140 = 'Altimeter unverified. METAR unavailable. WOOD AWOS, 2140 Z, wind 130 at 3, visibility 10, clear below 12. Temperature 6, dew point 2, altimeter 3019.';
const GARBLED = 'Wood County airport automated weather. Wind 200 at wind. Temperature 54, dew point wind. Altimeter 3020 wind.';
const APT = () => x.AIRPORTS.find(a => a.icao === '1G0');

test('real station reports decode to a METAR-style line', () => {
  assert.equal(P(REAL_2057).rawOb, '1G0 012057Z 15005KT 10SM CLR 06/01 A3020');
  assert.equal(P(REAL_2140, Date.parse('2026-12-01T21:40:37Z')).rawOb, '1G0 012140Z 13003KT 10SM CLR 06/02 A3019');
  assert.equal(P('Wood County Airport automated weather observation 0041 Z. Wind 240 at 8. Visibility 10. Ceiling 4100 overcast. Temperature 5, dew point 1. Altimeter 3021.', Date.parse('2026-12-01T00:41:00Z')).rawOb,
    '1G0 010041Z 24008KT 10SM OVC041 05/01 A3021');
});

test('decoded fields match what the METAR cards use', () => {
  const m = P(REAL_2057);
  assert.equal(m.icaoId, '1G0');
  assert.equal(m.obsTime, Math.round(T / 1000));
  assert.equal(m.wdir, 150); assert.equal(m.wspd, 5); assert.equal(m.wgst, null);
  assert.equal(m.visib, '10+');
  assert.deepEqual(JSON.parse(JSON.stringify(m.clouds)), [{ cover: 'CLR' }]);
  assert.equal(m.temp, 6); assert.equal(m.dewp, 1);
  assert.equal(m.altim, 30.2);
  assert.equal(ctx.fmtAlt(m.altim), '30.20" Hg');
  assert.ok(Math.abs(m.elev * 3.28084 - 673) < 0.01, 'elevation in metres for fmtDA');
  assert.equal(m.fltCat, 'VFR');
});

test('garbled, conflicting, or impossible transcripts are not decoded (transcript only)', () => {
  assert.equal(P(GARBLED), null);
  assert.equal(P('wind 150 at 5. visibility 10. clear below 12000. temperature 6. dew point 1. altimeter 3020. wind 160 at 5. visibility 10. clear below 12000. temperature 6. dew point 1. altimeter 3020.'), null, 'loop repeated with a different wind');
  assert.equal(P('wind 150 at 5 visibility 10 clear below 12000 temperature 6 dew point 8 altimeter 3020'), null, 'dew point above temperature');
  // ending after the dew point with no altimeter decodes since v1.70 (altimeter marked missing); see the v1.70 test
  assert.match(P('wind 150 at 5 visibility 10 clear below 12000 temperature 6 dew point 1').rawOb, / A\/\/\/\/$/, 'no altimeter: A//// since v1.70');
  assert.equal(P('wind 150 at 5 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter'), null, 'altimeter said but no number');
  assert.equal(P('wind 150 at 5 visibility 10 temperature 6 dew point 1 altimeter 3020'), null, 'no sky condition');
  assert.equal(P('wind 155 at 5 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020'), null, 'wind direction not in tens');
  assert.equal(P('wind 150 at 5 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3520'), null, 'altimeter out of range');
  assert.equal(P('wind 150 at 5 visibility 10 broken temperature 6 dew point 1 altimeter 3020'), null, 'cover with no height');
  assert.equal(P('wind 150 at 5 gusts 4 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020'), null, 'gust below the wind speed');
  assert.equal(P(''), null);
  assert.equal(P(null), null);
});

test('sky: "SKC below 12000" reads as clear below 12000 (v1.73, 2351Z on 2026-12-22); only that exact form', () => {
  const T2 = Date.parse('2026-12-22T23:51:30Z');
  const m = P('Altimeter unverified. METAR unavailable. WOOD COUNTY AIRPORT AWOS, 2351 Z, wind 190 at 8 knots, visibility more than 10, SKC below 12000, temperature 10, dew point 6, altimeter 2987.', T2);
  assert.equal(m.rawOb, '1G0 222351Z 19008KT 10SM CLR 10/06 A2987');
  assert.equal(ctx.skyDesc(m.clouds), 'Clear below 12,000 ft');
  assert.match(P('wind 190 at 8 visibility 10 SKC below 12 temperature 10 dew point 6 altimeter 2987', T2).rawOb, / 10SM CLR /);
  assert.equal(P('wind 190 at 8 visibility 10 SKC below 9000 temperature 10 dew point 6 altimeter 2987', T2), null, 'any other height is refused');
  assert.equal(P('wind 190 at 8 visibility 10 SKC temperature 10 dew point 6 altimeter 2987', T2), null, 'bare SKC is not read');
  assert.equal(P('wind 190 at 8 visibility 10 SKC below 12000 overcast 4000 temperature 10 dew point 6 altimeter 2987', T2), null, 'clear plus a layer conflicts');
});

test('wind: calm, variable, gusts, variable between', () => {
  assert.match(P('wind calm visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020').rawOb, / 00000KT /);
  assert.match(P('wind 0 at 0 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020').rawOb, / 00000KT /);
  assert.match(P('wind variable at 4 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020').rawOb, / VRB04KT /);
  assert.match(P('wind 270 at 15 gusts 25 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020').rawOb, / 27015G25KT /);
  assert.match(P('wind 270 at 15 peak gusts to 25 knots visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020').rawOb, / 27015G25KT /);
  // v1.72: "gusting" (the 2054Z broadcast on 2026-12-12 said "wind 190 at 12, gusting 19" and the gust was dropped)
  const g = P('Altimeter unverified. METAR unavailable. WOOD COUNTY Regional AWOS, 2054 Z, wind 190 at 12, gusting 19, visibility 10, clear below 12000, temperature 14, dew point 1, altimeter 29.97.', Date.parse('2026-12-12T20:54:30Z'));
  assert.equal(g.rawOb, '1G0 122054Z 19012G19KT 10SM CLR 14/01 A2997');
  assert.equal(ctx.awosWindText(g), '190° magnetic at 12 kt, gusting 19 kt');
  assert.match(P('wind 270 at 15 gusting to 25 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020').rawOb, / 27015G25KT /);
  assert.match(P('wind 270 at 15 gust 25 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020').rawOb, / 27015G25KT /);
  assert.match(P('wind variable at 6 gusting 15 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020').rawOb, / VRB06G15KT /);
  assert.equal(P('wind 150 at 5 gusting 4 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020'), null, 'gusting below the wind speed');
  assert.match(P('wind 200 at 12, wind variable between 170 and 230, visibility 7, clear below 12000, temperature 6, dew point 1, altimeter 3020').rawOb, / 20012KT 170V230 7SM /);
  assert.match(P('wind 090 at 6 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020').rawOb, / 09006KT /);
});

test('visibility: whole, fractions, mixed, less than', () => {
  const v = t => P(`wind calm visibility ${t} clear below 12000 temperature 6 dew point 1 altimeter 3020`);
  assert.equal(v('7').visib, 7);
  assert.equal(v('1 1/2').visib, 1.5);
  assert.match(v('1 1/2').rawOb, / 1 1\/2SM /);
  assert.equal(v('1 and 1/2').visib, 1.5);
  assert.equal(v('3/4').visib, 0.75);
  assert.equal(v('three quarters').visib, 0.75);
  assert.equal(v('one half').visib, 0.5);
  const lt = v('less than 1/4');
  assert.equal(lt.visib, 0.25); assert.ok(lt.visLess); assert.match(lt.rawOb, / M1\/4SM /);
  assert.equal(lt.visText, 'Less than 1/4 SM');
  assert.equal(v('10').visText, '10+ SM');
  assert.equal(v('12'), null, 'AWOS reports at most 10');
});

test('sky: layers, ceiling, clear, indefinite ceiling / vertical visibility', () => {
  const s = t => P(`wind calm visibility 10 ${t} temperature 6 dew point 1 altimeter 3020`);
  assert.match(s('few 800, ceiling 1500 broken, overcast 3000').rawOb, / FEW008 BKN015 OVC030 /);
  assert.match(s('few at 2500 4100 broken').rawOb, / FEW025 BKN041 /);
  assert.match(s('scattered 2500 broken 4000').rawOb, / SCT025 BKN040 /);
  assert.match(s('sky clear below 12000').rawOb, / CLR /);
  assert.match(s('ceiling eight hundred overcast').rawOb, / OVC008 /);
  assert.match(s('clear below one two thousand').rawOb, / CLR /);
  assert.match(s('indefinite ceiling 200').rawOb, / VV002 /);
  assert.match(s('sky obscured vertical visibility 100').rawOb, / VV001 /);
  assert.equal(s('ceiling 1500 broken').fltCat, 'MVFR');
  assert.equal(s('ceiling 800 overcast').fltCat, 'IFR');
  assert.equal(s('indefinite ceiling 200').fltCat, 'LIFR');
  assert.equal(s('broken 4000 scattered 2500'), null, 'layers out of order');
});

test('temperature and dew point below zero; spoken numbers', () => {
  const m = P('wind calm visibility 10 clear below 12000 temperature minus 2 dew point minus 3 altimeter 2992');
  assert.equal(m.temp, -2); assert.equal(m.dewp, -3); assert.match(m.rawOb, / M02\/M03 A2992$/);
  assert.equal(P('wind calm visibility 10 clear below 12000 temperature -2 dew point -3 altimeter 2992').temp, -2);
  const w = P('wind two seven zero at one five. visibility one zero. ceiling four thousand one hundred overcast. temperature one two, dew point zero five. altimeter two niner niner two.');
  assert.equal(w.rawOb.replace(/^1G0 \d{6}Z /, ''), '27015KT 10SM OVC041 12/05 A2992');
  assert.equal(awosNormalize('clear below one two thousand').trim(), 'clear below 12000');
  assert.equal(awosNormalize('2 thousand 500 overcast').trim(), '2500 overcast');
  assert.equal(awosNormalize('ceiling one two thousand, four thousand one hundred').trim(), 'ceiling 12000 4100');
  assert.equal(awosNormalize('altimeter 30.20').trim(), 'altimeter 30.20');
  assert.equal(P('wind calm visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 30.20').altim, 30.2);
});

test('present weather, thunderstorm, lightning', () => {
  const w = t => P(`wind calm visibility 2 ${t} ceiling 900 overcast temperature 6 dew point 5 altimeter 3000`);
  assert.equal(w('light rain mist').wxString, '-RA BR');
  assert.equal(w('heavy snow').wxString, '+SN');
  assert.equal(w('freezing rain').wxString, 'FZRA');
  assert.equal(w('light drizzle fog').wxString, '-DZ FG');
  assert.equal(w('haze').wxString, 'HZ');
  assert.equal(w('unknown precipitation').wxString, 'UP');
  assert.equal(w('thunderstorm heavy rain').wxString, '+TSRA');
  assert.equal(w('thunderstorm').wxString, 'TS');
  assert.match(P('wind calm visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020 lightning distant west').rawOb, / RMK LTG DSNT W$/);
});

test('missing sensors read cleanly as missing', () => {
  const m = P('wind missing. visibility missing. sky condition missing. temperature missing. dew point missing. altimeter 3010.');
  assert.ok(m);
  assert.equal(m.rawOb.replace(/^1G0 \d{6}Z /, ''), '/////KT ////SM /// ///// A3010');
  assert.equal(m.fltCat, null, 'no category without visibility and sky');
  assert.equal(awosWindText(m), 'Wind missing');
});

test('magnetic wind: shown as broadcast, converted to true (7° W) for the runway sketch', () => {
  const m = P(REAL_2057);
  assert.equal(awosWindText(m), '150° magnetic at 5 kt');
  assert.equal(m.wdirTrue, 143);
  assert.equal(P('wind 360 at 5 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020').wdirTrue, 353);
  assert.equal(P('wind 010 at 5 visibility 10 clear below 12000 temperature 6 dew point 1 altimeter 3020').wdirTrue, 3);
  const html = renderAwosCard(APT());   // state from the next tests is not set yet: loading
  assert.match(html, /Loading 1G0 AWOS/);
});

// ---- card ----------------------------------------------------------------------------------
const reply = (over = {}) => ({ icao: '1G0', transcript: REAL_2057, transcript_id: 56349, transcript_valid_at: new Date(Date.now() - 6 * 60000).toISOString(),
  call_status: 'ready', source: 'phone', has_audio: true, notice: 'Unofficial. Not for operational use. Confirm on frequency.', official: false, ...over });

test('card: transcript as received, labelled METAR-style line, decoded grid, notice, attribution, status, Play recording', () => {
  const d = reply();
  x.setAwosState({ latest: d, good: d });
  const html = renderAwosCard(APT());
  // v1.53: ATIS Relay's warnings sit on their own line above the transcript (never dropped); station name reads 1G0 AWOS
  assert.match(html, /<p class="atis-warn awos-warn">Altimeter unverified\. METAR unavailable\.<\/p><div class="raw-metar awos-frame"><div class="awos-play"><button[^>]*data-awos-play="56349"[^>]*><svg class="awos-ico awos-ico-play"[^>]*>.*?<\/svg><span>Play AWOS Recording<\/span><\/button><\/div><div class="awos-text">1G0 AWOS, 2057 Z, weather, wind 150 at 5/, 'v1.55: button at the top left inside the transcript frame');
  assert.ok(!html.includes('WOOD COUNTY AIRPORT'));
  assert.ok(html.indexOf('data-awos-play') < html.indexOf('awos-text'), 'Play recording sits above the transcript');
  // v1.54: the METAR-style line (with its label) and decoded fields come first in the card body, like METAR cards
  const body = html.slice(html.indexOf('card-body'));
  assert.ok(body.indexOf('awos-label') < body.indexOf('class="decoded"') && body.indexOf('class="decoded"') < body.indexOf('awos-warn'), 'line and decoded fields above the warnings, Play button, and transcript');
  assert.match(body, /^card-body awos-body"><div class="awos-label">/);
  assert.ok(html.includes('Transcribed from AWOS — may contain errors'));
  assert.ok(!html.includes('wind direction magnetic'), 'removed from the label in v1.55');
  // v1.57: notice and 'Data: ATIS Relay · Status' sit inside the transcript frame, under the transcript
  const frame = html.slice(html.indexOf('awos-frame'), html.indexOf('</div><details'));
  assert.match(frame, /<div class="awos-text">[^<]*<\/div><div class="atis-notice awos-notice">⚠️ Unofficial\. Not for operational use\. Confirm on frequency\.<\/div><div class="atis-foot awos-foot"><span>Data: <a href="https:\/\/atisrelay\.com"[^>]*>ATIS Relay<\/a> · Station: last report \d{4}Z <span class="awos-pip pip-green"[^>]*><\/span><\/span><\/div>$/);
  assert.equal((html.match(/Unofficial\. Not for operational use/g) || []).length, 1, 'notice shown once');
  assert.match(html, /1G0 \d{6}Z 15005KT 10SM CLR 06\/01 A3020/, 'report time comes from ATIS Relay\'s valid time');
  assert.ok(html.includes('150° magnetic at 5 kt'));
  assert.ok(html.includes('Clear below 12,000 ft'));
  assert.ok(html.includes('30.20&quot; Hg') || html.includes('30.20" Hg'));
  assert.match(html, /DA -?[\d,]+ ft/);
  assert.match(html, /cat-badge cat-VFR/);
  assert.ok(html.includes('⚠️ Unofficial. Not for operational use. Confirm on frequency.'));
  assert.match(html, /Data: <a href="https:\/\/atisrelay\.com"/);
  assert.ok(!/Status: ready/.test(html), 'v1.58: the normal "ready" status is not shown');
  assert.match(html, /data-key="rwy-1G0"/);
  assert.match(html, /Wind 150° magnetic at 5 kt/, 'sketch label shows the broadcast wind');
  assert.ok(!/TAF/.test(html), 'no TAF');
  assert.ok(!/autoplay/i.test(html));
});

test('card: undecodable transcript is shown as received, with no decoded line or badge', () => {
  const d = reply({ transcript: GARBLED });
  x.setAwosState({ latest: d, good: d });
  const html = renderAwosCard(APT());
  assert.ok(html.includes('Wind 200 at wind'));
  assert.ok(!html.includes('Transcribed from AWOS'));
  assert.ok(!/cat-badge/.test(html));
  assert.match(html, /Not every field could be read/);
  assert.ok(html.includes('Unofficial. Not for operational use. Confirm on frequency.'));
});

test('card: unknown warnings and a non-ready status are shown, never hidden', () => {
  const d = reply({ warning: 'Station audio degraded', call_status: 'calling' });
  x.setAwosState({ latest: d, good: d });
  const html = renderAwosCard(APT());
  assert.ok(html.includes('Station audio degraded'));
  assert.match(html, /Status: calling/);
});

test('card: keeps the last report when the newest reply has none; Play hidden once it is no longer current', () => {
  const good = reply({ transcript_valid_at: new Date(Date.now() - 80 * 60000).toISOString() });
  x.setAwosState({ latest: { icao: '1G0', transcript: null, transcript_id: null, call_status: 'na', has_audio: false }, good });
  const html = renderAwosCard(APT());
  assert.ok(html.includes('1G0 AWOS, 2057 Z'));
  assert.match(html, /Altimeter unverified\. METAR unavailable\./, 'warnings still shown without the Play button');
  assert.match(html, /more than 75 minutes old/);
  assert.ok(awosIsStale());
  assert.ok(!/data-awos-play/.test(html));
  assert.match(html, /Status: na/);
});

test('stale cutoff is 75 minutes, like METARs', () => {
  x.setAwosState({ latest: reply(), good: reply({ transcript_valid_at: new Date(Date.now() - 74 * 60000).toISOString() }) });
  assert.ok(!awosIsStale());
  x.setAwosState({ latest: reply(), good: reply({ transcript_valid_at: new Date(Date.now() - 76 * 60000).toISOString() }) });
  assert.ok(awosIsStale());
});

test('card: error before any report, and error with a kept report', () => {
  x.setAwosState({ err: 'ATIS Relay not responding' });
  assert.match(renderAwosCard(APT()), /1G0 AWOS unavailable right now \(ATIS Relay not responding\)/);
  x.setAwosState({ latest: reply(), good: reply(), err: 'network error' });
  assert.match(renderAwosCard(APT()), /Couldn't refresh 1G0 AWOS \(network error\)/);
  x.setAwosState({ latest: { icao: '1G0', transcript: null, call_status: 'na' } });
  assert.match(renderAwosCard(APT()), /No 1G0 AWOS report from the last hour/);
});

test('1G0 runway table and FAA footprints: 10/28 and 18/36', () => {
  const r = x.RUNWAYS['1G0'];
  assert.equal(r.map(w => `${w.le}/${w.he}`).join(' '), '10/28 18/36');
  const fx = require('./fixtures/faa_runways.json');
  const apt = APT();
  const geo = ctx.parseFaaRunways(fx['1G0'].features, apt.lat, apt.lon);
  assert.equal(geo.length, 2);
  assert.ok(Math.abs(geo[0].hdg - 91) <= 2 || Math.abs(geo[0].hdg - 271) <= 2, `10/28 heading ${geo[0].hdg}`);
});

test('awosSplitTranscript: leading ATIS Relay warnings come out; station name becomes 1G0; the rest is untouched', () => {
  const t = ctx.awosSplitTranscript;
  const a = t('Altimeter unverified. METAR unavailable. WOOD COUNTY AIRPORT AWOS, 2057 Z, weather, wind 150 at 5.');
  assert.equal(a.warnings.join(' '), 'Altimeter unverified. METAR unavailable.');
  assert.equal(a.body, '1G0 AWOS, 2057 Z, weather, wind 150 at 5.');
  assert.equal(t('Altimeter unverified. METAR unavailable. WOOD AWOS, 2140 Z, wind 130 at 3').body, '1G0 AWOS, 2140 Z, wind 130 at 3');
  assert.equal(t('WOOD COUNTY REGIONAL AWOS 2200 Z').body, '1G0 AWOS 2200 Z');
  assert.equal(t('Wood County airport automated weather observation 0041 Z').body, '1G0 automated weather observation 0041 Z');
  const none = t('wind 150 at 5, visibility missing');
  assert.equal(none.warnings.length, 0); assert.equal(none.body, 'wind 150 at 5, visibility missing');
  assert.equal(t('Station audio unavailable. WOOD AWOS, 2140 Z').warnings[0], 'Station audio unavailable.', 'other leading ATIS Relay warnings move out too');
  // parsing still reads the full transcript
  assert.ok(P('Altimeter unverified. METAR unavailable. WOOD AWOS, 2140 Z, wind 130 at 3, visibility 10, clear below 12. Temperature 6, dew point 2, altimeter 3019.'));
});

// v1.56 station line; v1.58: in the attribution line, with a pip instead of "(N min ago)"; "ready" not shown
test('station line: green 0–30 min, yellow 31–74, red 75+ with "may be offline"; no recent report; nothing while loading', () => {
  const at = minsAgo => reply({ transcript_valid_at: new Date(Date.now() - minsAgo * 60000).toISOString() });
  const lvl = m => { x.setAwosState({ latest: at(m), good: at(m) }); return ctx.awosStationLine().level; };
  assert.equal(lvl(0), 'green'); assert.equal(lvl(30.5), 'green'); assert.equal(lvl(31.5), 'yellow');
  assert.equal(lvl(74.5), 'yellow'); assert.equal(lvl(75.5), 'red');
  x.setAwosState({ latest: at(6.5), good: at(6.5) });
  const html = renderAwosCard(APT());
  assert.match(html, /<div class="atis-foot awos-foot"><span>Data: <a href="https:\/\/atisrelay\.com"[^>]*>ATIS Relay<\/a> · Station: last report \d{4}Z <span class="awos-pip pip-green" role="img" aria-label="6 min ago" title="6 min ago"><\/span><\/span><\/div><\/div>/, 'inside the frame, replacing the status');
  assert.ok(!/Status: ready/.test(html), '"ready" is not shown');
  assert.ok(!/min ago\)/.test(html), 'no "(N min ago)" text');
  assert.ok(!/may be offline/.test(html));
  x.setAwosState({ latest: { icao: '1G0', transcript: null, call_status: 'na' }, good: at(75.5) });   // clear of the boundary: report times round to the second
  const off = renderAwosCard(APT());
  assert.match(off, /Station: last report \d{4}Z <span class="awos-pip pip-red"[^>]*><\/span> <span class="awos-offline">— may be offline<\/span> · Status: na/);
  x.setAwosState({ latest: { icao: '1G0', transcript: null, call_status: 'na' } });
  assert.match(renderAwosCard(APT()), /Station: no recent report <span class="awos-pip pip-red"[^>]*><\/span> · Status: na/);
  x.setAwosState({});
  assert.equal(ctx.awosStationLine(), null);
  assert.ok(!/Station:/.test(renderAwosCard(APT())));
  x.setAwosState({ err: 'network error' });
  assert.equal(ctx.awosStationLine(), null);
});

test('card with no report: the notice and attribution still show, on their own', () => {
  x.setAwosState({ latest: { icao: '1G0', transcript: null, call_status: 'na' } });
  const html = renderAwosCard(APT());
  assert.ok(!/awos-frame/.test(html));
  assert.match(html, /No 1G0 AWOS report from the last hour\.<\/p><div class="atis-notice awos-notice">⚠️ Unofficial\. Not for operational use\. Confirm on frequency\.<\/div>/);
  assert.match(html, /Data: <a href="https:\/\/atisrelay\.com"[^>]*>ATIS Relay<\/a> · Station: no recent report <span class="awos-pip pip-red"[^>]*><\/span> · Status: na/);
  x.setAwosState({});
  assert.match(renderAwosCard(APT()), /Loading 1G0 AWOS…<\/p><div class="atis-notice awos-notice">/);
});

test('briefing view 1G0 pane: badge + label + METAR-style line + decoded fields; warnings; notice and attribution in the footer', () => {
  const d = reply();
  x.setAwosState({ latest: d, good: d });
  const { body, foot } = ctx.briefAwosHtml();
  assert.match(body, /<div class="awos-brief-top"><span class="cat-badge cat-VFR"[^>]*>VFR<\/span><span class="awos-label">Transcribed from AWOS — may contain errors<\/span><\/div><div class="raw-metar">1G0 \d{6}Z 15005KT 10SM CLR 06\/01 A3020<\/div>/);
  assert.match(body, /150° magnetic at 5 kt/);
  assert.match(body, /Altimeter unverified\. METAR unavailable\./, 'ATIS Relay warnings are shown');
  assert.ok(foot.includes('⚠️ Unofficial. Not for operational use. Confirm on frequency.'));
  assert.match(foot, /Data: <a href="https:\/\/atisrelay\.com"[^>]*>ATIS Relay<\/a> · Station: last report \d{4}Z <span class="awos-pip pip-green"/);
  const bad = reply({ transcript: GARBLED });
  x.setAwosState({ latest: bad, good: bad });
  const b2 = ctx.briefAwosHtml();
  assert.match(b2.body, /Wind 200 at wind/); assert.ok(!/cat-badge/.test(b2.body));
  x.setAwosState({});
  assert.match(ctx.briefAwosHtml().body, /Loading 1G0 AWOS…/);
});

// v1.61: ATIS Relay sometimes writes sky covers as METAR abbreviations, with the height first
test('sky abbreviations SCT/BKN/OVC/FEW, and a cloud height right after the visibility', () => {
  const real = 'Altimeter unverified. METAR unavailable. WOOD COUNTY AIRPORT AWOS, 2319 Z, weather, wind, 130 at 4, visibility 10, 11 thousand, SCT, temperature 5,, dew point 2, altimeter 3020.';
  const m = P(real, Date.parse('2026-12-01T23:19:00Z'));
  assert.equal(m.rawOb, '1G0 012319Z 13004KT 10SM SCT110 05/02 A3020');
  assert.equal(ctx.skyDesc(m.clouds), 'Scattered at 11000 ft');
  const s = t => P(`wind calm visibility 10 ${t} temperature 5 dew point 2 altimeter 3020`);
  assert.match(s('4100 BKN').rawOb, / BKN041 /);
  assert.match(s('ceiling 800 OVC').rawOb, / OVC008 /);
  assert.match(s('FEW 2500 BKN 4000').rawOb, / FEW025 BKN040 /);
  assert.match(s('sct 3000 ovc 6000').rawOb, / SCT030 OVC060 /);
  assert.equal(s('BKN'), null, 'cover with no height still fails');
  assert.match(P('wind calm visibility 1 1/2 800 OVC temperature 5 dew point 2 altimeter 3020').rawOb, / 1 1\/2SM OVC008 /);
  assert.equal(P('wind calm visibility 1 5 clear below 12000 temperature 5 dew point 2 altimeter 3020'), null, 'a stray number after the visibility still fails');
});

// v1.62: green emoji-style play icon before the label; pause icon while playing
test('play button shows a green play icon, and a green pause icon while playing', () => {
  const idle = ctx.awosPlayHtml('77');
  assert.match(idle, /<button[^>]*data-awos-play="77"[^>]*><svg class="awos-ico awos-ico-play"[^>]*aria-hidden="true"[^>]*><rect width="24" height="24" rx="5" fill="#22a447"\/>.*<\/svg><span>Play AWOS Recording<\/span><\/button>/);
  assert.doesNotMatch(idle, /awos-ico-pause/);
});

// v1.63: no "AUTO" in the METAR-style line; the transcript never says it
test('METAR-style line has no AUTO (it is not in the transcript)', () => {
  const m = P('1G0 AWOS, 2319 Z, wind 130 at 4, visibility 10, clear below 12000, temperature 5, dew point 2, altimeter 3020', Date.parse('2026-12-01T23:19:00Z'));
  assert.equal(m.rawOb, '1G0 012319Z 13004KT 10SM CLR 05/02 A3020');
  assert.doesNotMatch(m.rawOb, /AUTO/);
});

// v1.65: sensor-outage phrases are METAR remark codes, never present weather
test('sensor outages become TSNO / FZRANO / PNO / PWINO, not weather', () => {
  const base = 'WOOD AWOS 2355 Z. Wind 090 at 6. Visibility 10. Clear below 12000. Temperature 3, dew point 3, altimeter 3010.';
  const at = Date.parse('2026-12-03T23:55:00Z');
  const tail = extra => { const m = P(`${base} ${extra}`, at); return m && m.rawOb.replace(/^1G0 032355Z /, ''); };
  assert.equal(tail('Thunderstorm information not available.'), '09006KT 10SM CLR 03/03 A3010 RMK TSNO');
  assert.equal(tail('Lightning information not available.'), '09006KT 10SM CLR 03/03 A3010 RMK TSNO');
  assert.equal(tail('Remarks, lightning missing.'), '09006KT 10SM CLR 03/03 A3010 RMK TSNO');
  assert.equal(tail('Thunderstorm sensor inoperative.'), '09006KT 10SM CLR 03/03 A3010 RMK TSNO');
  assert.equal(tail('Freezing rain information not available.'), '09006KT 10SM CLR 03/03 A3010 RMK FZRANO');
  assert.equal(tail('Precipitation information not available.'), '09006KT 10SM CLR 03/03 A3010 RMK PNO');
  assert.equal(tail('Present weather information not available.'), '09006KT 10SM CLR 03/03 A3010 RMK PWINO');
  assert.equal(tail('Thunderstorm information not available. Freezing rain information not available.'), '09006KT 10SM CLR 03/03 A3010 RMK TSNO FZRANO');
  assert.equal(tail('Thunderstorm information not available. Lightning missing.'), '09006KT 10SM CLR 03/03 A3010 RMK TSNO', 'one TSNO');
  const m = P(`${base} Thunderstorm information not available.`, at);
  assert.equal(m.wxString, null, 'no present weather');
  // an outage said between the visibility and the temperature doesn't break the sky
  assert.equal(P('WOOD AWOS 2355 Z. Wind 090 at 6. Visibility 10. Lightning missing. Clear below 12000. Temperature 3, dew point 3, altimeter 3010.', at).rawOb,
    '1G0 032355Z 09006KT 10SM CLR 03/03 A3010 RMK TSNO');
  // real weather still decodes, with a sensor outage alongside it
  assert.equal(tail('Light rain. Thunderstorm information not available.'), '09006KT 10SM -RA CLR 03/03 A3010 RMK TSNO');
});

test('weather said to be absent, ending, or beginning is shown as received (not decoded)', () => {
  const base = 'WOOD AWOS 2355 Z. Wind 090 at 6. Visibility 10. Clear below 12000. Temperature 3, dew point 3, altimeter 3010.';
  for (const extra of ['No thunderstorms.', 'Rain ended.', 'Snow began 2340.', 'Thunderstorm ended.', 'No lightning.'])
    assert.equal(P(`${base} ${extra}`), null, extra);
});

// v1.68: a numeral with a fraction word ("2 and 1 half") — the real 0215Z report from 2026-12-06
test('visibility "2 and 1 half" and other numeral + fraction-word forms', () => {
  const REAL_0215 = 'Altimeter unverified. METAR unavailable. WOOD COUNTY Regional AWOS, 0215 Z, weather, wind 080 at 10, visibility, 2 and 1 half, mist, ceiling 300 OVC, temperature 9, dew point 8, altimeter 3013.';
  const at = Date.parse('2026-12-06T02:15:00Z');
  const m = P(REAL_0215, at);
  assert.equal(m.rawOb, '1G0 060215Z 08010KT 2 1/2SM BR OVC003 09/08 A3013');
  assert.equal(m.fltCat, 'LIFR');
  const vis = v => { const r = P(`WOOD AWOS 0215 Z, wind 080 at 10, visibility ${v}, clear below 12000, temperature 9, dew point 8, altimeter 3013.`, at); return r && r.rawOb.split(' ')[3] + (r.rawOb.split(' ')[4].endsWith('SM') ? ' ' + r.rawOb.split(' ')[4] : ''); };
  assert.equal(vis('1 half'), '1/2SM');
  assert.equal(vis('1 quarter'), '1/4SM');
  assert.equal(vis('3 quarters'), '3/4SM');
  assert.equal(vis('1 and 3 quarters'), '1 3/4SM');
  assert.equal(vis('5 eighths'), '5/8SM');
  assert.equal(vis('1 sixteenth'), '1/16SM');
  assert.equal(vis('two and one half'), '2 1/2SM', 'fully spoken still works');
  assert.equal(vis('2 and 1/2'), '2 1/2SM', 'written fraction still works');
  assert.equal(P('WOOD AWOS 0215 Z, wind 080 at 10, visibility 1 5, clear below 12000, temperature 9, dew point 8, altimeter 3013.', at), null, 'garbled visibility still refused');
  // "and" between two directions is untouched
  assert.match(P('WOOD AWOS 0215 Z, wind 200 at 8, wind variable between 170 and 240, visibility 10, clear below 12000, temperature 9, dew point 8, altimeter 3013.', at).rawOb, / 170V240 /);
});

// v1.70: a transcript that ends after the dew point (no altimeter at all) decodes with the altimeter missing
test('transcript ending after the dew point decodes with "Altimeter not in transcript"', () => {
  const REAL_0531 = 'Altimeter unverified. METAR unavailable. WOOD COUNTY Regional AWOS, 0531 Z, weather, wind 080 at 6, visibility 4, mist, ceiling 300 OVC, temperature 9, dew point 9.';
  const at = Date.parse('2026-12-06T05:31:00Z');
  const m = P(REAL_0531, at);
  assert.equal(m.rawOb, '1G0 060531Z 08006KT 4SM BR OVC003 09/09 A////');
  assert.equal(m.altim, null);
  assert.equal(m.altAbsent, true);
  assert.equal(m.fltCat, 'LIFR', 'flight category still shown');
  assert.equal(ctx.awosAltText(m), 'Altimeter not in transcript');
  // said missing keeps its own wording
  const said = P(REAL_0531.replace('dew point 9.', 'dew point 9, altimeter missing.'), at);
  assert.equal(said.rawOb, '1G0 060531Z 08006KT 4SM BR OVC003 09/09 A////');
  assert.equal(ctx.awosAltText(said), 'Altimeter missing');
  assert.equal(said.altAbsent, false);
  // still refused: an altimeter that is there but unreadable, anything after the dew point, or another field gone
  assert.equal(P(REAL_0531.replace('dew point 9.', 'dew point 9, altimeter 30.'), at), null, 'unreadable altimeter');
  assert.equal(P(REAL_0531.replace('dew point 9.', 'dew point 9, remarks density altitude 500.'), at), null, 'more after the dew point');
  assert.equal(P(REAL_0531.replace(', dew point 9.', '.'), at), null, 'ends after the temperature (dew point gone too)');
  assert.equal(P(REAL_0531.replace('visibility 4, ', ''), at), null, 'visibility gone');
  assert.equal(P(REAL_0531.replace('dew point 9.', 'dew point 9, temperature 9, altimeter.'), at), null);
});
