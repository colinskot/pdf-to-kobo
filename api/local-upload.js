// Local development only: stands in for the direct upload to Vercel Blob.
// Refused on Vercel, whose disk is read-only.
import { useBlob, saveLocalFile } from '../lib/store.js';
import { json, safeName, FORMATS } from '../lib/http.js';
export default async function handler(req, res) {
  if (useBlob || process.env.VERCEL || req.method !== 'POST') return json(res, 404, { error: 'Not available' });
  const format = String(req.query.format || '');
  if (!FORMATS[format]) return json(res, 400, { error: 'Bad format' });
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const rel = await saveLocalFile(safeName(req.query.name, format), Buffer.concat(chunks));
  json(res, 200, { url: `/api/file?p=${encodeURIComponent(rel)}&f=${format}` });
}
