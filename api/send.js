// After the upload: remember the books for this network and give them one code.
// Body: { books: [{ url, name, format, size, title }], ip4proof }, or one book's fields at the top level.
import { useBlob, blobHost, saveBooks, networks, MAX_BATCH } from '../lib/store.js';
import { json, readJSONBody, safeName, FORMATS } from '../lib/http.js';

// The link to store for an uploaded file, or null if it isn't one of ours.
export function fileUrl(raw, format) {
  if (!useBlob) {
    const m = /^\/api\/file\?p=files%2F[a-z0-9]+%2F[A-Za-z0-9._-]+&f=(kepub|epub|mobi)$/.exec(String(raw));
    return m && m[1] === format ? String(raw) : null;
  }
  let u;
  try { u = new URL(String(raw)); } catch { return null; }
  // Only files uploaded to this site's own store, in the shape /api/upload allows.
  if (u.protocol !== 'https:' || u.hostname !== blobHost || u.port || u.username || u.password ||
    !/^\/files\/[A-Za-z0-9]{16}\/[A-Za-z0-9._-]{1,120}\.(kepub\.epub|epub|mobi)$/.test(u.pathname)) return null;
  u.hash = '';
  u.search = '?download=1'; // served as an attachment, which e-reader browsers need
  return u.toString();
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Use POST' });
  let b;
  try { b = await readJSONBody(req); } catch { return json(res, 400, { error: 'Bad request' }); }
  const list = Array.isArray(b.books) ? b.books : [b];
  if (!list.length || list.length > MAX_BATCH) return json(res, 400, { error: `Send between 1 and ${MAX_BATCH} books at a time.` });
  const books = [];
  for (const x of list) {
    if (!x || !FORMATS[x.format]) return json(res, 400, { error: 'Bad format' });
    const url = fileUrl(x.url, x.format);
    if (!url) return json(res, 400, { error: 'Bad file URL' });
    books.push({ title: String(x.title || '').slice(0, 200), name: safeName(x.name, x.format), format: x.format, size: Number(x.size) || 0, url });
  }
  try {
    const { code } = await saveBooks(books, networks(req, b.ip4proof));
    json(res, 200, { code, count: books.length });
  } catch {
    json(res, 500, { error: 'Could not save the books. Try again.' });
  }
}
