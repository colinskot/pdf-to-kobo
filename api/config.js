import { useBlob } from '../lib/store.js';
import { json } from '../lib/http.js';
// ipv4: the IPv4-only host that serves /api/whoami, if one is set up.
const ipv4 = /^[a-z0-9.-]+$/i.test(process.env.IPV4_HOST || '') ? process.env.IPV4_HOST : null;
export default function handler(req, res) {
  // Deployed without a Blob store, books have nowhere to go (Vercel's disk is read-only).
  // A 404 tells the page to offer Download instead of a Send that can only fail.
  if (!useBlob && process.env.VERCEL) return json(res, 404, { error: 'Sending is not set up: connect a Blob store' });
  json(res, 200, { blob: useBlob, ipv4 });
}
