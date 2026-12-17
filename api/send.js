// After the upload: remember the book for this network and give it a code.
import { useBlob, blobHost, saveBook, networks } from '../lib/store.js';
import { json, readJSONBody, safeName, FORMATS } from '../lib/http.js';
// The link to store for an uploaded file, or null if it isn't one of ours.
export function fileUrl(raw) {
  if (!useBlob) return /^\/api\/file\?p=files%2F[a-z0-9]+%2F[A-Za-z0-9._-]+&f=(kepub|epub|mobi)$/.test(String(raw)) ? String(raw) : null;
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
  if (!FORMATS[b.format]) return json(res, 400, { error: 'Bad format' });
  const url = fileUrl(b.url);
  if (!url) return json(res, 400, { error: 'Bad file URL' });
  try {
    const rec = await saveBook({
      title: String(b.title || '').slice(0, 200), name: safeName(b.name, b.format),
      format: b.format, size: Number(b.size) || 0, url,
    }, networks(req, b.ip4proof));
    json(res, 200, { code: rec.code });
  } catch {
    json(res, 500, { error: 'Could not save the book. Try again.' });
  }
}
