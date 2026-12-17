// Where sent books are remembered.
// On Vercel (BLOB_READ_WRITE_TOKEN set) everything lives in Vercel Blob and
// deletes itself after a day. Locally it falls back to a .data folder so the
// whole flow can be tried without a Vercel account.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { put, head, list, BlobNotFoundError } from '@vercel/blob';

export const useBlob = !!process.env.BLOB_READ_WRITE_TOKEN;
export const INBOX_MS = 60 * 60 * 1000;  // a book shows on e-readers on your network for an hour
export const CODE_MS = 60 * 60 * 1000;   // and its code works for an hour (files delete after a day)
export const CODE_LEN = 5;               // 32^5 ≈ 33 million codes; with an hour's life and the /api/ rate limit, too many to guess
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
const DATA = path.join(process.cwd(), '.data');

export const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LEN);
export const validCode = (c) => new RegExp(`^[A-HJ-NP-Z2-9]{${CODE_LEN}}$`).test(c);

function newCode(len = CODE_LEN) {
  const buf = new Uint8Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/* ---------- the server's secret ----------
   Record paths and network keys are derived from a secret, so the public Blob
   URLs can't be worked out from a code or an IP address. NETWORK_SALT is used
   if set; otherwise the Blob token, which is already secret. */
const SECRET = process.env.NETWORK_SALT || process.env.BLOB_READ_WRITE_TOKEN || 'local-dev';
const mac = (label, s) => createHmac('sha256', SECRET).update(label + '|' + s).digest('base64url');
const codePath = (code) => `codes/${mac('code', code).slice(0, 32)}.json`;

/* ---------- which store sent files must live in ---------- */
// The token reads vercel_blob_rw_<storeId>_<secret>; its files are served from <storeId>.public.blob.vercel-storage.com.
export const blobHost = useBlob
  ? `${String(process.env.BLOB_READ_WRITE_TOKEN).split('_')[3] || ''}.public.blob.vercel-storage.com`.toLowerCase()
  : null;

/* ---------- which network a request comes from ----------
   A phone and an e-reader on the same Wi-Fi share a public IP address, so a
   book sent from one shows up on the other without typing anything. The IP is
   only kept as a keyed hash.
   A phone may reach us over IPv6 while the e-reader uses IPv4. To match them,
   the page can fetch /api/whoami from an IPv4-only host (IPV4_HOST), which
   signs the IPv4 address it saw. Only that signed proof is accepted: an IPv4
   address the browser merely claims could be anyone's. */
function clientIp(req) {
  const h = req.headers;
  return String(h['x-real-ip'] || String(h['x-forwarded-for'] || '').split(',')[0] || req.socket?.remoteAddress || '').trim().replace(/^::ffff:/, '');
}
const isV4 = (ip) => /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(ip);
const netKey = (s) => mac('net', s).slice(0, 24).replace(/[^A-Za-z0-9]/g, 'x');
const PROOF_MS = 15 * 60 * 1000;

// For /api/whoami: a signed note of the requester's IPv4 address, or null if it came over IPv6.
export function ipv4Proof(req) {
  const ip = clientIp(req);
  if (!isV4(ip)) return null;
  const exp = Date.now() + PROOF_MS;
  return `${ip}.${exp}.${mac('ip4', ip + '|' + exp)}`;
}
function checkProof(proof) {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})\.(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(String(proof || ''));
  if (!m || !isV4(m[1]) || Number(m[2]) < Date.now() || Number(m[2]) > Date.now() + PROOF_MS) return null;
  const want = Buffer.from(mac('ip4', m[1] + '|' + m[2])), got = Buffer.from(m[3]);
  return want.length === got.length && timingSafeEqual(want, got) ? m[1] : null;
}
export function networks(req, ip4proof) {
  const ip = clientIp(req);
  const keys = new Set();
  if (isV4(ip)) keys.add(ip);
  else if (ip.includes(':')) {
    keys.add(ip.split(':').slice(0, 4).join(':') + '::/64'); // devices on one network share the first half
    const v4 = checkProof(ip4proof);
    if (v4) keys.add(v4);
  }
  return [...keys].map(netKey);
}

/* ---------- JSON records ---------- */
async function readJSON(p) {
  if (useBlob) {
    let meta;
    try { meta = await head(p); } catch (e) { if (e instanceof BlobNotFoundError) return null; throw e; }
    const r = await fetch(meta.url, { cache: 'no-store' });
    return r.ok ? r.json() : null;
  }
  try { return JSON.parse(await fs.readFile(path.join(DATA, p), 'utf8')); } catch { return null; }
}

// Writes once; throws {code:'exists'} if the record is already there.
async function writeJSON(p, obj) {
  const body = JSON.stringify(obj);
  if (useBlob) {
    try {
      await put(p, body, { access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: false, cacheControlMaxAge: 60, ttlDays: 1 });
    } catch (e) {
      if (/already exists/i.test(String(e && e.message))) throw Object.assign(new Error('exists'), { code: 'exists' });
      throw e;
    }
    return;
  }
  const f = path.join(DATA, p);
  await fs.mkdir(path.dirname(f), { recursive: true });
  try { await fs.writeFile(f, body, { flag: 'wx' }); }
  catch (e) { if (e.code === 'EEXIST') throw Object.assign(new Error('exists'), { code: 'exists' }); throw e; }
}

/* ---------- books ----------
   One send can carry several books. They share one code; each also gets its
   own entry under the network, so the e-reader lists them one by one. */
export const MAX_BATCH = 20;
export async function saveBooks(books, nets) {
  for (let i = 0; i < 12; i++) {
    const code = newCode(), at = Date.now();
    const recs = books.map((b) => ({ ...b, code, at }));
    try { await writeJSON(codePath(code), { code, at, books: recs }); }
    catch (e) { if (e.code === 'exists') continue; throw e; }
    await Promise.all(nets.flatMap((n) => recs.map((r, j) => writeJSON(`net/${n}/${at}-${code}-${j}.json`, r))));
    return { code, at };
  }
  throw new Error('Could not make a free code');
}

export async function bookByCode(code) {
  if (!validCode(code)) return null;
  const rec = await readJSON(codePath(code));
  if (!rec) return null;
  return { books: rec.books || [rec], expired: Date.now() - rec.at > CODE_MS }; // older records hold one book
}

// Books sent from this network in the last hour, newest first.
export async function inbox(nets) {
  const since = Date.now() - INBOX_MS, paths = new Set();
  for (const n of nets) {
    if (useBlob) {
      const { blobs } = await list({ prefix: `net/${n}/`, limit: 200 });
      blobs.forEach((b) => paths.add(b.pathname));
    } else {
      try { (await fs.readdir(path.join(DATA, 'net', n))).forEach((f) => paths.add(`net/${n}/${f}`)); } catch {}
    }
  }
  // file names are <time>-<code>.json (one book) or <time>-<code>-<n>.json (one of several)
  const recent = [...paths].map((p) => {
    const [at, ...key] = p.split('/').pop().replace('.json', '').split('-');
    return { p, at: Number(at), key: key.join('-') };
  }).filter((x) => x.at > since).sort((a, b) => b.at - a.at || a.key.localeCompare(b.key, 'en', { numeric: true }));
  const seen = new Set(), out = [];
  for (const x of recent) {
    if (seen.has(x.key)) continue; // the same book reached us under two network keys
    seen.add(x.key);
    if (out.length >= MAX_BATCH) break;
    out.push(x.p);
  }
  // a book sent twice is listed once: the newest copy
  const names = new Set();
  return (await Promise.all(out.map(readJSON))).filter((r) => r && !names.has(r.name) && names.add(r.name));
}

/* ---------- files (local mode only; on Vercel the browser uploads straight to Blob) ---------- */
export async function saveLocalFile(name, buf) {
  const rel = `files/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}/${name}`;
  const f = path.join(DATA, rel);
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, buf);
  return rel;
}
export async function readLocalFile(rel) {
  const clean = path.posix.normalize(String(rel));
  if (!/^files\/[a-z0-9]+\/[A-Za-z0-9._-]+$/.test(clean)) return null;
  try { return await fs.readFile(path.join(DATA, clean)); } catch { return null; }
}

/* ---------- codes shown on the e-reader ----------
   The e-reader asks for a short code and shows it; the phone types it in to
   deliver books there. The code is only an address. Reading the delivered
   books takes the e-reader's own secret, which is long, random and never
   shown or typed, so a guessed code can't reveal anyone's books. At worst it
   drops a book on a stranger's waiting e-reader, for the few minutes the code
   lives. */
export const PAIR_LEN = 4;                // 32^4 ≈ 1 million: plenty for an address that lives 10 minutes
export const PAIR_MS = 10 * 60 * 1000;
export const MAX_DELIVERIES = 20;
export const validPair = (c) => new RegExp(`^[A-HJ-NP-Z2-9]{${PAIR_LEN}}$`).test(c);
export const normPair = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, PAIR_LEN);
export const validSecret = (s) => /^[A-Za-z0-9_-]{32}$/.test(String(s || ''));
const pairPath = (code) => `pairs/${mac('pair', code).slice(0, 32)}.json`;
const boxId = (secret) => mac('box', secret).slice(0, 32).replace(/[^A-Za-z0-9]/g, 'x');
const boxPath = (box, n) => `box/${box}/${n}.json`;

// A fresh code for an e-reader. Pass its secret back to keep the same mailbox under a new code.
export async function newPair(secret) {
  if (!validSecret(secret)) secret = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url');
  const box = boxId(secret);
  for (let i = 0; i < 12; i++) {
    const code = newCode(PAIR_LEN);
    try { await writeJSON(pairPath(code), { at: Date.now(), box }); }
    catch (e) { if (e.code === 'exists') continue; throw e; }
    return { code, secret, ttl: PAIR_MS };
  }
  throw new Error('Could not make a free code');
}

// Puts the books sent under a phone's code into the mailbox of the e-reader showing pairCode.
export async function deliver(sendCode, pairCode) {
  if (!validPair(pairCode)) return { error: 'pair' };
  const [sent, pair] = await Promise.all([bookByCode(sendCode), readJSON(pairPath(pairCode))]);
  if (!pair || Date.now() - pair.at > PAIR_MS) return { error: 'pair' };
  if (!sent || sent.expired) return { error: 'send' };
  for (let n = 0; n < MAX_DELIVERIES; n++) {
    try { await writeJSON(boxPath(pair.box, n), { at: Date.now(), books: sent.books }); }
    catch (e) { if (e.code === 'exists') continue; throw e; }
    return { count: sent.books.length };
  }
  return { error: 'full' };
}

// What has reached this e-reader's mailbox, from delivery number `from` on (delivered in the last hour).
export async function mailbox(secret, from = 0) {
  const box = boxId(secret), books = [];
  let n = Math.max(0, Math.min(MAX_DELIVERIES, Number(from) | 0));
  for (; n < MAX_DELIVERIES; n++) {
    const rec = await readJSON(boxPath(box, n));
    if (!rec) break;
    if (Date.now() - rec.at < INBOX_MS) books.push(...(rec.books || []));
  }
  return { books, next: n };
}
