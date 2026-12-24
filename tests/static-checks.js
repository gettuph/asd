#!/usr/bin/env node
// Static checks for the Aviation Situation Dashboard. No network, no browser.
// Exit code 1 if any check fails. Run: `node tests/static-checks.js` (or `npm test`).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', 'site');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
const redirects = read('_redirects');
const versionTxt = read('version.txt').trim();
const manifest = JSON.parse(read('manifest.json'));

const failures = [];
const passes = [];
function check(name, ok, detail = '') { (ok ? passes : failures).push(name + (detail && !ok ? ` — ${detail}` : '')); }

// ---- 1. the inline script parses ----------------------------------------------------
const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
check('exactly one inline <script>', scripts.length === 1, `found ${scripts.length}`);
const src = scripts[0] || '';
try { new vm.Script(src, { filename: 'index.html#script' }); check('inline script parses (syntax)', true); }
catch (e) { check('inline script parses (syntax)', false, e.message); }

// ---- 2. version consistency -----------------------------------------------------------
const verConst = (src.match(/const CURRENT_VERSION = "(v\d+\.\d+)"/) || [])[1];
const verTitle = (html.match(/<title>Aviation Situation Dashboard (v\d+\.\d+)<\/title>/) || [])[1];
const verSmall = (html.match(/>(v\d+\.\d+)&ensp;/) || [])[1];
check('version.txt is vMAJOR.MINOR', /^v\d+\.\d+$/.test(versionTxt), versionTxt);
check('CURRENT_VERSION == version.txt', verConst === versionTxt, `${verConst} vs ${versionTxt}`);
check('<title> version == version.txt', verTitle === versionTxt, `${verTitle} vs ${versionTxt}`);
check('header version label == version.txt', verSmall === versionTxt, `${verSmall} vs ${versionTxt}`);

// ---- 3. safety disclaimers, word for word, main page + briefing view -------------------
const DISCLAIMER = 'This information is for situational awareness only. It must not be used for official flight planning. Always obtain a proper weather briefing through approved sources.';
const disclaimerCount = html.split(DISCLAIMER).length - 1;
check('disclaimer present at least three times (page banner + briefing view + lookup modal)', disclaimerCount >= 3, `found ${disclaimerCount}`);
// v2.2: the main page's own banner, checked on its own (the count above still passed with it deleted)
check('disclaimer on the main page: the warning banner, word for word, before the script and outside every modal', /<!-- Warning banner -->\s*<div[^>]*>⚠️ This information is for situational awareness only\. It must not be used for official flight planning\. Always obtain a proper weather briefing through approved sources\.<\/div>/.test(html.slice(0, html.indexOf('<script'))));
const briefBlock = html.slice(html.indexOf('id="briefModal"'), html.indexOf('class="brief-head"'));
check('disclaimer is the first thing inside the briefing view', briefBlock.includes(DISCLAIMER));
// v1.64 1G0 Weather Station view
const stnBlock = html.slice(html.indexOf('id="stationModal"'), html.indexOf('class="brief-head"', html.indexOf('id="stationModal"')));
check('disclaimer is the first thing inside the 1G0 Weather Station view', stnBlock.includes(DISCLAIMER));
{
  const stn = src.slice(src.indexOf('// ========== 1G0 WEATHER STATION'), src.indexOf('// ========== AIRPORT LOOKUP'));
  const foot = (stn.match(/function stationFootHtml[\s\S]*?\n    \}/) || [''])[0];
  check('station view: footer shows the ATIS Relay notice and "Data: ATIS Relay" link', /ATIS_NOTICE/.test(foot) && /Data: <a href="https:\/\/atisrelay\.com"/.test(foot));
  check('station view: call_status shown unless "ready"', /status && status !== "ready"/.test(foot));
  check('station view: dial is magnetic north up (STN_ROT = -AWOS_MAG_VAR)', /const STN_ROT = -AWOS_MAG_VAR;/.test(stn));
  check('station view adds no requests (no fetch)', stn.length > 0 && !/\bfetch\(|wxFetch\(|fetchAwos\(/.test(stn));
  check('station view: no autoplay (no .play() outside the Play button handler)', !/\.play\(/.test(stn));
  check('station view closes on Escape and blocks pull-to-refresh', /if \(e\.key === 'Escape'\) \{[^}]*closeStationModal\(\);/.test(src) && /#stationModal/.test((src.match(/function ptrBlocked[\s\S]*?\n\s*\}/) || [''])[0]));
}

// ---- 4. removed features must stay removed (AGENTS.md rule 2) ----------------------------
for (const [label, re] of [
  ['classroomMode / classroom tips', /classroomMode|classroom tip/i],
  ['lightning sky flash', /flashAlpha|Sky-flash/],
  ['callouts', /generateCallouts|class="callout/],
  ['per-airport NOTAM links', /notam-entry|notams\.aim\.faa\.gov/i],
]) check(`no ${label}`, !re.test(html));

// ---- 5. no autoplay (AGENTS.md rule 7) -------------------------------------------------
check('no cavuwx iframe in static HTML (created only on click)', !/<iframe[^>]*cavuwx/i.test(html));
check('no ATC Brief tab or pre-duty panel (removed v1.42)', !/data-tab="preduty"|id="panel-preduty"|predutyLoadBtn/.test(html));
{
  const r = src.slice(src.indexOf('function renderRegional'), src.indexOf('// ========== DATA FETCH'));
  check('CAVU link sits at the bottom of the Region tab, under PIREPs', r.indexOf('PIREPs (within') > 0 && r.indexOf('cavuwx.com/predutywx/zob') > r.indexOf('PIREPs (within'));
}
check('Region tab CAVU tile opens the media modal (modifier-click still opens a new tab)', /<a href="https:\/\/www\.cavuwx\.com\/predutywx\/zob\/" target="_blank" rel="noopener noreferrer" class="link-card" onclick="if\(!event\.metaKey&&!event\.ctrlKey&&!event\.shiftKey\)\{event\.preventDefault\(\);openMediaModal\('cavu'\)\}">/.test(src.slice(src.indexOf('function renderRegional'))));
check('media modal: iframe only while open (no iframe in the modal markup; close empties the body)', !/<iframe/i.test(html.slice(html.indexOf('id="mediaModal"'), html.indexOf('id="lookupModal"'))) && /function closeMediaModal[\s\S]*?getElementById\('mediaModalBody'\)\.innerHTML = ''/.test(src));
check('media modal closes on Escape and blocks pull-to-refresh', /closeMediaModal\(\); \} \}\);/.test(src) && /#mediaModal, \.leaflet-container/.test(src));
check('no allow="autoplay" anywhere', !/allow="[^"]*autoplay(?!\s*'none')/i.test(html));

// ---- 6. classroom controls (AGENTS.md rule 8) -----------------------------------------
const controls = html.slice(html.indexOf('<div class="controls">'), html.indexOf('</header>'));
const order = ['id="lookupForm"', 'id="lookupBtn"', 'id="briefBtn"', 'id="stationBtn"', 'id="fullscreenBtn"', 'id="themeToggle"', 'id="refreshBtn"'].map(s => controls.indexOf(s));
check('header controls in order: lookup box, lookup icon, briefing, 1G0 weather station, fullscreen, theme, refresh', order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])));
check('lookup box, lookup icon, briefing, weather station + fullscreen are dimmed (opacity 0.55)', (controls.match(/style="opacity:0\.55"/g) || []).length === 5);

// ---- 6a. listeners attached at script load must target elements that precede the script ----
// The modals live after the inline <script>, so getElementById(...) on them returns null while the
// script runs; a top-level .addEventListener there throws and stops everything after it (v1.32 bug).
const scriptStart = html.indexOf(src);
const beforeScript = html.slice(0, scriptStart);
const lateTargets = [];
// Either quote style (v2.2: a double-quoted listener slipped past the old pattern)
for (const m of src.matchAll(/^\s{4}document\.getElementById\((['"])([^'"]+)\1\)\.addEventListener/gm)) {
  if (!new RegExp(`id="${m[2]}"`).test(beforeScript)) lateTargets.push(m[2]);
}
check('top-level addEventListener targets exist before the script (no null at load)', lateTargets.length === 0, lateTargets.join(', '));

// ---- 6b. airport lookup (v1.32) ---------------------------------------------------------
const lookupBlock = html.slice(html.indexOf('id="lookupModal"'), html.indexOf('<!-- NWS Alert Detail Modal -->'));
check('lookup modal exists', lookupBlock.length > 0);
check('lookup modal carries the disclaimer word for word', lookupBlock.includes(DISCLAIMER));
check('lookup modal repeats the text box and Go button', /id="lookupModalInput"/.test(lookupBlock) && /id="lookupModalForm"/.test(lookupBlock));
check('lookup fetches only on submit (no lookupAirport call at load)', !/^\s*lookupAirport\(/m.test(src));
check('lookup modal blocks pull-to-refresh', /#lookupModal/.test((src.match(/function ptrBlocked[\s\S]*?\n\s*\}/) || [''])[0]));

// ---- 6c. D-ATIS / ATIS Relay terms (v1.37) ------------------------------------------------
check('D-ATIS: ATIS Relay notice text present word for word', src.includes('"Unofficial. Not for operational use. Confirm on frequency."'));
check('D-ATIS: FAA SWIM "NOT FOR OPERATIONAL USE" shown', /NOT FOR OPERATIONAL USE/.test(src.slice(src.indexOf('function atisBodyHtml'), src.indexOf('function atisDetailHtml'))));
check('D-ATIS: "Data: ATIS Relay" attribution links to atisrelay.com', /Data: <a href="https:\/\/atisrelay\.com"/.test(src));
check('D-ATIS: browser calls only our function, never atisrelay.com/api directly', !/atisrelay\.com\/api/.test(src));
const fnSrc = fs.readFileSync(path.join(__dirname, '..', 'netlify', 'functions', 'atis.js'), 'utf8');
check('function reads the key from process.env.ATIS_RELAY_KEY', /process\.env\.ATIS_RELAY_KEY/.test(fnSrc));
check('function allow-lists airports', /const ALLOWED = new Set\(/.test(fnSrc));
{
  const ids = s => [...(s || '').matchAll(/["']([A-Z0-9]{3,4})["']/g)].map(m => m[1]).sort().join(',');
  const client = ids((/const ATIS_AIRPORTS = new Set\(\[([^\]]*)\]/.exec(src) || [])[1]);
  const server = ids((/const ALLOWED = new Set\(\[([^\]]*)\]/.exec(fnSrc) || [])[1]);
  check('D-ATIS: ATIS_AIRPORTS matches the function allow-list', client && client === server, `${client} vs ${server}`);
}
check('D-ATIS: auto update every 10 min, Refresh at most every 5 min', /const ATIS_REFRESH_MS = 600000;/.test(src) && /const ATIS_MANUAL_MS = 300000;/.test(src));
check('D-ATIS: client bucket matches the function BUCKET_S', /const ATIS_BUCKET_MS = (\d+)/.exec(src)?.[1] === String(1000 * Number(/const BUCKET_S = (\d+)/.exec(fnSrc)?.[1])));
check('D-ATIS: requests carry the time bucket', /functions\/atis\?icao=\$\{encodeURIComponent\(icao\)\}&b=\$\{atisBucket\(\)\}/.test(src));
check('atis function User-Agent version == version.txt', (/ASD-BGSU\/(\d+\.\d+)/.exec(fnSrc) || [])[1] === versionTxt.slice(1), versionTxt);
check('function cache is at most 24 h', Number((/const CACHE_S = (\d+)/.exec(fnSrc) || [0, 1e9])[1]) <= 86400);
{
  const b = src.slice(src.indexOf('function renderAirportCard'));
  const taf = b.indexOf('<details data-key="taf-${apt.icao}"><summary>');   // normal-branch TAF
  const atis = b.indexOf('atisDetailHtml(apt.icao)', taf);
  const rwy = b.indexOf('data-key="rwy-${apt.icao}"');
  check('D-ATIS sits between TAF and Runway winds in the card', taf > 0 && atis > taf && rwy > atis);
}

// ---- 6e. 1G0 AWOS card via ATIS Relay (v1.52) -------------------------------------------------
const awosFn = fs.readFileSync(path.join(__dirname, '..', 'netlify', 'functions', 'awos.js'), 'utf8');
check('awos function User-Agent version == version.txt', (/ASD-BGSU\/(\d+\.\d+)/.exec(awosFn) || [])[1] === versionTxt.slice(1), versionTxt);
check('awos function reads the key from process.env.ATIS_RELAY_KEY', /process\.env\.ATIS_RELAY_KEY/.test(awosFn));
check('awos function never dials (no atis_relay_dial)', !/atis_relay_dial/.test(awosFn));
check('awos function reads only the airport endpoint, for 1G0 (default) and KTOL (v2.0)', /const UPSTREAM = 'https:\/\/atisrelay\.com\/api\/atis_relay_airport';/.test(awosFn) && /const ICAO = '1G0';/.test(awosFn));
{
  // v2.0: KTOL ATIS from the owner's community station
  const fnAirports = [...(/const AIRPORTS = \{([\s\S]*?)\n\};/.exec(awosFn) || [, ''])[1].matchAll(/^\s*(\[ICAO\]|[A-Z0-9]{3,4}):/gm)].map(m => m[1] === '[ICAO]' ? '1G0' : m[1]).sort();
  const pageRelay = ((/const RELAY_ATIS_AIRPORTS = new Set\(\[([^\]]*)\]\)/.exec(src) || [, ''])[1].match(/[A-Z0-9]{3,4}/g) || []);
  check('KTOL ATIS: function AIRPORTS == 1G0 + RELAY_ATIS_AIRPORTS', JSON.stringify(fnAirports) === JSON.stringify(['1G0', ...pageRelay].sort()), `${fnAirports} vs ${pageRelay}`);
  check('KTOL ATIS: client bucket matches the function RATIS_BUCKET_S (10 min)', /const RATIS_BUCKET_MS = (\d+)/.exec(src)?.[1] === String(1000 * Number(/const RATIS_BUCKET_S = (\d+)/.exec(awosFn)?.[1])) && /const RATIS_BUCKET_S = 600;/.test(awosFn));
  check('KTOL ATIS: requests carry the icao and the time bucket', /functions\/awos\?icao=\$\{encodeURIComponent\(icao\)\}&b=\$\{ratisBucket\(\)\}/.test(src));
  check('KTOL ATIS: cache at most 24 h', [/const RATIS_CACHE_S = (\d+)/].every(re => Number((re.exec(awosFn) || [0, 1e9])[1]) <= 86400) && /const RATIS_BUCKET_CACHE_S = 2 \* RATIS_BUCKET_S/.test(awosFn));
  check('KTOL ATIS: label "Transcribed from the KTOL ATIS broadcast — may contain errors"', src.includes('const RATIS_LABEL = "Transcribed from the KTOL ATIS broadcast — may contain errors";'));
  const body = src.slice(src.indexOf('function ratisBodyHtml'), src.indexOf('function ratisDetailHtml'));
  check('KTOL ATIS: notice word for word, "Data: ATIS Relay" link, status always shown, official shown', body.includes('⚠️ ${esc(ATIS_NOTICE)}') && body.includes('Data: <a href="https://atisrelay.com" target="_blank" rel="noopener">ATIS Relay</a>') && body.includes('${status ? ` · Status: ${esc(status)}` : ""}') && body.includes('Marked official by ATIS Relay'));
  check('KTOL ATIS: transcript shown as received (escaped, not decoded)', body.includes('${esc(d.transcript.trim())}') && !/parseAwos/.test(body));
}
check('awos function drops the key-protected audio link and the feedback token', /const DROP = new Set\(\['audio', 'feedback_token'\]\)/.test(awosFn));
check('awos function reads the audio redirect without following it (key stays on atisrelay.com)', /redirect: 'manual'/.test(awosFn));
check('awos function cache is at most 24 h', [/const CACHE_S = (\d+)/, /const AUDIO_CDN_S = (\d+)/].every(re => Number((re.exec(awosFn) || [0, 1e9])[1]) <= 86400) && /const BUCKET_CACHE_S = 2 \* BUCKET_S/.test(awosFn));
check('awos: client bucket matches the function BUCKET_S', /const AWOS_BUCKET_MS = (\d+)/.exec(src)?.[1] === String(1000 * Number(/const BUCKET_S = (\d+)/.exec(awosFn)?.[1])));
check('awos: requests carry the time bucket', /functions\/awos\?b=\$\{awosBucket\(\)\}/.test(src));
check('awos: browser never calls atisrelay.com/api directly', !/atisrelay\.com\/api/.test(src));
{
  const first = /\/\/ ≤35 mi[^\n]*\n\s*\{ icao: "1G0",[^\n]*group: "local"[^\n]*awos: true \}/.test(src);
  check('1G0 is the first airport in the ≤ 35 mi tab', first);
  check('1G0 is left out of the AWC METAR/TAF ids', /const IDS = AIRPORTS\.filter\(a => !a\.awos\)/.test(src));
  const card = src.slice(src.indexOf('function renderAwosCard'), src.indexOf('// ========== RENDER =========='));
  check('awos card: label "Transcribed from AWOS — may contain errors"', src.includes('const AWOS_LABEL = "Transcribed from AWOS — may contain errors";') && card.includes('esc(AWOS_LABEL)'));
  check('awos card: ATIS Relay notice shown word for word', card.includes('esc(ATIS_NOTICE)') && src.includes('const ATIS_NOTICE = "Unofficial. Not for operational use. Confirm on frequency.";'));
  check('awos card: "Data: ATIS Relay" attribution links to atisrelay.com', /Data: <a href="https:\/\/atisrelay\.com"/.test(card));
  check('awos card: shows call_status and unknown warnings (from the report on show and the newest reply, v2.1)', /Status: \$\{esc\(status\)\}/.test(card) && /relayMsgs\(d, latest\)/.test(card) && /function relayMsgs\([\s\S]{0,400}AWOS_KNOWN_FIELDS\.has\(k\)/.test(src));
  check('awos card: no TAF', !/TAF|colorTaf/.test(card));
  check('awos card: ATIS Relay notice and attribution inside the transcript frame, under the transcript (v1.57)', /<div class="awos-text\$\{old \? " rpt-old" : ""\}">\$\{esc\(tx\.body\)\}<\/div>\$\{relay\}<\/div>`/.test(card) && /if \(!g\) html \+= relay;/.test(card));
  check('awos card: station line in the attribution line with an age pip (green ≤30, yellow 31–74, red 75+), "ready" hidden, other statuses shown (v1.58)', /const level = mins >= AWOS_STALE_MIN \? "red" : mins > 30 \? "yellow" : "green";/.test(src) && /status && status !== "ready" \? ` · Status: \$\{esc\(status\)\}`/.test(card) && /ATIS Relay<\/a>\$\{st \? ` · \$\{awosStationHtml\(st\)\}` : ""\}/.test(card));
  check('awos card: ATIS Relay warnings above the transcript frame; Play AWOS Recording at the top left inside it (v1.55)', /esc\(tx\.warnings\.join/.test(card) && card.indexOf('esc(tx.warnings.join') < card.indexOf('awos-frame') && /<div class="raw-metar awos-frame">\$\{canPlay \? `<div class="awos-play">\$\{awosPlayHtml\(d\.transcript_id\)\}<\/div>` : ""\}<div class="awos-text\$\{old \? " rpt-old" : ""\}">/.test(card) && src.includes(': "Play AWOS Recording";'));
  check('old reports (v1.71): 3 h cutoff; notice and attribution never grayed', /const OLD_REPORT_MIN = 180;/.test(src) && /const OLD_REPORT_NOTE = "No new report in over 3 hours";/.test(src) && !/rpt-old[^`]*\$\{relay\}/.test(card.replace(/<div class="awos-text\$\{old \? " rpt-old" : ""\}">/, '')));
  check('awos: stale cutoff 75 min (same as METARs) and in the stale banner', /const AWOS_STALE_MIN = 75;/.test(src) && /if \(awosIsStale\(now\)\) issues\.push/.test(src));
  check('awos: wind shown magnetic, sketch converted to true with the 1G0 variation (7° W)', /const AWOS_MAG_VAR = -7;/.test(src) && card.includes('m.wdirTrue') && /magnetic at \$\{m\.wspd\} kt/.test(src));
  check('awos: recording player outside the cards, no autoplay, preload none', /<audio id="awosAudio" preload="none" hidden><\/audio>/.test(html) && !/<audio[^>]*autoplay/i.test(html));
  check('awos: recording plays only from the Play button', (src.match(/\.play\(\)/g) || []).length === 1 && /function toggleAwosAudio[\s\S]*?a\.play\(\)/.test(src));
}

check('desktop (wide + mouse/trackpad): bottom ADS-B panel hidden, desktop-only tiles shown', /@media \(min-width: 1024px\) and \(hover: hover\) and \(pointer: fine\) \{\s*\.bottom-panels \{ display: none !important; \}\s*\.desktop-only \{ display: block; \}/.test(html) && /\.desktop-only \{ display: none; \}/.test(html));
check('desktop ADS-B tile opens the media modal on the BGSU fleet, with maximize', /class="card desktop-only"[\s\S]*?openMediaModal\('adsb'\)/.test(src) && /adsb: \{[\s\S]*?defaultTab: "bgsu"[\s\S]*?maximize: true/.test(src));
check('desktop: ADS-B panel is 3/4 width and centered (page stays scrollable beside the map)', /@media \(min-width: 1024px\)[\s\S]*?#panel-adsb \{ width: 75%; margin: 0 auto; \}/.test(html));

// ---- 6d. resume / stale data (v1.51) -----------------------------------------------------
check('resume: visibilitychange, pageshow (bfcache), focus, online, and a sleep-gap ticker all call resumeRefresh',
  ["addEventListener('visibilitychange', () => resumeRefresh(false))", "addEventListener('pageshow', e => { if (e.persisted) resumeRefresh(true); })",
   "addEventListener('focus', () => resumeRefresh(false))", "addEventListener('online', () => resumeRefresh(true))", "if (gap > 90000) resumeRefresh(true);"].every(x => src.includes(x)));
check('fetchData never waits on a cycle older than 60 s', /if \(_fetchInFlight && Date\.now\(\) - _fetchStartedAt < 60000\) return _fetchInFlight;/.test(src));
check('wxFetch keeps its timeout armed through the body read (no clearTimeout before reading)', (() => { const w = src.slice(src.indexOf('async function wxFetch'), src.indexOf('const asList')); return (w.match(/finally \{ clearTimeout\(t\); \}/g) || []).length === 3 && !/clearTimeout\(t\);\n\s*if \(/.test(w); })());
check('stale banner re-checked as soon as METARs arrive', /weatherData\.lastFetch = Date\.now\(\);[\s\S]{0,120}setTimeout\(checkStaleMETARs, 0\)/.test(src));

// ---- 7. Mobile Safari rules (AGENTS.md rule 9) -----------------------------------------
const headerCss = ((html.match(/\.header\s*\{[^}]*\}/) || [''])[0]).replace(/\/\*[\s\S]*?\*\//g, '');
check('.header does not combine position:sticky with overflow:hidden', !(/position:\s*sticky/.test(headerCss) && /overflow:\s*hidden/.test(headerCss)));
const briefImgCss = (html.match(/\.brief-pane \.pb\.img img\s*\{[^}]*\}/) || [''])[0];
check('briefing view title is "Briefing View" with no airport names (v1.60)', /<h2>Briefing View<\/h2>/.test(html) && /id="briefModal"[^>]*aria-label="Briefing View"/.test(html));
check('briefing view (v1.59): first pane is 1G0 AWOS, second is KTOL TAF, then prog and radar', /<div class="brief-pane p-metar"><div class="ph"><span>1G0 AWOS<\/span>[^\n]*id="briefAwos"[^\n]*id="briefAwosFoot"/.test(html) && /<div class="brief-pane p-taf"><div class="ph"><span>KTOL TAF<\/span>[^\n]*id="briefTaf"/.test(html) && !/id="briefMetar"/.test(html));
check('briefing images are absolutely positioned (not height:100% in flow)', /position:\s*absolute/.test(briefImgCss));
check('briefing grid tracks have zero minimum (minmax(0,1fr))', /\.brief-grid\s*\{[^}]*minmax\(0,1fr\)/.test(html));
check('scrolling briefing layouts use max-content rows', !/grid-auto-rows:\s*auto/.test(html));

// ---- 8. weather logic reads the METAR body only (AGENTS.md rule 3) ----------------------
check("header theme splits rawOb at ' RMK ' before weather checks", /const rxBody = \(m\?\.rawOb \|\| ''\)\.split\(' RMK '\)\[0\]/.test(src));
check('no stray rawBody identifier (v1.19 typo)', !/\brawBody\b/.test(src));

// ---- 9. DOM ids referenced in JS exist in HTML (or are created dynamically) -------------
const DYNAMIC_IDS = new Set(['ptrArrow', 'ptrText', 'mediaFrame', 'radarImg', 'progImg', 'spcImg', 'radarCaption', 'progCaption',
  'radarTabs', 'progTabs', 'tfrMapDiv', 'briefProg', 'briefRadar']);
const htmlIds = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
const jsIds = new Set([...src.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map(m => m[1]));
const missing = [...jsIds].filter(id => !htmlIds.has(id) && !DYNAMIC_IDS.has(id));
check('every getElementById target exists in HTML', missing.length === 0, missing.join(', '));
const dupIds = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]).filter((v, i, a) => a.indexOf(v) !== i);
check('no duplicate static ids', dupIds.length === 0, [...new Set(dupIds)].join(', '));

// ---- 10. _redirects proxy rules --------------------------------------------------------
for (const p of ['metar', 'taf', 'pirep', 'airsigmet', 'gairmet']) {
  const re = new RegExp(`^/awc/${p}/\\*\\s+https://aviationweather\\.gov/api/data/${p}\\?:splat\\s+200`, 'm');
  check(`_redirects: /awc/${p}/* keeps the "?" before :splat`, re.test(redirects));
}
check('_redirects: no windtemp rule (AWC FD tables discontinued; winds aloft from Open-Meteo)', !/windtemp/.test(redirects) && !/windtemp/.test(src));
check('load: Leaflet is not in <head> (loaded on demand for TFR maps)', !/<(link|script)[^>]*leaflet/i.test(html.slice(0, html.indexOf('</head>'))) && /function loadLeaflet/.test(src));
check('load: charts and SUA start at init, not after the weather fetch', /\/\/ ========== INIT ==========\s*fetchData\(\);\s*initCharts\(\);[^\n]*\n\s*fetchSUA\(\);/.test(src));
check('load: weather products render as each arrives (renderSoon in fetch cycle)', /const take = \(url, apply\) => wxFetch\(url\)\.then\([^\n]*renderSoon\(\)/.test(src));
check('_redirects: NWS alerts rule', /^\/nws\/alerts\/\*\s+https:\/\/api\.weather\.gov\/alerts\/:splat\s+200/m.test(redirects));
check('_redirects: TFR rule', /^\/tfr\/\*\s+https:\/\/tfr\.faa\.gov\/:splat\s+200/m.test(redirects));
for (const p of ['/awc/metar/', '/awc/taf/', '/awc/pirep/', '/awc/airsigmet/', '/awc/gairmet/', '/nws/alerts/', '/tfr/']) {
  check(`JS uses proxy path ${p}`, src.includes(`"${p}`) || src.includes(`'${p}`) || src.includes('`' + p) || src.includes(`(\`${p}`) || src.includes(p));
}

// ---- 11. manifest / icons ---------------------------------------------------------------
check('tab icon links carry the same ?v= cache-buster (favicon.ico, .svg, icon-32.png)', (() => { const v = [...html.matchAll(/<link rel="icon"[^>]*href="([^"?]+)\?v=(\d+)"/g)]; return v.length === 3 && new Set(v.map(m => m[2])).size === 1 && ['favicon.ico','favicon.svg','icon-32.png'].every(f => v.some(m => m[1] === f)); })());
check('header logo uses the home-screen icon artwork (icon-72/108), not favicon.svg', /<div class="logo">\s*<img src="icon-72\.png" srcset="icon-72\.png 2x, icon-108\.png 3x"/.test(html));
for (const icon of manifest.icons || []) check(`manifest icon exists: ${icon.src}`, fs.existsSync(path.join(ROOT, icon.src)));
for (const f of ['favicon.svg', 'favicon.ico', 'icon-32.png', 'icon-72.png', 'icon-108.png', 'icon-180.png', 'icon-192.png', 'icon-512.png']) check(`file present: ${f}`, fs.existsSync(path.join(ROOT, f)));

// ---- 12. no secrets (AGENTS.md rule 16) --------------------------------------------------
const REPO = path.join(__dirname, '..');
const textFile = f => /\.(html|js|py|md|json|txt)$/.test(f) || f === '_redirects';
const tracked = [];
for (const dir of ['', 'site', 'scripts', 'tests', 'netlify/functions']) {
  const abs = path.join(REPO, dir);
  if (!fs.existsSync(abs)) continue;
  for (const f of fs.readdirSync(abs)) {
    const rel = dir ? `${dir}/${f}` : f;
    if (textFile(f) && fs.statSync(path.join(REPO, rel)).isFile()) tracked.push(rel);
  }
}
for (const f of tracked) {
  const t = fs.readFileSync(path.join(REPO, f), 'utf8');
  check(`no Netlify token in ${f}`, !/nfp_[A-Za-z0-9]{20,}/.test(t) && !/Bearer [A-Za-z0-9_-]{30,}/.test(t));
}

// ---- 13. housekeeping --------------------------------------------------------------------
check('no console.log left in script', !/console\.log\(/.test(src));
check('no third-party proxy preconnects', !/preconnect[^>]*(codetabs|allorigins)/.test(html));
check('altimeter shown in inches of mercury', /inHg\.toFixed\(2\)\}" Hg/.test(src));
check('runway wind text spells out Headwind/Tailwind (no checkmarks)', !/✓|✔|&#10003;/.test(src.slice(src.indexOf('Runway wind components'), src.indexOf('Runway wind components') + 4000)));

// ---- 14. ATIS Relay terms (v2.1) ---------------------------------------------------------------
check('v2.1 relay warnings: 1G0 card, Briefing View, Weather Station and KTOL panel read messages from the report on show AND the newest reply', (src.match(/relayMsgs\(d, (latest|awosLatest && awosLatest\.data)\)/g) || []).length === 4 && !/if \(shown(Data)?\) \{\s*if \(shown(Data)?\.notice/.test(src));
check('v2.1 D-ATIS: dropped 24 h after it arrived (summary and body read atisEntry)', /const ATIS_KEEP_MS = 86400000;/.test(src) && /function atisSummary\(icao\) \{\s*const e = atisEntry\(icao\)/.test(src) && /const entry = atisEntry\(icao\), err = atisErr\[icao\];/.test(src));
check('v2.1 D-ATIS: an affirmative official flag is shown', /entry && entry\.data\.official === true \? " · Marked official by ATIS Relay"/.test(src));
check('v2.1 functions: Retry-After read as seconds or an HTTP date, at least 60 s', [fnSrc, awosFn].every(f => /function retryAfterS\(/.test(f) && /Date\.parse\(v\)/.test(f) && /Math\.max\(60, s\)/.test(f)));
check('v2.1 D-ATIS function: a 429 pauses every airport (one key, one limit)', /let limited = null;/.test(fnSrc) && /const wait = limitLeft\(\);\s*if \(wait\) return reply\(503/.test(fnSrc));
check('v2.1 awos function: a recording 429 pauses everything and answers 503 with Retry-After', /if \(res\.status === 429\) \{ const ra = setLimited\(/.test(awosFn) && /if \(s\.retryAfter\) return json\(503/.test(awosFn));

// ---- 15. code-review bug fixes (v2.2) --------------------------------------------------------------
check('v2.2 header: gradient and lightning read the METAR body only (no remark lightning)', /const rawWx = \(m\.rawOb \|\| ''\)\.toUpperCase\(\)\.split\(' RMK '\)\[0\];/.test(src) && !/rmk\.includes\('LTG/.test(src));
check('v2.2 every airport keeps its card once METARs are in (both renderers)', (src.match(/if \(!m && !outage && !\(?(Array\.isArray\(metars\) && )?metars\.length\)?\) continue;/g) || []).length === 2 && !/if \(!m && !outage\) continue;/.test(src));
check('v2.2 fetch cycle: only the newest cycle applies replies and sets the outage/status', /const my = \+\+_cycleSeq, live = \(\) => my === _cycleSeq;/.test(src) && /if \(l && live\(\)\)/.test(src) && /if \(!live\(\)\) return;/.test(src));
check('v2.2 relay fetches read the body under the timeout (fetchJsonT), not fetchT', (src.match(/await fetchJsonT\(`\/\.netlify\/functions\/(atis|awos)/g) || []).length === 3 && !/fetchT\(`\/\.netlify\/functions/.test(src));
check('v2.2 AWC 204 is an empty list', (src.match(/if \(r\.status === 204\) return \[\];/g) || []).length === 2);
check('v2.2 TFR modal and link escaped; flight category only from the known set', /rows\.push\(\['State', esc\(props\.STATE\)\]\)/.test(src) && /href="\$\{esc\(t\.detailUrl\)\}"/.test(src) && /if \(!FLT_CATS\.has\(cat\)\) cat = null;/.test(src) && !/<span class="cat-badge cat-\$\{cat\}" style/.test(src));

// ---- 16. efficiency (v2.3) --------------------------------------------------------------------------
check('v2.3 identical HTML is not rewritten', /if \(container\._lastHtml === html && container\.innerHTML\) return;/.test(src));
check('v2.3 chart images bust per time slot, never per millisecond', /function chartBust\(url, ms, now = Date\.now\(\)\)/.test(src) && !/'t=' \+ Date\.now\(\)|'\?t=' \+ Date\.now\(\)/.test(src));
check('v2.3 1G0 and KTOL skip the bucket they already have', /_awosOkBucket === awosBucket\(\)/.test(src) && /_ratisOkBucket\[icao\] === ratisBucket\(\)/.test(src));
check('v2.3 main header animation pauses under the Briefing View and the Weather Station', (src.match(/headerFxCovered\(\);/g) || []).length === 4 && /_hdrFx\.setPaused\(briefOpen\(\) \|\| stationOpen\(\)\)/.test(src));

// ---- report -----------------------------------------------------------------------------
for (const p of passes) console.log('  ok   ' + p);
for (const f of failures) console.log('  FAIL ' + f);
console.log(`\n${passes.length} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
