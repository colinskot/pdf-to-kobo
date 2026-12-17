// Served from the IPv4-only host (IPV4_HOST): a short-lived, signed note of the
// IPv4 address this request came from. The site sends it with /api/send and
// /api/inbox so a phone on IPv6 and an e-reader on IPv4 still match.
import { ipv4Proof } from '../lib/store.js';
import { json } from '../lib/http.js';

// Only pages on the site's own domain may read the note: the parent domain of
// IPV4_HOST (v4.example.com → example.com) and its subdomains, over https.
// Otherwise any other website a person visits could fetch the note and use it
// to read their inbox. Everything comes from the environment, never from the
// request's Host header, and shared domains like vercel.app are refused.
const SHARED = /(^|\.)(vercel\.app|vercel\.sh|now\.sh)$/;
export function allowedOrigin(origin, ipv4Host = process.env.IPV4_HOST) {
  const v4 = String(ipv4Host || '').toLowerCase();
  const site = v4.split('.').slice(1).join('.');
  if (!site.includes('.') || SHARED.test(v4)) return null;
  let o;
  try { o = new URL(String(origin || '')); } catch { return null; }
  if (o.protocol !== 'https:' || o.port || o.username || o.password) return null;
  return o.hostname === site || o.hostname.endsWith('.' + site) ? o.origin : null;
}

export default function handler(req, res) {
  const v4 = String(process.env.IPV4_HOST || '').toLowerCase();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  if (!v4 || host !== v4) return json(res, 404, { error: 'Not found' });
  const origin = allowedOrigin(req.headers.origin, v4);
  res.setHeader('Vary', 'Origin');
  if (!origin) return json(res, 403, { error: 'Not allowed' });
  res.setHeader('Access-Control-Allow-Origin', origin);
  json(res, 200, { proof: ipv4Proof(req) });
}
