// Local development only: serves files saved by local-upload.
import { useBlob, readLocalFile } from '../lib/store.js';
import { FORMATS } from '../lib/http.js';
export default async function handler(req, res) {
  const buf = useBlob ? null : await readLocalFile(String(req.query.p || ''));
  if (!buf) { res.statusCode = 404; return res.end('Not found'); }
  res.setHeader('Content-Type', FORMATS[req.query.f] || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${String(req.query.p).split('/').pop()}"`);
  res.setHeader('Content-Length', buf.length);
  res.end(buf);
}
