// Deployed on Vercel but no Blob store connected: the page must offer Download, not a Send that fails.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { call } from './helpers.js';

delete process.env.BLOB_READ_WRITE_TOKEN;
process.env.VERCEL = '1';
let config, localUpload;
before(async () => {
  config = (await import('../api/config.js')).default;
  localUpload = (await import('../api/local-upload.js')).default;
});

test('config answers 404, so the page shows Download only', async () => {
  const r = await call(config);
  assert.equal(r.status, 404);
});

test('the local upload is refused instead of writing to a read-only disk', async () => {
  const r = await call(localUpload, { method: 'POST', query: { format: 'kepub', name: 'a.kepub.epub' } });
  assert.equal(r.status, 404);
});
