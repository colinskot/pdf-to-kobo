// Small helpers shared by the API routes.
export function deviceFromUA(ua = '') {
  if (/Kobo/i.test(ua)) return 'kobo';
  if (/Kindle/i.test(ua)) return 'kindle';
  if (/Tolino|PocketBook|eReader/i.test(ua)) return 'other';
  return null;
}
export function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}
export const DEVICES = ['kobo', 'kindle', 'other'];
export const FORMATS = { kepub: 'application/epub+zip', epub: 'application/epub+zip', mobi: 'application/x-mobipocket-ebook' };
export const EXT = { kepub: '.kepub.epub', epub: '.epub', mobi: '.mobi' };
// File names that every e-reader browser accepts. Kindle rejects anything unusual.
export function safeName(name, format) {
  const ext = EXT[format] || '.epub';
  let base = String(name || 'book').replace(/\.(kepub\.epub|epub|mobi)$/i, '');
  base = base.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^[_.]+|[_.]+$/g, '').slice(0, 80) || 'book';
  return base + ext;
}
export function origin(req) {
  const proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0];
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}`;
}
export async function readJSONBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
