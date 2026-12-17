import { useBlob } from '../lib/store.js';
import { json } from '../lib/http.js';
// ipv4: the IPv4-only host that serves /api/whoami, if one is set up.
const ipv4 = /^[a-z0-9.-]+$/i.test(process.env.IPV4_HOST || '') ? process.env.IPV4_HOST : null;
export default function handler(req, res) { json(res, 200, { blob: useBlob, ipv4 }); }
