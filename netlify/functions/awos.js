// 1G0 AWOS relay for the dashboard (Netlify Function, Lambda-compatible).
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
const AUDIO_CDN_S = 120;               // the signed file lasts 5 min; a cached redirect is reused for 2 min
const UPSTREAM = 'https://atisrelay.com/api/atis_relay_airport';
const UA = 'ASD-BGSU/1.58 (+https://aert2800wx.netlify.app)';
const AIRPORT_KEEP = ['name', 'faa_loc_id', 'elevation', 'latitude', 'longitude', 'city', 'state_code'];
const DROP = new Set(['audio', 'feedback_token']);   // key-protected link; feedback is not ours to send
const NOTICE = 'Unofficial. Not for operational use. Confirm on frequency.';

let memo = null;    // per warm instance: { t, ttl, status, body, audio }
let audioMemo = {}; // transcript_id -> { t, url }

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
function shapeResponse(data) {
  const out = { icao: ICAO };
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
async function latest(key) {
  if (memo && Date.now() - memo.t < memo.ttl * 1000) return { ...memo, left: Math.max(1, Math.round(memo.ttl - (Date.now() - memo.t) / 1000)) };
  let res;
  try {
    res = await fetch(`${UPSTREAM}?icao=${ICAO}`, {
      headers: { 'X-Api-Key': key, 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch { return { status: 502, body: { error: 'upstream_unreachable' }, ttl: 30 }; }
  if (res.status === 429) {
    const ra = Math.max(60, parseInt(res.headers.get('retry-after') || '60', 10) || 60);
    memo = { t: Date.now(), ttl: ra, status: 503, body: { error: 'rate_limited', retry_after: ra }, audio: null };
    return { ...memo, retryAfter: ra };
  }
  if (res.status === 401 || res.status === 403) return { status: 502, body: { error: 'upstream_auth' }, ttl: 300 };
  if (res.status === 204) {
    memo = { t: Date.now(), ttl: CACHE_S, status: 200, body: shapeResponse({ transcript: null, call_status: 'na' }), audio: null };
    return memo;
  }
  if (!res.ok) return { status: 502, body: { error: 'upstream_error', status: res.status }, ttl: 30 };
  let data;
  try { data = await res.json(); } catch { return { status: 502, body: { error: 'upstream_bad_json' }, ttl: 30 }; }
  memo = { t: Date.now(), ttl: CACHE_S, status: 200, body: shapeResponse(data), audio: (data && data.audio) || null };
  return memo;
}

// The API's audio link (with the key) answers with a redirect to a signed file; the redirect is read,
// not followed, so the key is never sent anywhere but atisrelay.com.
async function signedAudioUrl(link, key) {
  let res;
  try {
    res = await fetch(link, { headers: { 'X-Api-Key': key, 'User-Agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(8000) });
  } catch { return { error: 'upstream_unreachable' }; }
  if (res.status === 429) return { error: 'rate_limited' };
  const loc = res.headers.get('location');
  if (res.status >= 300 && res.status < 400 && loc && /^https:\/\//.test(loc)) return { url: loc };
  if (res.status === 401 || res.status === 403) return { error: 'upstream_auth' };
  if (res.status === 404 || res.status === 410) return { error: 'audio_expired' };
  return { error: 'upstream_error' };
}

exports.handler = async function handler(event) {
  const q = event.queryStringParameters || {};
  const key = process.env.ATIS_RELAY_KEY;

  // ---- recording ----
  if (q.audio != null) {
    if (!/^\d{1,12}$/.test(String(q.audio))) return json(400, { error: 'bad_audio_id' }, NO_STORE);
    if (!key) return json(500, { error: 'not_configured' }, NO_STORE);
    const id = String(q.audio);
    const hit = audioMemo[id];
    if (hit && Date.now() - hit.t < AUDIO_CDN_S * 1000) {
      return { statusCode: 302, headers: { Location: hit.url, 'Cache-Control': 'no-store', 'Netlify-CDN-Cache-Control': `public, durable, s-maxage=${Math.max(1, Math.round(AUDIO_CDN_S - (Date.now() - hit.t) / 1000))}` }, body: '' };
    }
    const cur = await latest(key);
    if (cur.status !== 200) return json(cur.status === 503 ? 503 : 502, cur.body, NO_STORE);
    if (String(cur.body.transcript_id) !== id || !cur.audio) return json(404, { error: 'audio_not_current' }, NO_STORE);
    const s = await signedAudioUrl(cur.audio, key);
    if (!s.url) return json(s.error === 'audio_expired' ? 404 : 502, { error: s.error }, NO_STORE);
    audioMemo = { [id]: { t: Date.now(), url: s.url } };   // only the current report is kept
    return { statusCode: 302, headers: { Location: s.url, 'Cache-Control': 'no-store', 'Netlify-CDN-Cache-Control': `public, durable, s-maxage=${AUDIO_CDN_S}` }, body: '' };
  }

  // ---- latest report ----
  let okTtl = CACHE_S;
  if (q.b != null && q.b !== '') {
    const b = Number(q.b), cur = Math.floor(Date.now() / 1000 / BUCKET_S);
    if (!/^\d+$/.test(String(q.b)) || Math.abs(b - cur) > 1) return json(400, { error: 'bad_bucket', bucket: cur }, NO_STORE);
    okTtl = BUCKET_CACHE_S;
  }
  if (!key) return json(500, { error: 'not_configured' }, cacheHeaders(60));
  const r = await latest(key);
  if (r.retryAfter) return json(503, r.body, { ...cacheHeaders(r.retryAfter), 'Retry-After': String(r.retryAfter) });
  if (r.status !== 200) return json(r.status, r.body, cacheHeaders(r.left || r.ttl));
  return json(200, r.body, cacheHeaders(r.left && r.left < CACHE_S ? r.left : okTtl));
};

// for tests
exports._internals = { ICAO, BUCKET_S, CACHE_S, AUDIO_CDN_S, UA, NOTICE, shapeResponse, reset: () => { memo = null; audioMemo = {}; } };
