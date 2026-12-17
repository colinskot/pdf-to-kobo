// Test harness: runs the real page in a real browser, the way visitors get it.
//
// - The app comes from dev/server.mjs (the local stand-in for Vercel), with its API and local storage.
// - pdf.js and JSZip come from a second origin that copies cdnjs's folder layout exactly
//   (/ajax/libs/pdf.js/3.11.174/pdf.min.js and so on), served from the pinned npm packages.
//   The page's cdnjs URLs are pointed at it, nothing else changes. A different folder layout
//   is what hid the worker-URL bug, so keep this layout identical to cdnjs.
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { promises as fs, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FIX = path.join(ROOT, 'test', 'fixtures');
const NM = path.join(ROOT, 'node_modules');
const CDNJS = 'https://cdnjs.cloudflare.com';
const version = (p) => JSON.parse(readFileSync(path.join(NM, p, 'package.json'), 'utf8')).version;
export const VERSIONS = { 'pdf.js': version('pdfjs-dist'), jszip: version('jszip') };

const freePort = () => new Promise((res, rej) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }).on('error', rej);
});

/** A copy of the two cdnjs folders the page uses. Anything else is a 404, as a wrong path would be. */
async function startCdn() {
  const files = {
    [`/ajax/libs/pdf.js/${VERSIONS['pdf.js']}/`]: path.join(NM, 'pdfjs-dist', 'build'),
    [`/ajax/libs/jszip/${VERSIONS.jszip}/`]: path.join(NM, 'jszip', 'dist'),
  };
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    requests.push(p);
    const dir = Object.keys(files).find((d) => p.startsWith(d));
    const name = dir && p.slice(dir.length);
    if (dir && /^[\w.-]+\.js$/.test(name)) {
      try {
        const body = await fs.readFile(path.join(files[dir], name));
        res.writeHead(200, { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' });
        return res.end(body);
      } catch {}
    }
    res.writeHead(404, { 'Access-Control-Allow-Origin': '*' });
    res.end('Not found');
  });
  const port = await freePort();
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { origin: `http://127.0.0.1:${port}`, requests, close: () => new Promise((r) => server.close(r)) };
}

/** dev/server.mjs, with its books kept in a throwaway folder. */
async function startApp() {
  const port = await freePort();
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'pdf-to-kobo-test-'));
  const env = { ...process.env, PORT: String(port) };
  delete env.BLOB_READ_WRITE_TOKEN; // never touch real storage from tests
  const child = spawn(process.execPath, [path.join(ROOT, 'dev', 'server.mjs')], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stderr.on('data', (d) => { log += d; });
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('dev server did not start\n' + log)), 15000);
    child.stdout.on('data', (d) => { if (String(d).includes(`:${port}`)) { clearTimeout(t); res(); } });
    child.on('exit', (c) => rej(new Error(`dev server exited (${c})\n${log}`)));
  });
  return { origin: `http://localhost:${port}`, close: () => { child.kill(); return fs.rm(cwd, { recursive: true, force: true }); } };
}

export async function startAll() {
  const [cdn, app] = await Promise.all([startCdn(), startApp()]);
  // The page and the cdnjs copy are both on this machine; Chromium would block that as "local network
  // access", which can't happen with the real public cdnjs. Only that check is switched off.
  const args = ['--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults'];
  const browser = await chromium.launch({ args, ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) });
  return { cdn, app, browser, close: async () => { await browser.close(); await app.close(); await cdn.close(); } };
}

/**
 * A fresh page (own storage) on the app, or on the built artifact (opts.artifact).
 * opts.init runs before the page's scripts; opts.engine edits engine.js on the way in (to inject faults).
 */
export async function newPage(env, opts = {}) {
  const ctx = await env.browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  if (opts.init) await page.addInitScript(opts.init);
  const swap = (s) => s.replaceAll(CDNJS, env.cdn.origin);
  await ctx.route('**/*', (route) => handle(route).catch(() => {})); // a page closed mid-request: nothing to answer
  async function handle(route) {
    const url = new URL(route.request().url());
    if (url.origin === env.app.origin) {
      if (opts.artifact && (url.pathname === '/' || url.pathname === '/artifact')) {
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: swap(await fs.readFile(path.join(ROOT, 'dist', 'artifact.html'), 'utf8')) });
      }
      const res = await route.fetch();
      const type = res.headers()['content-type'] || '';
      if (/html|javascript/.test(type)) {
        let body = swap(await res.text());
        if (opts.engine && url.pathname === '/engine.js') body = opts.engine(body);
        return route.fulfill({ response: res, body });
      }
      return route.fulfill({ response: res });
    }
    if (url.origin === env.cdn.origin) return route.continue();
    return route.abort(); // fonts, ipify and anything else outside: the tests don't depend on them
  }
  await page.goto(env.app.origin + (opts.artifact ? '/artifact' : '/'));
  await page.waitForFunction(() => window.Engine && window.pdfjsLib && window.JSZip);
  return page;
}

export const fixture = (name) => path.join(FIX, name);

/** Picks files the way the file chooser does, and waits for the screen to settle. */
export async function addPdfs(page, ...names) {
  await page.setInputFiles('#pick', names.map(fixture));
  return settle(page);
}

/** Waits until the device shows the book or an error; returns what is on screen. */
export async function settle(page, timeout = 60000) {
  await page.waitForFunction(() => !document.getElementById('err').hidden || !document.getElementById('book').hidden, null, { timeout });
  return page.evaluate(() => ({
    state: document.getElementById('err').hidden ? 'book' : 'err',
    title: document.getElementById('errh').textContent,
    text: document.getElementById('errt').textContent,
    preview: document.getElementById('flow').textContent,
  }));
}

/** Picks a device on the carousel: kobo, kindle or other. */
export async function chooseDevice(page, dev) {
  await page.click(`.pill[data-dev="${dev}"]`);
  await page.waitForFunction((d) => document.querySelector(`.pill[data-dev="${d}"]`).getAttribute('aria-pressed') === 'true', dev);
}

/** Downloads the open book with the page's own button; returns { name, buf }. */
export async function download(page) {
  const btn = await page.isVisible('#dl') ? '#dl' : '#send';
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click(btn)]);
  const file = await dl.path();
  return { name: dl.suggestedFilename(), buf: await fs.readFile(file) };
}
