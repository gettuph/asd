// Shared by capture-fixtures.js and the browser tests.
'use strict';

// Hosts whose replies are data the app reads (saved and replayed). Everything else outside the
// test site is an image, font, or style sheet and gets a placeholder.
const DATA_HOSTS = ['services6.arcgis.com', 'api.open-meteo.com'];
// Same-origin paths that are data (the Netlify proxies in site/_redirects). The ATIS Relay functions are
// left out on purpose: its terms forbid keeping an archive, so the tests use made-up replies instead.
const DATA_PATHS = ['/awc/', '/nws/', '/tfr/'];
// Cache-busting / time-bucket parameters that change on every call.
const VOLATILE = ['t', 'b'];

function isDataUrl(url, origin) {
  const u = new URL(url);
  if (u.origin === origin) return DATA_PATHS.some(p => u.pathname.startsWith(p));
  return DATA_HOSTS.includes(u.hostname);
}

// Same-origin requests are keyed by path + query; others by the full URL. Volatile parameters are dropped.
function fixtureKey(url, origin) {
  const u = new URL(url);
  for (const p of VOLATILE) u.searchParams.delete(p);
  const q = u.searchParams.toString();
  // AWC proxy paths carry the query in the path (/awc/metar/ids=...&format=json); keep them as written.
  const tail = u.pathname + (q ? '?' + q : '');
  return u.origin === origin ? decodeURIComponent(tail) : u.origin + decodeURIComponent(tail);
}

module.exports = { isDataUrl, fixtureKey, DATA_HOSTS, DATA_PATHS };
