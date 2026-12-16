# PDF to Kobo

Turn PDFs into ebooks that wrap to a Kobo's screen, so you don't get long lines of tiny text.

PDFs keep their printed page layout, so on an e-reader you get long lines of tiny text. This tool rebuilds the text as a real EPUB: paragraphs, headings and chapters that reflow to any screen and font size.

Everything runs in your browser. Your PDFs are never uploaded.

## Features

- **Paragraphs and headings.** Rebuilt from the PDF's text positions. Chapters come from detected headings, and the book gets a table of contents.
- **Clean-up:**
  - removes repeated page headers and page numbers
  - rejoins words split across lines
  - keeps reference lists with hanging indents intact
- **Picture pages.** Scanned pages and full-page figures are kept as images.
- **Cover.** Made from page 1.
- **Two output formats:**
  - **EPUB:** works on any e-reader.
  - **Kobo EPUB (`.kepub.epub`):** opens in Kobo's own reader, which gives faster page turns and reading stats.
- **One-screen design.** You drop a PDF onto a drawn e-reader, and the converted book appears on its screen. You can turn pages, change the text size, and compare it with the original. Options sit behind a single link.

The generated books pass [EPUBCheck](https://github.com/w3c/epubcheck) 5.1.0 with no errors.

## Use it

Open `index.html` in a browser, drop in PDFs, and download the ebooks.

> **Note:** the Download button uses the Claude artifact `downloads` capability. If you serve the page anywhere else, swap that call in `index.html` for a normal `<a download>` link with a blob URL.

## Getting a book onto your Kobo

1. Plug the Kobo into your computer with USB and tap **Connect**.
2. Drag the `.epub` or `.kepub.epub` file onto the `KOBOeReader` drive.
3. Eject. The book appears in **My Books**.

## Limits

- Tables, equations and code listings come through as plain text.
- Scanned PDFs have no text layer, so their pages stay as pictures and don't reflow.
- Bold run-in subheadings (headings the same size as body text) aren't detected.

## How it works

1. **Extract text.** [pdf.js](https://mozilla.github.io/pdf.js/) reads the text and the position of every piece of text on each page.
2. **Find lines and paragraphs.** Text pieces are grouped into lines by their baseline. The most common font size counts as body text, and larger text counts as headings. New paragraphs are found from four clues:
   - extra space between lines
   - first-line indents
   - short last lines
   - hanging-indent patterns, as in reference lists
3. **Remove repeated page furniture.** Text in the top and bottom margins that repeats across pages is removed.
4. **Package the book.** [JSZip](https://stuk.github.io/jszip/) packages the result as EPUB 3, with an EPUB 2 table-of-contents file (`toc.ncx`) for older readers. The Kobo EPUB format additionally wraps each sentence in a `koboSpan`, the marker Kobo's reader uses to track position.

## Files

- `index.html`: the whole app, one self-contained page.
- `HANDOFF.md`: the design spec the current interface is built from.
