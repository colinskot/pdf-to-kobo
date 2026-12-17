// The e-reader shows a short code; the phone types it to deliver books there. Local mode, temp folder.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { call } from './helpers.js';

delete process.env.BLOB_READ_WRITE_TOKEN;
process.env.NETWORK_SALT = 'test-secret';
process.chdir(mkdtempSync(path.join(tmpdir(), 'pdf-to-kobo-pair-')));

let store, send, pair, deliver;
before(async () => {
  store = await import('../lib/store.js');
  send = (await import('../api/send.js')).default;
  pair = (await import('../api/pair.js')).default;
  deliver = (await import('../api/deliver.js')).default;
});

const url = '/api/file?p=files%2Fabc123%2Fbook.epub&f=epub';
async function sendBook(title = 'A book', ip = '203.0.113.50') {
  const r = await call(send, { method: 'POST', headers: { 'x-real-ip': ip }, body: { url, format: 'epub', title, name: 'book.epub' } });
  assert.equal(r.status, 200);
  return r.json.code;
}
const newPair = async (body = {}) => (await call(pair, { method: 'POST', body })).json;
const check = async (secret, from = 0) => (await call(pair, { method: 'POST', body: { secret, check: 1, from } })).json;

test('an e-reader gets a 4-character code and a long secret', async () => {
  const p = await newPair();
  assert.match(p.code, /^[A-HJ-NP-Z2-9]{4}$/);
  assert.match(p.secret, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(p.ttl, store.PAIR_MS);
  assert.deepEqual(await check(p.secret), { books: [], next: 0 });
});

test('typing the e-reader\'s code on the phone delivers the books there', async () => {
  const p = await newPair();
  const code = await sendBook('Delivered book');
  const r = await call(deliver, { method: 'POST', body: { code, pair: p.code.toLowerCase() } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.count, 1);
  const got = await check(p.secret);
  assert.equal(got.books.length, 1);
  assert.equal(got.books[0].title, 'Delivered book');
  assert.equal(got.next, 1);
  // asking again from `next` returns only what's new
  assert.deepEqual((await check(p.secret, got.next)).books, []);
  await call(deliver, { method: 'POST', body: { code: await sendBook('Second'), pair: p.code } });
  assert.deepEqual((await check(p.secret, got.next)).books.map((b) => b.title), ['Second']);
});

test('the code is only an address: without the secret nothing can be read', async () => {
  const p = await newPair();
  await call(deliver, { method: 'POST', body: { code: await sendBook('Private'), pair: p.code } });
  const other = await newPair(); // someone else's secret
  assert.deepEqual((await check(other.secret)).books, []);
  for (const secret of [p.code, '', 'x'.repeat(31), undefined])
    assert.equal((await call(pair, { method: 'POST', body: { secret, check: 1 } })).status, 400, String(secret));
  // and the answer for a new code never carries anyone's books
  assert.deepEqual(Object.keys(await newPair({ code: p.code })).sort(), ['code', 'secret', 'ttl']);
});

test('a new code keeps the same mailbox when the secret is passed back', async () => {
  const p = await newPair();
  await call(deliver, { method: 'POST', body: { code: await sendBook('Kept'), pair: p.code } });
  const again = await newPair({ secret: p.secret });
  assert.equal(again.secret, p.secret);
  assert.notEqual(again.code, undefined);
  assert.deepEqual((await check(again.secret)).books.map((b) => b.title), ['Kept']);
});

test('codes on the e-reader expire after 10 minutes', async () => {
  const p = await newPair();
  const code = await sendBook();
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + store.PAIR_MS + 1000;
    const r = await call(deliver, { method: 'POST', body: { code, pair: p.code } });
    assert.equal(r.status, 404);
    assert.match(r.json.error, /isn’t showing on any e-reader/);
  } finally { Date.now = realNow; }
});

test('wrong or unknown codes are refused, and so is an expired send', async () => {
  const p = await newPair();
  const code = await sendBook();
  for (const bad of ['', 'ABC', 'ZZZZ', 'O0I1'])
    assert.equal((await call(deliver, { method: 'POST', body: { code, pair: bad } })).status, 404, bad);
  assert.equal((await call(deliver, { method: 'POST', body: { code: 'ZZZZZ', pair: p.code } })).status, 404);
  const realNow = Date.now;
  try {
    Date.now = () => realNow() + store.CODE_MS + 1000;
    const p2 = await newPair(); // made "now", so only the send is old
    const r = await call(deliver, { method: 'POST', body: { code, pair: p2.code } });
    assert.match(r.json.error, /expired/);
  } finally { Date.now = realNow; }
});

test('one mailbox takes a limited number of deliveries', async () => {
  const p = await newPair();
  const code = await sendBook();
  for (let i = 0; i < store.MAX_DELIVERIES; i++)
    assert.equal((await call(deliver, { method: 'POST', body: { code, pair: p.code } })).status, 200);
  const r = await call(deliver, { method: 'POST', body: { code, pair: p.code } });
  assert.equal(r.status, 404);
  assert.match(r.json.error, /enough books/);
});

test('only POST', async () => {
  assert.equal((await call(pair)).status, 405);
  assert.equal((await call(deliver)).status, 405);
});
