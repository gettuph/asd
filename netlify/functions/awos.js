// 1G0 AWOS and KTOL ATIS relay for the dashboard (Netlify Function, Lambda-compatible).
//
// v2.0: also serves KTOL (?icao=KTOL). The owner's second receive-only station, near JEEPZ, uploads the
// Toledo Express ATIS broadcast (118.75) to ATIS Relay, which transcribes it. KTOL is read on a 10-minute
// bucket (the ATIS normally changes hourly) to stay inside the key's 1,000 requests a day with 1G0 and the
// D-ATIS panels. ATIS Relay sends no report time for these community uploads; the dashboard shows when it
// first saw each transcript. Without ?icao the function serves 1G0, as before.
//
// Wood County (1G0) has an AWOS-3PT that isn't on the FAA network. The owner's receive-only station
// uploads each broadcast to ATIS Relay, which transcribes it. This function reads the latest
// transcript (GET /api/atis_relay_airport?icao=1G0) with the key held server-side (env ATIS_RELAY_KEY).
// It never places a phone call (no dial endpoint): the station provides the reports.
//
//   GET ?b=N          latest report. N is the current 5-minute bucket (floor(unix seconds / BUCKET_S));
//                     only the current bucket (±1 for clock skew) is accepted, and each bucket's answer
//                     is cached on Netlify's CDN, so ATIS Relay sees about one request per 5 minutes.
//   GET ?audio=ID     the recording of report ID (must be the current transcript_id). The API's audio
//                     link needs the key and redirects to a signed file that expires in 5 minutes, so the
//                     function asks for the link with the key, reads the redirect without following it,
//                     and redirects the browser to the signed file (the key never leaves the function).
//
// ATIS Relay terms (https://atisrelay.com/api_docs): key kept secret; cache <= 24 h, no archive;
// warnings and status fields passed through unchanged; back off on 429 for at least Retry-After;
// descriptive User-Agent; never read the website HTML.
'use strict';

const ICAO = '1G0';
const BUCKET_S = 300;                  // one upstream read per 5-minute bucket; must match AWOS_BUCKET_MS
const CACHE_S = 300;                   // requests without a bucket, and the warm-instance memo
const BUCKET_CACHE_S = 2 * BUCKET_S;   // a bucket URL is cached past its window, so it is fetched only once
const RATIS_BUCKET_S = 600;            // KTOL ATIS (v2.0): one upstream read per 10-minute bucket; must match RATIS_BUCKET_MS
const RATIS_CACHE_S = 600;
const RATIS_BUCKET_CACHE_S = 2 * RATIS_BUCKET_S;
// Airports this function serves; must match RELAY_ATIS_AIRPORTS (plus AWOS_ICAO) in site/index.html
const AIRPORTS = {
  [ICAO]: { bucket: BUCKET_S, cache: CACHE_S, bucketCache: BUCKET_CACHE_S },
  KTOL: { bucket: RATIS_BUCKET_S, cache: RATIS_CACHE_S, bucketCache: RATIS_BUCKET_CACHE_S },
};
const AUDIO_CDN_S = 120;               // the signed file lasts 5 min; a cached redirect is reused for 2 min
const UPSTREAM = 'https://atisrelay.com/api/atis_relay_airport';
const UA = 'ASD-BGSU/2.2 (+https://aert2800wx.netlify.app)';
const AIRPORT_KEEP = ['name', 'faa_loc_id', 'elevation', 'latitude', 'longitude', 'city', 'state_code'];
const DROP = new Set(['audio', 'feedback_token']);   // key-protected link; feedback is not ours to send
const NOTICE = 'Unofficial. Not for operational use. Confirm on frequency.';

let memo = {};      // per warm instance: icao -> { t, ttl, status, body, audio }
let audioMemo = {}; // icao -> { id, t, url } (current report only)
let limited = null; // { until, body }: a 429 on either airport, or on a recording, pauses all upstream calls (one key, one limit)

// Retry-After is seconds or an HTTP date (RFC 9110). At least 60 s, at most a day (v2.1: a date was read as 60 s).
function retryAfterS(h, now = Date.now()) {
  const v = String(h == null ? '' : h).trim();
  let s = /^\d+$/.test(v) ? parseInt(v, 10) : (v && !isNaN(Date.parse(v)) ? Math.ceil((Date.parse(v) - now) / 1000) : 60);
  if (!Number.isFinite(s)) s = 60;
  return Math.min(86400, Math.max(60, s));
}
function setLimited(h) {
  const ra = retryAfterS(h);
  limited = { until: Date.now() + ra * 1000, body: { error: 'rate_limited', retry_after: ra } };
  return ra;
}
function limitLeft() {
  if (!limited) return 0;
  const left = Math.ceil((limited.until - Date.now()) / 1000);
  if (left <= 0) { limited = null; return 0; }
  return left;
}

const json = (status, body, headers) => ({ statusCode: status, headers, body: JSON.stringify(body) });
function cacheHeaders(seconds) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': `public, max-age=${Math.min(seconds, 60)}`,
    'Netlify-CDN-Cache-Control': `public, durable, s-maxage=${seconds}, stale-while-revalidate=60`,
  };
}
const NO_STORE = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };

// Every top-level field passes through (warnings, status, anything ATIS Relay adds later) except the
// key-protected audio link and the feedback token. The airport record is trimmed to what the card uses.
function shapeResponse(data, icao = ICAO) {
  const out = { icao };
  for (const [k, v] of Object.entries(data || {})) {
    if (DROP.has(k)) continue;
    if (k === 'airport' && v && typeof v === 'object') {
      out.airport = {};
      for (const f of AIRPORT_KEEP) if (f in v) out.airport[f] = v[f];
      continue;
    }
    out[k] = v;
  }
  out.has_audio = !!(data && data.audio);
  if (!('notice' in out)) out.notice = NOTICE;
  if (!('official' in out)) out.official = false;
  out.fetched_at = new Date().toISOString();
  out.data_source = 'ATIS Relay';
  return out;
}

// Latest report from ATIS Relay (or this instance's memo). Returns { status, body, ttl, audio }.
async function latest(key, icao = ICAO) {
  const cfg = AIRPORTS[icao];
  // A report this instance already holds is still served during a pause (no upstream call either way)
  const m = memo[icao];
  if (m && Date.now() - m.t < m.ttl * 1000) return { ...m, left: Math.max(1, Math.round(m.ttl - (Date.now() - m.t) / 1000)) };
  const wait = limitLeft();
  if (wait) return { status: 503, body: { ...limited.body, retry_after: wait }, ttl: wait, retryAfter: wait };
  let res;
  try {
    res = await fetch(`${UPSTREAM}?icao=${icao}`, {
      headers: { 'X-Api-Key': key, 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch { return { status: 502, body: { error: 'upstream_unreachable' }, ttl: 30 }; }
  if (res.status === 429) {
    const ra = setLimited(res.headers.get('retry-after'));
    return { status: 503, body: limited.body, ttl: ra, retryAfter: ra };
  }
  if (res.status === 401 || res.status === 403) return { status: 502, body: { error: 'upstream_auth' }, ttl: 300 };
  if (res.status === 204) {
    memo[icao] = { t: Date.now(), ttl: cfg.cache, status: 200, body: shapeResponse({ transcript: null, call_status: 'na' }, icao), audio: null };
    return memo[icao];
  }
  if (!res.ok) return { status: 502, body: { error: 'upstream_error', status: res.status }, ttl: 30 };
  let data;
  try { data = await res.json(); } catch { return { status: 502, body: { error: 'upstream_bad_json' }, ttl: 30 }; }
  memo[icao] = { t: Date.now(), ttl: cfg.cache, status: 200, body: shapeResponse(data, icao), audio: (data && data.audio) || null };
  return memo[icao];
}

// The API's audio link (with the key) answers with a redirect to a signed file; the redirect is read,
// not followed, so the key is never sent anywhere but atisrelay.com.
async function signedAudioUrl(link, key) {
  let res;
  try {
    res = await fetch(link, { headers: { 'X-Api-Key': key, 'User-Agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(8000) });
  } catch { return { error: 'upstream_unreachable' }; }
  if (res.status === 429) { const ra = setLimited(res.headers.get('retry-after')); return { error: 'rate_limited', retryAfter: ra }; }   // v2.1: pauses everything
  const loc = res.headers.get('location');
  if (res.status >= 300 && res.status < 400 && loc && /^https:\/\//.test(loc)) return { url: loc };
  if (res.status === 401 || res.status === 403) return { error: 'upstream_auth' };
  if (res.status === 404 || res.status === 410) return { error: 'audio_expired' };
  return { error: 'upstream_error' };
}

exports.handler = async function handler(event) {
  const q = event.queryStringParameters || {};
  const key = process.env.ATIS_RELAY_KEY;
  const icao = q.icao == null || q.icao === '' ? ICAO : String(q.icao).toUpperCase();
  if (!Object.prototype.hasOwnProperty.call(AIRPORTS, icao)) return json(400, { error: 'airport_not_supported' }, NO_STORE);
  const cfg = AIRPORTS[icao];

  // ---- recording ----
  if (q.audio != null) {
    if (!/^\d{1,12}$/.test(String(q.audio))) return json(400, { error: 'bad_audio_id' }, NO_STORE);
    if (!key) return json(500, { error: 'not_configured' }, NO_STORE);
    const id = String(q.audio);
    const hit = audioMemo[icao];
    if (hit && hit.id === id && Date.now() - hit.t < AUDIO_CDN_S * 1000) {
      return { statusCode: 302, headers: { Location: hit.url, 'Cache-Control': 'no-store', 'Netlify-CDN-Cache-Control': `public, durable, s-maxage=${Math.max(1, Math.round(AUDIO_CDN_S - (Date.now() - hit.t) / 1000))}` }, body: '' };
    }
    const cur = await latest(key, icao);
    if (cur.retryAfter) return json(503, cur.body, { ...NO_STORE, 'Retry-After': String(cur.retryAfter) });
    if (cur.status !== 200) return json(502, cur.body, NO_STORE);
    if (String(cur.body.transcript_id) !== id || !cur.audio) return json(404, { error: 'audio_not_current' }, NO_STORE);
    const wait = limitLeft();   // the report may come from the memo while upstream calls are paused
    if (wait) return json(503, { error: 'rate_limited', retry_after: wait }, { ...NO_STORE, 'Retry-After': String(wait) });
    const s = await signedAudioUrl(cur.audio, key);
    if (s.retryAfter) return json(503, { error: 'rate_limited', retry_after: s.retryAfter }, { ...NO_STORE, 'Retry-After': String(s.retryAfter) });
    if (!s.url) return json(s.error === 'audio_expired' ? 404 : 502, { error: s.error }, NO_STORE);
    audioMemo[icao] = { id, t: Date.now(), url: s.url };   // only the current report is kept
    return { statusCode: 302, headers: { Location: s.url, 'Cache-Control': 'no-store', 'Netlify-CDN-Cache-Control': `public, durable, s-maxage=${AUDIO_CDN_S}` }, body: '' };
  }

  // ---- latest report ----
  let okTtl = cfg.cache;
  if (q.b != null && q.b !== '') {
    const b = Number(q.b), cur = Math.floor(Date.now() / 1000 / cfg.bucket);
    if (!/^\d+$/.test(String(q.b)) || Math.abs(b - cur) > 1) return json(400, { error: 'bad_bucket', bucket: cur }, NO_STORE);
    okTtl = cfg.bucketCache;
  }
  if (!key) return json(500, { error: 'not_configured' }, cacheHeaders(60));
  const r = await latest(key, icao);
  if (r.retryAfter) return json(503, r.body, { ...cacheHeaders(r.retryAfter), 'Retry-After': String(r.retryAfter) });
  if (r.status !== 200) return json(r.status, r.body, cacheHeaders(r.left || r.ttl));
  return json(200, r.body, cacheHeaders(r.left && r.left < cfg.cache ? r.left : okTtl));
};

// for tests
exports._internals = { ICAO, BUCKET_S, CACHE_S, RATIS_BUCKET_S, AIRPORTS, AUDIO_CDN_S, UA, NOTICE, shapeResponse, retryAfterS, reset: () => { memo = {}; audioMemo = {}; limited = null; } };
