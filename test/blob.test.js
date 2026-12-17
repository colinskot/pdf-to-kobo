// Checks that need a Blob token. None of them reach Vercel: each request is refused first.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { call } from './helpers.js';

process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_AbCdEf123_notarealsecret';
let store, send;
before(async () => {
  store = await import('../lib/store.js');
  send = (await import('../api/send.js')).default;
});

test('the store host comes from the token', () => {
  assert.equal(store.blobHost, 'abcdef123.public.blob.vercel-storage.com');
});

test('send only accepts files in this site\'s own store', async () => {
  const good = 'https://abcdef123.public.blob.vercel-storage.com/files/AAAAAAAAAAAAAAAA/';
  const bad = [
    'https://someoneelse.public.blob.vercel-storage.com/files/AAAAAAAAAAAAAAAA/book.epub', // another store
    'https://abcdef123.public.blob.vercel-storage.com.evil.com/files/AAAAAAAAAAAAAAAA/book.epub',
    'http://abcdef123.public.blob.vercel-storage.com/files/AAAAAAAAAAAAAAAA/book.epub',      // not https
    'https://abcdef123.public.blob.vercel-storage.com:8443/files/AAAAAAAAAAAAAAAA/book.epub', // odd port
    'https://abcdef123.public.blob.vercel-storage.com/codes/x.json',                          // not a book
    'https://abcdef123.public.blob.vercel-storage.com/files/short/book.epub',                 // not an upload path
    good + 'book.exe',
    'not a url',
  ];
  for (const url of bad) {
    const r = await call(send, { method: 'POST', body: { url, format: 'epub' } });
    assert.equal(r.status, 400, url);
    assert.equal(r.json.error, 'Bad file URL', url);
  }
});

test('a good link is kept, minus any query or fragment', async () => {
  const { fileUrl } = await import('../api/send.js');
  const base = 'https://abcdef123.public.blob.vercel-storage.com/files/AAAAAAAAAAAAAAAA/book.kepub.epub';
  assert.equal(fileUrl(base), base + '?download=1');
  assert.equal(fileUrl(base + '?x=1#<b>hi</b>'), base + '?download=1');
  assert.equal(fileUrl('https://ABCDEF123.public.blob.vercel-storage.com/files/AAAAAAAAAAAAAAAA/book.kepub.epub'), base + '?download=1');
});

test('a batch with one file from another store is refused', async () => {
  const ok = 'https://abcdef123.public.blob.vercel-storage.com/files/AAAAAAAAAAAAAAAA/book.epub';
  const evil = 'https://someoneelse.public.blob.vercel-storage.com/files/AAAAAAAAAAAAAAAA/book.epub';
  const r = await call(send, { method: 'POST', body: { books: [{ url: ok, format: 'epub' }, { url: evil, format: 'epub' }] } });
  assert.equal(r.status, 400);
});

test('uploads are capped at 50 MB', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../api/upload.js', import.meta.url), 'utf8'));
  assert.match(src, /maximumSizeInBytes:\s*50 \* 1024 \* 1024/);
});
