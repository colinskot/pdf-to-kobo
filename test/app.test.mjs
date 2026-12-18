// End-to-end tests: the real page, in Chromium, converting real PDFs.
// Run: npm test   (the first time: npx playwright install chromium)
import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import JSZip from 'jszip';
import { startAll, newPage, addPdfs, settle, chooseDevice, download, fixture, ROOT, VERSIONS } from './harness.mjs';

let env;
before(async () => { env = await startAll(); });
after(async () => { await env?.close(); });

const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

async function readEpub(buf) {
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files);
  const read = (n) => zip.file(n).async('string');
  const opf = await read('OEBPS/content.opf');
  const chapters = names.filter((n) => /^OEBPS\/c\d+\.xhtml$/.test(n)).sort((a, b) => parseInt(a.slice(7)) - parseInt(b.slice(7)));
  const bodies = await Promise.all(chapters.map(read));
  return { zip, names, opf, chapters, bodies, nav: await read('OEBPS/nav.xhtml'), all: text(bodies.join(' ')) };
}

describe('loading pdf.js', () => {
  test('the page loads the pdf.js and JSZip versions the tests copy', () => {
    // The tests serve the npm packages in place of cdnjs, so they must be the same versions.
    const html = readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    const used = [...html.matchAll(/cdnjs\.cloudflare\.com\/ajax\/libs\/([\w.-]+)\/([\d.]+)\//g)].map((m) => [m[1], m[2]]);
    assert.ok(used.length >= 2, 'expected pdf.js and JSZip from cdnjs');
    for (const [lib, v] of used) assert.equal(v, VERSIONS[lib], `${lib} is ${v} in index.html but ${VERSIONS[lib]} in package.json`);
  });

  test('the worker URL is the file next to pdf.js, even inside a folder named pdf.js', async () => {
    // Regression: the worker URL was made by replacing the first "pdf.js" in the script URL,
    // which on cdnjs is the folder, so every PDF failed with "Setting up fake worker failed".
    const page = await newPage(env);
    const got = await page.evaluate(() => [
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.js',
      'https://example.com/pdf.js/v1/pdf.min.js?x=pdf.js',
      'https://example.com/jszip.min.js',
    ].map(Engine.workerUrl));
    assert.deepEqual(got, [
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
      'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.js',
      'https://example.com/pdf.js/v1/pdf.worker.min.js',
      null,
    ]);
    await page.context().close();
  });

  test('a PDF is read on a worker loaded from cdnjs', async () => {
    const page = await newPage(env);
    const r = await addPdfs(page, 'normal.pdf');
    assert.equal(r.state, 'book', `${r.title}: ${r.text}`);
    assert.ok(env.cdn.requests.includes(`/ajax/libs/pdf.js/${VERSIONS['pdf.js']}/pdf.worker.min.js`), 'worker was not loaded from the pdf.js folder');
    assert.ok(!env.cdn.requests.some((p) => p.includes('pdf.worker.js/')), 'worker URL went into a wrong folder');
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
});

describe('converting', () => {
  test('a book becomes a Kobo EPUB with its title, cover, chapters and text', async () => {
    const page = await newPage(env);
    const r = await addPdfs(page, 'book.pdf');
    assert.equal(r.state, 'book', `${r.title}: ${r.text}`);
    assert.match(r.preview, /Chapter 1/);

    const { name, buf } = await download(page);
    assert.equal(name, 'The Test Book.kepub.epub');
    const b = await readEpub(buf);
    // an EPUB's first entry is an uncompressed "mimetype" file
    assert.equal(buf.subarray(30, 38).toString(), 'mimetype');
    assert.equal(await b.zip.file('mimetype').async('string'), 'application/epub+zip');
    assert.match(b.opf, /<dc:title>The Test Book<\/dc:title>/);
    assert.match(b.opf, /<dc:creator>A\. Tester<\/dc:creator>/);
    assert.ok(b.names.includes('OEBPS/img/cover.jpg'), 'cover picture missing');
    // one chapter per heading, listed in the table of contents
    assert.equal(b.chapters.length, 6);
    for (let i = 1; i <= 6; i++) assert.match(b.nav, new RegExp(`>Chapter ${i}<`));
    // Kobo EPUB: text wrapped in koboSpans
    assert.match(b.bodies[0], /class="koboSpan" id="kobo\.1\.1"/);
    // running headers and page numbers are left out of the text
    assert.ok(!/THE TEST BOOK/.test(b.all), 'running header left in the text');
    assert.ok(!/ \d{1,2} (?=[A-Z])/.test(b.all.replace(/Chapter \d/g, '')), 'a page number was left in the text');
    // paragraphs are joined across lines and pages, not one paragraph per line
    const paras = b.bodies.join('').match(/<p>/g).length;
    assert.ok(paras >= 6 * 14 * 0.8 && paras <= 6 * 14 * 1.3, `expected about ${6 * 14} paragraphs, got ${paras}`);
    await page.context().close();
  });

  test('a title page in big type does not hide the chapters', async () => {
    // Regression: the title page's two lines were the only text in the biggest type, so the book
    // was split there and nowhere else, and the chapters, a size smaller, were lost.
    const page = await newPage(env);
    const r = await addPdfs(page, 'titled.pdf');
    assert.equal(r.state, 'book', `${r.title}: ${r.text}`);
    const b = await readEpub((await download(page)).buf);
    assert.equal(b.chapters.length, 5);
    // "Chapter I" and the title under it make one chapter, not an empty one and a nameless one
    for (const t of ['Chapter I: A LONG WAY OFF', 'Chapter II: THE BRIDGE', 'Chapter III: RAIN AT NIGHT', 'Chapter IV: HOME AGAIN'])
      assert.ok(b.nav.includes(`>${t}<`), `${t} missing from the contents: ${text(b.nav)}`);
    await page.context().close();
  });

  test("the PDF's bookmarks make the chapters, even where the type gives no hint", async () => {
    // Chapter titles in the text's own size, two chapters on one page, bookmarks nested under the book's title.
    const page = await newPage(env);
    const r = await addPdfs(page, 'bookmarked.pdf');
    assert.equal(r.state, 'book', `${r.title}: ${r.text}`);
    const b = await readEpub((await download(page)).buf);
    const toc = [...b.nav.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);
    assert.deepEqual(toc, ['Notes From The Coast', 'The Harbour', 'Gulls', 'A Short One', 'The Lighthouse']);
    // each chapter starts at its own title, also the two that share a page
    // and holds no other chapter's title, so none ran into the next
    for (const [i, t] of toc.slice(1).entries()) {
      const body = text(b.bodies[i + 1]);
      assert.match(body, new RegExp(`^\\s*${t}\\b`));
      for (const other of toc.slice(1)) if (other !== t) assert.ok(!body.includes(other), `${other} is inside ${t}`);
    }
    await page.context().close();
  });

  test('"CHAPTER ONE" on a line of its own starts a chapter, without bookmarks or bigger type', async () => {
    const page = await newPage(env);
    const r = await addPdfs(page, 'plainheads.pdf');
    assert.equal(r.state, 'book', `${r.title}: ${r.text}`);
    const b = await readEpub((await download(page)).buf);
    const toc = [...b.nav.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((m) => m[1]);
    assert.deepEqual(toc, ['CHAPTER ONE', 'CHAPTER TWO', 'CHAPTER THREE']);
    // a line of text that only starts with "Chapter two of" stays in its paragraph
    assert.match(b.all, /Chapter two of the old record says/);
    await page.context().close();
  });

  test('other e-readers get a plain EPUB', async () => {
    const page = await newPage(env);
    await chooseDevice(page, 'other');
    await addPdfs(page, 'book.pdf');
    const { name, buf } = await download(page);
    assert.equal(name, 'The Test Book.epub');
    const b = await readEpub(buf);
    assert.ok(!/koboSpan/.test(b.bodies.join('')));
    assert.match(b.all, /Chapter 3/);
    await page.context().close();
  });

  test('a Kindle gets a MOBI with the title and text', async () => {
    const page = await newPage(env);
    await chooseDevice(page, 'kindle');
    await addPdfs(page, 'book.pdf');
    const { name, buf } = await download(page);
    assert.equal(name, 'The Test Book.mobi');
    assert.equal(buf.subarray(60, 68).toString(), 'BOOKMOBI');
    assert.ok(buf.includes(Buffer.from('MOBI')) && buf.includes(Buffer.from('EXTH')));
    assert.ok(buf.includes(Buffer.from('The Test Book')));
    await page.context().close();
  });

  for (const f of ['tall.pdf', 'wide.pdf', 'owner-password.pdf']) {
    test(`${f} converts`, async () => {
      const page = await newPage(env);
      const r = await addPdfs(page, f);
      assert.equal(r.state, 'book', `${r.title}: ${r.text}`);
      assert.ok(r.preview.length > 200, 'preview is empty');
      await page.context().close();
    });
  }
});

describe('PDFs that can\'t be converted say why', () => {
  const cases = {
    'password.pdf': /This PDF has a password/,
    'damaged.pdf': /This file isn’t a readable PDF/,
    'not-a-pdf.pdf': /This file isn’t a readable PDF/,
    'scanned.pdf': /This PDF is scanned/,
  };
  for (const [f, msg] of Object.entries(cases)) {
    test(f, async () => {
      const page = await newPage(env);
      const r = await addPdfs(page, f);
      assert.equal(r.state, 'err');
      assert.match(r.title, msg);
      await page.context().close();
    });
  }
});

describe('one failure doesn\'t sink the book', () => {
  test('page pictures the browser can\'t export are left out', async () => {
    // Safari's toBlob gives null when canvas memory runs out
    const page = await newPage(env, { init: () => { HTMLCanvasElement.prototype.toBlob = function (cb) { setTimeout(() => cb(null)); }; } });
    const r = await addPdfs(page, 'book.pdf');
    assert.equal(r.state, 'book', `${r.title}: ${r.text}`);
    const b = await readEpub((await download(page)).buf);
    assert.ok(!b.names.includes('OEBPS/img/cover.jpg'));
    assert.equal(b.chapters.length, 6);
    await page.context().close();
  });

  test('a page whose text can\'t be read is skipped', async () => {
    const marker = 'const tc=await pg.getTextContent();';
    const page = await newPage(env, {
      engine: (js) => {
        assert.ok(js.includes(marker), 'engine.js changed: update this test');
        return js.replace(marker, "if(i===5)throw new Error('injected');" + marker);
      },
    });
    const r = await addPdfs(page, 'book.pdf');
    assert.equal(r.state, 'book', `${r.title}: ${r.text}`);
    await page.context().close();
  });

  test('when no page can be read, the error says why', async () => {
    const marker = 'const tc=await pg.getTextContent();';
    const page = await newPage(env, { engine: (js) => js.replace(marker, "throw new Error('injected failure');" + marker) });
    const r = await addPdfs(page, 'normal.pdf');
    assert.equal(r.state, 'err');
    assert.match(r.text, /injected failure/);
    await page.context().close();
  });
});

describe('Your PDFs', () => {
  test('several PDFs are listed, ticked, and kept after a reload', async () => {
    const page = await newPage(env);
    await addPdfs(page, 'normal.pdf', 'book.pdf');
    const rows = () => page.$$eval('#libl [data-id]', (li) => li.map((x) => ({ name: x.querySelector('b').textContent, ticked: x.querySelector('input').checked })));
    const first = await rows();
    assert.equal(first.length, 2);
    assert.ok(first.every((x) => x.ticked), 'a batch should arrive ticked');
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('#libl [data-id]').length === 2);
    assert.deepEqual((await rows()).map((x) => x.name).sort(), first.map((x) => x.name).sort());
    // a saved PDF opens again from the list
    await page.click('#libl [data-id]:nth-child(2) .open');
    assert.equal((await settle(page)).state, 'book');
    // removing takes two taps: one tap only asks, and goes back after a few seconds or a tap elsewhere
    const rm = '#libl [data-id]:nth-child(1) .rm';
    await page.click(rm);
    assert.equal((await rows()).length, 2, 'one tap must not remove');
    assert.equal((await page.textContent(rm)).trim(), 'Remove');
    await page.click('#lib-h');
    assert.equal((await page.textContent(rm)).trim(), '', 'a tap elsewhere puts the × back');
    await page.click(rm);
    await page.waitForFunction((s) => !document.querySelector(s).classList.contains('sure'), rm, { timeout: 6000 });
    assert.equal((await rows()).length, 2, 'it gives up after a few seconds');
    await page.click(rm);
    await page.click(rm);
    assert.equal((await rows()).length, 1);
    await page.context().close();
  });

  test('ticked PDFs download together', async () => {
    const page = await newPage(env);
    await addPdfs(page, 'normal.pdf', 'book.pdf');
    const btn = await page.isVisible('#dlsel') ? '#dlsel' : '#sendsel';
    const names = [];
    page.on('download', (d) => names.push(d.suggestedFilename()));
    await page.click(btn);
    await page.waitForFunction(() => document.getElementById('live').textContent.startsWith('Downloaded') || document.getElementById('live').textContent === 'Nothing downloaded', null, { timeout: 60000 });
    assert.deepEqual(names.sort(), ['Plain Notes.kepub.epub', 'The Test Book.kepub.epub']);
    await page.context().close();
  });
});

describe('sending', () => {
  test('a book sent from the page reaches the e-reader by its code', async () => {
    const page = await newPage(env);
    await addPdfs(page, 'book.pdf');
    assert.equal(await page.getAttribute('#send', 'data-mode'), 'send');
    await page.click('#send');
    await page.waitForSelector('#sent:not([hidden])', { timeout: 60000 });
    const code = (await page.$$eval('#codebox b', (b) => b.map((x) => x.textContent).join(''))).trim();
    assert.match(code, /^[A-HJ-NP-Z2-9]{5}$/);
    const inbox = await (await fetch(`${env.app.origin}/api/inbox?code=${code}`)).json();
    assert.equal(inbox.books.length, 1);
    assert.equal(inbox.books[0].title, 'The Test Book');
    const file = Buffer.from(await (await fetch(env.app.origin + inbox.books[0].url)).arrayBuffer());
    assert.equal((await readEpub(file)).chapters.length, 6);
    // the e-reader page lists it
    const kobo = await env.browser.newPage({ userAgent: 'Mozilla/5.0 (Linux; U; Android 2.0; en-us;) AppleWebKit/538.1 (KHTML, like Gecko) Version/4.0 Mobile Safari/538.1 (Kobo Touch 0390/4.38.21908)' });
    await kobo.goto(`${env.app.origin}/r?code=${code}`);
    await kobo.waitForFunction(() => /The Test Book/.test(document.body.textContent), null, { timeout: 15000 });
    await kobo.close();
    await page.context().close();
  });
});

describe('sending to the code on the e-reader', () => {
  test('the phone types the Kobo\'s code and the book appears there to download', async () => {
    const page = await newPage(env);
    await addPdfs(page, 'book.pdf');
    await page.click('#send');
    await page.waitForSelector('#sent:not([hidden])', { timeout: 60000 });
    // the Kobo is on another network, so only the code can bring the book
    const ctx = await env.browser.newContext({ acceptDownloads: true, extraHTTPHeaders: { 'x-real-ip': '198.51.100.77' }, userAgent: 'Mozilla/5.0 (Linux; U; Android 2.0; en-us;) AppleWebKit/538.1 (KHTML, like Gecko) Version/4.0 Mobile Safari/538.1 (Kobo Touch 0390/4.38.21908)' });
    const kobo = await ctx.newPage();
    const errors = [];
    kobo.on('pageerror', (e) => errors.push(e.message));
    await kobo.goto(`${env.app.origin}/r`);
    await kobo.waitForFunction(() => /^[A-HJ-NP-Z2-9]{4}$/.test(document.getElementById('pcode').textContent), null, { timeout: 15000 });
    const pair = await kobo.textContent('#pcode');
    assert.equal(await kobo.$$eval('#list .book', (b) => b.length), 0);
    // a wrong code says so, and nothing arrives
    await page.fill('#pairin', 'ZZZZ');
    await page.click('#pairgo');
    await page.waitForSelector('#pairerr:not([hidden])');
    assert.match(await page.textContent('#pairerr'), /isn’t showing on any e-reader/);
    // the right one, typed in lowercase
    await page.fill('#pairin', pair.toLowerCase());
    await page.click('#pairgo');
    await page.waitForSelector('#pairok:not([hidden])');
    assert.equal(await page.textContent('#pairok'), 'Sent. It’s on your Kobo now.');
    await kobo.waitForFunction(() => /The Test Book/.test(document.getElementById('list').textContent), null, { timeout: 15000 });
    assert.equal(await kobo.textContent('#sub'), 'Your book is here.');
    const [dl] = await Promise.all([kobo.waitForEvent('download'), kobo.click('#list a.dl')]);
    assert.match(dl.suggestedFilename(), /\.kepub\.epub$/);
    assert.equal((await readEpub(readFileSync(await dl.path()))).chapters.length, 6);
    // still there after a reload: the page keeps its mailbox's secret
    await kobo.reload();
    await kobo.waitForFunction(() => /The Test Book/.test(document.getElementById('list').textContent), null, { timeout: 15000 });
    assert.deepEqual(errors, []);
    assert.deepEqual(page.errors, []);
    await ctx.close();
    await page.context().close();
  });
});

describe('the claude.ai artifact', () => {
  before(() => { execFileSync(process.execPath, [path.join(ROOT, 'dev', 'build-artifact.mjs')], { cwd: ROOT }); });

  test('converts and saves through the downloads capability', async () => {
    const page = await newPage(env, {
      artifact: true,
      init: () => {
        window.__saved = [];
        window.claude = { use: async (cap) => cap === 'downloads' ? { save: async ({ filename, data }) => { window.__saved.push({ filename, size: data.size }); } } : null };
      },
    });
    const r = await addPdfs(page, 'book.pdf');
    assert.equal(r.state, 'book', `${r.title}: ${r.text}`);
    await page.click('#send');
    await page.waitForFunction(() => window.__saved.length === 1, null, { timeout: 60000 });
    const [saved] = await page.evaluate(() => window.__saved);
    assert.equal(saved.filename, 'The Test Book.kepub.epub');
    assert.ok(saved.size > 10000);
    await page.context().close();
  });
});
