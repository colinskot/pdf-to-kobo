// Where sent books are remembered.
// On Vercel (BLOB_READ_WRITE_TOKEN set) everything lives in Vercel Blob and
// deletes itself after a day. Locally it falls back to a .data folder so the
// whole flow can be tried without a Vercel account.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { put, head, list, BlobNotFoundError } from '@vercel/blob';

export const useBlob = !!process.env.BLOB_READ_WRITE_TOKEN;
export const INBOX_MS = 60 * 60 * 1000;      // a book shows on e-readers on your network for an hour
export const CODE_MS = 24 * 60 * 60 * 1000;  // its code works for a day (files delete after a day)
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
const DATA = path.join(process.cwd(), '.data');

export const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
export const validCode = (c) => /^[A-HJ-NP-Z2-9]{4}$/.test(c);

function newCode() {
  const buf = new Uint8Array(4);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/* ---------- which network a request comes from ----------
   A phone and an e-reader on the same Wi-Fi share a public IP address, so a
   book sent from one shows up on the other without typing anything. The IP is
   only kept as a salted hash. A phone may reach us over IPv6 while the
   e-reader uses IPv4, so the page also reports its public IPv4 address. */
function clientIp(req) {
  const h = req.headers;
  return String(h['x-real-ip'] || String(h['x-forwarded-for'] || '').split(',')[0] || req.socket?.remoteAddress || '').trim().replace(/^::ffff:/, '');
}
const isV4 = (ip) => /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/.test(ip);
const hash = (s) => createHash('sha256').update((process.env.NETWORK_SALT || 'pdf-to-kobo') + '|' + s).digest('hex').slice(0, 24);
export function networks(req, reportedV4) {
  const ip = clientIp(req);
  const keys = new Set();
  if (isV4(ip)) keys.add(ip);
  else if (ip.includes(':')) {
    keys.add(ip.split(':').slice(0, 4).join(':') + '::/64'); // devices on one network share the first half
    if (isV4(String(reportedV4 || ''))) keys.add(String(reportedV4));
  }
  return [...keys].map(hash);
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
    try { await writeJSON(`codes/${code}.json`, { code, at, books: recs }); }
    catch (e) { if (e.code === 'exists') continue; throw e; }
    await Promise.all(nets.flatMap((n) => recs.map((r, j) => writeJSON(`net/${n}/${at}-${code}-${j}.json`, r))));
    return { code, at };
  }
  throw new Error('Could not make a free code');
}

export async function bookByCode(code) {
  if (!validCode(code)) return null;
  const rec = await readJSON(`codes/${code}.json`);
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
