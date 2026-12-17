// Local stand-in for Vercel: serves public/, runs api/*.js, applies vercel.json's
// e-reader redirect and /r rewrite. Books are kept in .data/ instead of Vercel Blob.
// Run: npm run dev   (then open http://localhost:3000)
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const PORT = Number(process.env.PORT) || 3000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  req.query = Object.fromEntries(url.searchParams);
  let p = url.pathname;
  try {
    if (p.startsWith('/api/')) {
      const mod = await import(pathToFileURL(path.join(root, 'api', p.slice(5).replace(/[^a-z-]/g, '') + '.js')).href);
      return await mod.default(req, res);
    }
    if (p === '/' && /Kobo|Kindle|Tolino|PocketBook/i.test(req.headers['user-agent'] || '') && !/Silk/.test(req.headers['user-agent'])) {
      res.writeHead(307, { Location: '/r' }); return res.end();
    }
    if (p === '/r') p = '/reader';
    if (p === '/') p = '/index';
    let file = path.join(root, 'public', path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!path.extname(file)) file += '.html';
    const buf = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ERR_MODULE_NOT_FOUND') { res.writeHead(404); return res.end('Not found'); }
    console.error(e); res.writeHead(500); res.end('Error');
  }
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
