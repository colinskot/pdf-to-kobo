# PDF to e-reader

Turn a PDF into a real ebook for your **Kobo** or **Kindle**, then get it onto the e-reader without cables or email.

PDFs keep their printed page layout, so on an e-reader you get long lines of tiny text. This rebuilds the text as paragraphs, headings and chapters that wrap to the screen at any font size.

## How it works for you

1. On your phone or computer, open the site and drop one or more PDFs on the drawn e-reader. Swipe (or tap **Kobo** / **Kindle**) to pick your device.
2. Tap **Send to Kobo** (or **Send to Kindle**).
3. On the e-reader, open its web browser and go to the same site. Your book is listed. Tap **Download**.
   - **Kobo:** More → Beta features → Web browser. The book lands in My Books.
   - **Kindle:** ⋮ → Web Browser. The book lands in your Library.

**Several at once:** drop or pick several PDFs and they're all ticked under **Your PDFs**. Tap **Send 3 books to Kobo**: they're converted one after another and share one code. On the e-reader each has its own **Download** button, and the ones already downloaded are marked.

**Your PDFs:** every PDF you add is kept in that browser (the last 30), with when it was sent and to which device. Tap one to open it again, or tick a few to send them again. Nothing about this list leaves the device.

There is no account. The e-reader shows the books sent from the **same Wi-Fi** in the last hour. If the phone and e-reader are on different networks (say the phone is on cellular), use a code:

- **Easiest:** the e-reader's page shows a 4-character code. After you tap Send, type it on your phone under **Or type the code shown on your Kobo**, and the book appears on the e-reader. That code lasts 10 minutes, so keep the page open.
- **Send now, download later:** every send also gets a 5-character code you can type on the e-reader instead. It works for an hour.

## What it makes

| Device | File |
| --- | --- |
| Kobo | Kobo EPUB (`.kepub.epub`): Kobo's own reader, faster page turns, reading stats |
| Kindle | MOBI: the one book format the Kindle browser will download |
| Other | EPUB |

Visible option: paragraph style (indented or spaced). Under **More options**: title, author, and switches for removing page numbers, headers and footers, joining words split across lines, keeping picture-only pages, and using page 1 as the cover.

Checked so far: the EPUBs pass [EPUBCheck](https://github.com/w3c/epubcheck) 5.1.0 with no errors. The MOBI files unpack cleanly in KindleUnpack, which reads their title, author, cover and table of contents. The site and download pages were tested in a desktop browser pretending to be a Kobo and a Kindle, but **not yet on real devices**.

## Privacy

- The PDF is converted in your browser and never uploaded. Only the finished ebook is sent, and only when you tap Send.
- The **Your PDFs** list and the PDFs in it are stored in the browser (IndexedDB) on that device only. Remove one with ×, or clear the site's data to remove them all.
- Sent books are stored in Vercel Blob and delete themselves after a day. They appear on e-readers on your network for an hour.
- Networks are matched by a keyed hash of the public IP address. The IP itself is not stored.
- An e-reader sees only books sent from its own public IP address. On shared networks (a café, a campus, some mobile carriers) that can include other people's books, and they can see yours.
- Anyone who knows a book's link or 5-character code can download it until it's deleted. Don't send anything private.
- The 4-character code on the e-reader only says where to deliver. Reading what was delivered takes a long secret that stays in that e-reader's browser, so guessing the code can't reveal anyone's books. At worst, someone could drop a book on an e-reader while its code is showing.

## Host it on Vercel (free)

1. Import this repo at [vercel.com/new](https://vercel.com/new). There is no build step, and the defaults work.
2. In the project, open **Storage → Create → Blob** and connect the store to the project. This sets `BLOB_READ_WRITE_TOKEN`.
3. Optional: add a `NETWORK_SALT` environment variable with any long random text. Without it, the Blob token is used as the secret.
4. Redeploy. Use a short domain if you can, because you'll type it on the e-reader.
5. Protect your bill. Under **Firewall → Rules**, add a rate limit rule for requests whose path starts with `/api/`, for example 60 requests per minute per IP, then Too Many Requests (429). Don't go much lower: a Kobo waiting on its code checks every 5 seconds, and a phone on the same Wi-Fi shares its IP. Rate limiting is available on all plans. Also set a spend limit or usage alerts under **Settings → Billing**. Without these, anyone can run up storage operations by calling the API in a loop.
6. Optional, for phones on IPv6: if your phone reaches the site over IPv6 while the e-reader uses IPv4, they won't match by network, and you'll need the code. To fix that, add a subdomain of your site's domain (for example `v4.example.com`) to the project with **only an A record, no AAAA record**, then set `IPV4_HOST=v4.example.com` and redeploy. Both pages fetch `/api/whoami` from it, which signs the IPv4 address it sees. The server only trusts that signed proof, so nobody can claim someone else's address. It must be a subdomain of your own domain, not a `vercel.app` address, because only https pages on that domain may read the proof. Without `IPV4_HOST`, `/api/whoami` answers 404.

Without a Blob store the page still works as a converter with a **Download** button. It just can't send.

## Run it locally

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:3000. Locally, books are kept in a `.data/` folder instead of Vercel Blob. Any e-reader on the same Wi-Fi can open `http://<your computer's IP>:3000/r` to try the download step.

## Tests

```bash
npx playwright install chromium
```

```bash
npm test
```

GitHub Actions runs them on every pull request. `test/*.test.js` cover the API and storage. `test/app.test.mjs` opens the real page in Chromium and converts the PDFs in `test/fixtures/`. It checks the Kobo EPUB, EPUB and MOBI files that come out, the error messages, the Your PDFs list, sending by code, and the claude.ai artifact build. pdf.js and JSZip are served from a copy of cdnjs's exact folder layout, from the versions pinned in `package.json`, which must match the versions in `index.html` (a test checks this).

The fixture PDFs are generated by `test/fixtures/make.py`. Change and rerun that script rather than editing the PDFs.

## Limits

- Tables, equations and code listings come through as plain text.
- Scanned PDFs have no text to reflow, so the page tells you so.
- Bold run-in subheadings (the same size as body text) aren't detected.
- Older Kindles skip pictures over about 127 KB inside a MOBI, so pictures are shrunk to fit.

## How the conversion works

1. **Extract text.** [pdf.js](https://mozilla.github.io/pdf.js/) reads every piece of text and its position on the page.
2. **Find lines and paragraphs.** Text is grouped into lines by baseline. The most common font size counts as body text, and larger text counts as headings. New paragraphs come from extra line spacing, first-line indents, short last lines and hanging indents (as in reference lists).
3. **Remove page furniture.** Text in the top and bottom margins that repeats across pages is dropped, along with page numbers.
4. **Package.**
   - **EPUB 3:** built with [JSZip](https://stuk.github.io/jszip/), with a `toc.ncx` for older readers.
   - **Kobo EPUB:** also wraps each sentence in the `koboSpan` markers Kobo's reader uses.
   - **MOBI:** written by `buildMobi` in `public/engine.js` (MOBI 6, uncompressed, with a cover and a contents page).

## Files

- `public/index.html`: the site. Device carousel, preview on the drawn screen, and sending.
- `public/reader.html`: the page e-readers see at `/r`. It is plain ES5 for old e-reader browsers.
- `public/engine.js`: the PDF → EPUB / Kobo EPUB / MOBI converter. It runs in the browser.
- `public/vendor/blob-upload.js`: Vercel Blob's browser upload helper, bundled with `npm run build:vendor`.
- `api/`: small serverless functions. `send` and `inbox` record and list books, `upload` issues upload tokens, `whoami` signs the IPv4 address it sees.
  - `upload`: lets the browser upload straight to Blob.
  - `send`: records a sent book for its network and gives it a code.
  - `inbox`: lists books for the e-reader's network, or finds one by code.
  - `config`, plus `local-upload` and `file` for local runs.
- `lib/store.js`: storage (Vercel Blob, or `.data/` locally) and network matching.
- `test/`: end-to-end tests (`app.test.mjs`), the harness that serves the page and the cdnjs copy (`harness.mjs`), and the fixture PDFs.
- `dev/server.mjs`: a local stand-in for Vercel.
- `HANDOFF.md`: the design spec for the earlier one-screen converter.
- `public/fonts/`: [Inter](https://github.com/rsms/inter) and [Literata](https://github.com/googlefonts/literata), both under the SIL Open Font License, served from the site so nothing waits on another server.
