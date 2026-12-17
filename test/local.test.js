// The send / inbox / code flow in local mode (no Blob token), with books kept in a temp folder.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from './helpers.js';

delete process.env.BLOB_READ_WRITE_TOKEN;
process.env.NETWORK_SALT = 'test-secret';
process.env.IPV4_HOST = 'v4.example.com';
const dir = mkdtempSync(path.join(tmpdir(), 'pdf-to-kobo-'));
process.chdir(dir);

let store, send, inbox, whoami, upload;
before(async () => {
  store = await import('../lib/store.js');
  send = (await import('../api/send.js')).default;
  inbox = (await import('../api/inbox.js')).default;
  whoami = (await import('../api/whoami.js')).default;
  upload = (await import('../api/local-upload.js')).default;
});

async function sendBook(headers, extra = {}) {
  const url = '/api/file?p=files%2Fabc123%2Fbook.epub&f=epub';
  const r = await call(send, { method: 'POST', headers, body: { url, format: 'epub', title: 'A book', name: 'book.epub', ...extra } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json.code;
}

test('codes are 6 characters from the unambiguous alphabet', async () => {
  const code = await sendBook({ 'x-real-ip': '198.51.100.1' });
  assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(store.CODE_LEN, 6);
});

test('a code finds its book; a wrong or short code does not', async () => {
  const code = await sendBook({ 'x-real-ip': '198.51.100.2' });
  const ok = await call(inbox, { query: { code: code.toLowerCase() }, headers: { 'x-real-ip': '192.0.2.99' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.books[0].code, code);
  assert.equal((await call(inbox, { query: { code: 'ZZZZZZ' } })).status, 404);
  assert.equal((await call(inbox, { query: { code: code.slice(0, 4) } })).status, 404);
});

test('code records are not stored under the code itself', async () => {
  const code = await sendBook({ 'x-real-ip': '198.51.100.3' });
  const files = readdirSync(path.join(dir, '.data', 'codes'));
  assert.ok(files.length > 0);
  for (const f of files) assert.ok(!f.includes(code), `${f} reveals the code`);
});

test('codes expire after an hour', async () => {
  const code = await sendBook({ 'x-real-ip': '198.51.100.4' });
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + store.CODE_MS + 1000;
    assert.equal((await call(inbox, { query: { code } })).status, 404);
  } finally { Date.now = realNow; }
});

test('the inbox shows books from the same network only', async () => {
  await sendBook({ 'x-real-ip': '198.51.100.5' });
  const same = await call(inbox, { headers: { 'x-real-ip': '198.51.100.5' } });
  assert.equal(same.json.books.length, 1);
  const other = await call(inbox, { headers: { 'x-real-ip': '198.51.100.6' } });
  assert.equal(other.json.books.length, 0);
});

test('a claimed IPv4 address is ignored: nobody can read or fill another network\'s inbox', async () => {
  await sendBook({ 'x-real-ip': '198.51.100.7' });
  const attacker = { 'x-real-ip': '2001:db8:dead:beef::1' };
  // the old, unsigned parameter
  assert.equal((await call(inbox, { headers: attacker, query: { ip4: '198.51.100.7' } })).json.books.length, 0);
  // a forged proof
  const forged = `198.51.100.7.${Date.now() + 60000}.${'A'.repeat(43)}`;
  assert.equal((await call(inbox, { headers: { ...attacker, 'x-ipv4-proof': forged } })).json.books.length, 0);
  assert.equal((await call(inbox, { headers: attacker, query: { ip4proof: forged } })).json.books.length, 0);
  // pushing a book into someone else's inbox
  await sendBook(attacker, { ip4: '198.51.100.8', ip4proof: forged });
  assert.equal((await call(inbox, { headers: { 'x-real-ip': '198.51.100.8' } })).json.books.length, 0);
});

test('a real signed proof links an IPv6 phone to an IPv4 e-reader', async () => {
  const w = await call(whoami, { headers: { 'x-real-ip': '198.51.100.9', host: 'v4.example.com', origin: 'https://example.com' } });
  assert.equal(w.status, 200);
  assert.ok(w.json.proof);
  await sendBook({ 'x-real-ip': '2001:db8:1:2::5' }, { ip4proof: w.json.proof });
  assert.equal((await call(inbox, { headers: { 'x-real-ip': '198.51.100.9' } })).json.books.length, 1);
});

test('a proof is refused once it expires, or if it is altered', async () => {
  const w = await call(whoami, { headers: { 'x-real-ip': '198.51.100.10', host: 'v4.example.com', origin: 'https://example.com' } });
  const phone = { 'x-real-ip': '2001:db8:3:4::5' };
  const altered = w.json.proof.replace('198.51.100.10', '198.51.100.11');
  await sendBook(phone, { ip4proof: altered });
  assert.equal((await call(inbox, { headers: { 'x-real-ip': '198.51.100.11' } })).json.books.length, 0);
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + 16 * 60 * 1000;
    await sendBook(phone, { ip4proof: w.json.proof });
  } finally { Date.now = realNow; }
  assert.equal((await call(inbox, { headers: { 'x-real-ip': '198.51.100.10' } })).json.books.length, 0);
});

test('whoami only answers pages on the site\'s own domain, over https', async () => {
  const ask = (origin, ip = '198.51.100.12') => call(whoami, { headers: { 'x-real-ip': ip, host: 'v4.example.com', ...(origin ? { origin } : {}) } });
  assert.equal((await ask('https://example.com')).status, 200);
  assert.equal((await ask('https://www.example.com')).headers['access-control-allow-origin'], 'https://www.example.com');
  for (const bad of ['https://evil.com', 'https://example.com.evil.com', 'https://notexample.com', 'null', undefined,
    'http://example.com', 'https://example.com:444', 'https://user@example.com'])
    assert.equal((await ask(bad)).status, 403, String(bad));
  // over IPv6 there is no IPv4 address to vouch for
  assert.equal((await ask('https://example.com', '2001:db8::1')).json.proof, null);
});

test('whoami trusts IPV4_HOST, never the request\'s Host header', async () => {
  const ask = (host, origin) => call(whoami, { headers: { 'x-real-ip': '198.51.100.13', host, origin } });
  // the attack the review found: another vercel.app site asking a vercel.app deployment
  assert.equal((await ask('pdf-to-kobo.vercel.app', 'https://evil.vercel.app')).status, 404);
  assert.equal((await ask('pdf-to-kobo-git-x-me.vercel.app', 'https://evil.vercel.app')).status, 404);
  assert.equal((await ask('v4.evil.com', 'https://evil.com')).status, 404);
  const saved = process.env.IPV4_HOST;
  try {
    delete process.env.IPV4_HOST;
    assert.equal((await ask('v4.example.com', 'https://example.com')).status, 404);
    process.env.IPV4_HOST = 'pdf-to-kobo.vercel.app';
    assert.equal((await ask('pdf-to-kobo.vercel.app', 'https://evil.vercel.app')).status, 403);
  } finally { process.env.IPV4_HOST = saved; }
});

test('the IPv4 proof is read from a header, not the URL', async () => {
  const w = await call(whoami, { headers: { 'x-real-ip': '198.51.100.14', host: 'v4.example.com', origin: 'https://example.com' } });
  await sendBook({ 'x-real-ip': '198.51.100.14' });
  const phone = { 'x-real-ip': '2001:db8:5:6::7' };
  assert.equal((await call(inbox, { headers: phone, query: { ip4proof: w.json.proof } })).json.books.length, 0);
  assert.equal((await call(inbox, { headers: { ...phone, 'x-ipv4-proof': w.json.proof } })).json.books.length, 1);
});

test('several books share one code, and each link is checked', async () => {
  const url = (n) => `/api/file?p=files%2Fabc123%2Fbook${n}.epub&f=epub`;
  const books = [1, 2, 3].map((n) => ({ url: url(n), format: 'epub', title: `Book ${n}`, name: `book${n}.epub` }));
  const r = await call(send, { method: 'POST', headers: { 'x-real-ip': '198.51.100.20' }, body: { books } });
  assert.equal(r.status, 200);
  assert.match(r.json.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal((await call(inbox, { query: { code: r.json.code } })).json.books.length, 3);
  // one bad link spoils the whole batch
  const bad = [...books, { url: 'https://evil.example/x.epub', format: 'epub' }];
  assert.equal((await call(send, { method: 'POST', body: { books: bad } })).status, 400);
  // a claimed IPv4 address in a batch is ignored too
  await call(send, { method: 'POST', headers: { 'x-real-ip': '2001:db8:9::1' }, body: { books, ip4: '198.51.100.21' } });
  assert.equal((await call(inbox, { headers: { 'x-real-ip': '198.51.100.21' } })).json.books.length, 0);
});

test('send rejects file links outside local storage', async () => {
  for (const url of ['https://evil.example/book.epub', '/api/file?p=..%2Fsecret&f=epub'])
    assert.equal((await call(send, { method: 'POST', body: { url, format: 'epub' } })).status, 400, url);
});

test('local upload still works end to end', async () => {
  const req = { method: 'POST', query: { format: 'epub', name: 'x.epub' }, headers: {}, async *[Symbol.asyncIterator]() { yield Buffer.from('x'); } };
  const res = { setHeader() {}, end(b) { this.body = b; } };
  await upload(req, res);
  assert.match(JSON.parse(res.body).url, /^\/api\/file\?p=files%2F[a-z0-9]+%2Fx\.epub&f=epub$/);
});
