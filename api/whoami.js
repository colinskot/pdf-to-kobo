// Served from the IPv4-only host (IPV4_HOST): a short-lived, signed note of the
// IPv4 address this request came from. The site sends it with /api/send and
// /api/inbox so a phone on IPv6 and an e-reader on IPv4 still match.
import { ipv4Proof } from '../lib/store.js';
import { json } from '../lib/http.js';

// Only pages on this site's own domain may read the note. Otherwise any other
// website a person visits could fetch it and use it to read their inbox.
function allowedOrigin(req) {
  const origin = String(req.headers.origin || '');
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(':')[0].toLowerCase();
  const site = host.split('.').slice(1).join('.'); // v4.example.com → example.com
  let o;
  try { o = new URL(origin); } catch { return null; }
  if (!site.includes('.')) return null;
  return o.hostname === site || o.hostname.endsWith('.' + site) ? origin : null;
}

export default function handler(req, res) {
  const origin = allowedOrigin(req);
  res.setHeader('Vary', 'Origin');
  if (!origin) return json(res, 403, { error: 'Not allowed' });
  res.setHeader('Access-Control-Allow-Origin', origin);
  json(res, 200, { proof: ipv4Proof(req) });
}
