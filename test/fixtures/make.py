"""Builds the test PDFs in this folder. Run: python3 test/fixtures/make.py
Needs reportlab, pypdf and Pillow (pip install reportlab pypdf pillow).
The PDFs are committed, so the tests don't need Python."""
import io, os, random
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from pypdf import PdfWriter
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
out = lambda n: os.path.join(HERE, n)
random.seed(7)
WORDS = ('the river ran past the old mill where a small boat waited under willow '
         'branches and the wind carried voices from the hill toward the quiet town').split()

def sentence():
    w = [random.choice(WORDS) for _ in range(random.randint(8, 16))]
    return ' '.join(w).capitalize() + '.'

def paragraphs(n):
    return [' '.join(sentence() for _ in range(random.randint(3, 6))) for _ in range(n)]

def wrap(c, text, font, size, width):
    lines, line = [], ''
    for w in text.split():
        t = (line + ' ' + w).strip()
        if c.stringWidth(t, font, size) > width and line:
            lines.append(line); line = w
        else:
            line = t
    if line: lines.append(line)
    return lines

def picture(w, h, label):
    im = Image.new('RGB', (w, h), (205, 190, 160))
    d = ImageDraw.Draw(im)
    for i in range(0, w, 24): d.line([(i, 0), (i + h // 3, h)], fill=(120, 100, 70), width=6)
    d.rectangle([w // 8, h // 3, w * 7 // 8, h // 2], fill=(250, 246, 236))
    d.text((w // 6, h // 3 + 20), label, fill=(20, 20, 20))
    b = io.BytesIO(); im.save(b, 'JPEG', quality=60); b.seek(0)
    return ImageReader(b)

def book(name, chapters, paras, title='The Test Book', author='A. Tester'):
    """A novel the way calibre prints one: picture cover, chapter headings,
    a running header and a page number on every page, indented paragraphs."""
    W, H = 595, 842
    c = canvas.Canvas(out(name), pagesize=(W, H))
    c.setTitle(title); c.setAuthor(author); c.setCreator('calibre (test fixture)')
    c.drawImage(picture(400, 565, title), 0, 0, W, H); c.showPage()
    page = 2
    def footer():
        c.setFont('Times-Roman', 9)
        c.drawCentredString(W / 2, H - 40, title.upper())
        c.drawCentredString(W / 2, 40, str(page))
    for ch in range(1, chapters + 1):
        y = H - 140
        c.setFont('Times-Bold', 22); c.drawString(72, y, f'Chapter {ch}'); y -= 50
        for p in paragraphs(paras):
            for i, ln in enumerate(wrap(c, p, 'Times-Roman', 11, W - 162)):
                if y < 80:
                    footer(); c.showPage(); page += 1; y = H - 80
                c.setFont('Times-Roman', 11)
                c.drawString(72 + (18 if i == 0 else 0), y, ln); y -= 14.5
        footer(); c.showPage(); page += 1
    c.save()

def simple(name, size=(612, 792), pages=3, title='Plain Notes'):
    c = canvas.Canvas(out(name), pagesize=size); c.setTitle(title)
    for _ in range(pages):
        y = size[1] - 72
        for p in paragraphs(4):
            for ln in wrap(c, p, 'Helvetica', 11, min(size[0], 612) - 144):
                if y < 72: break
                c.setFont('Helvetica', 11); c.drawString(72, y, ln); y -= 14
            y -= 10
        c.showPage()
    c.save()

def scanned(name):
    c = canvas.Canvas(out(name), pagesize=(612, 792))
    for i in range(3):
        c.drawImage(picture(306, 396, f'scanned page {i + 1}'), 0, 0, 612, 792); c.showPage()
    c.save()

def titled(name, chapters, paras, title='The Long Road'):
    """The book that lost its chapters: a title page in the biggest type in the book, then
    each chapter headed by two lines a size smaller, "Chapter I" over its title."""
    W, H = 595, 842
    c = canvas.Canvas(out(name), pagesize=(W, H))
    c.setTitle(title); c.setAuthor('A. Tester')
    c.setFont('Times-Bold', 34); c.drawCentredString(W / 2, H - 260, title.upper())
    c.drawCentredString(W / 2, H - 420, 'BY A. TESTER')
    c.setFont('Times-Roman', 11); c.drawCentredString(W / 2, 120, 'Published by The Small Press'); c.showPage()
    names = ['A LONG WAY OFF', 'THE BRIDGE', 'RAIN AT NIGHT', 'HOME AGAIN']
    for ch in range(1, chapters + 1):
        y = H - 140
        c.setFont('Times-Roman', 16); c.drawString(72, y, 'Chapter ' + 'I' * ch if ch < 4 else 'Chapter IV'); y -= 60
        c.drawString(72, y, names[ch - 1]); y -= 50
        for p in paragraphs(paras):
            for i, ln in enumerate(wrap(c, p, 'Times-Roman', 11, W - 162)):
                if y < 80:
                    c.showPage(); y = H - 80
                c.setFont('Times-Roman', 11)
                c.drawString(72 + (18 if i == 0 else 0), y, ln); y -= 14.5
        c.showPage()
    c.save()

def bookmarked(name, title='Notes From The Coast'):
    """Chapters that only the PDF's bookmarks know: each title is set in the text's own size and says
    nothing like "Chapter", two chapters share a page, and the bookmarks sit under one entry for the book."""
    W, H = 595, 842
    c = canvas.Canvas(out(name), pagesize=(W, H))
    c.setTitle(title); c.setAuthor('A. Tester')
    c.setFont('Times-Roman', 11); c.drawString(72, H - 100, title + ', a short collection of pieces.')
    c.bookmarkPage('top'); c.addOutlineEntry(title, 'top', 0); c.showPage()
    names = ['The Harbour', 'Gulls', 'A Short One', 'The Lighthouse']
    y = None
    for n, (ch, paras) in enumerate(zip(names, [9, 9, 1, 9])):
        if y is None or y < 260:
            if y is not None: c.showPage()
            y = H - 100
        else:
            y -= 30
        c.setFont('Times-Roman', 11); c.drawString(72, y, ch)
        c.bookmarkPage(f'c{n}', fit='XYZ', top=y + 14); c.addOutlineEntry(ch, f'c{n}', 1)
        y -= 30
        for p in paragraphs(paras):
            for i, ln in enumerate(wrap(c, p, 'Times-Roman', 11, W - 162)):
                if y < 80:
                    c.showPage(); y = H - 100
                c.setFont('Times-Roman', 11)
                c.drawString(72 + (18 if i == 0 else 0), y, ln); y -= 14.5
    c.showPage(); c.save()

def plainheads(name, title='The Quiet Year'):
    """No bookmarks and no bigger type: each chapter opens a page with "CHAPTER ONE" on a line of its own,
    in the text's size. One paragraph has a line that starts "Chapter two of", which is not a heading."""
    W, H = 595, 842
    c = canvas.Canvas(out(name), pagesize=(W, H))
    c.setTitle(title)
    for n, word in enumerate(['ONE', 'TWO', 'THREE']):
        y = H - 120
        c.setFont('Times-Bold', 11); c.drawString(72, y, 'CHAPTER ' + word); y -= 40
        ps = paragraphs(8)
        if n == 1: ps.insert(2, 'Chapter two of the old record says the river ran high that spring and the town ' + ps[2])
        for p in ps:
            for i, ln in enumerate(wrap(c, p, 'Times-Roman', 11, W - 162)):
                if y < 80:
                    c.showPage(); y = H - 80
                c.setFont('Times-Roman', 11)
                c.drawString(72 + (18 if i == 0 else 0), y, ln); y -= 14.5
        c.showPage()
    c.save()

book('book.pdf', chapters=6, paras=14)
simple('normal.pdf')
simple('tall.pdf', size=(612, 16000), pages=1, title='Tall Page')
simple('wide.pdf', size=(30000, 400), pages=1, title='Wide Page')
scanned('scanned.pdf')
w = PdfWriter(clone_from=out('normal.pdf')); w.encrypt('secret'); w.write(out('password.pdf'))
w = PdfWriter(clone_from=out('normal.pdf')); w.encrypt('', 'owner-only'); w.write(out('owner-password.pdf'))
data = open(out('normal.pdf'), 'rb').read(); open(out('damaged.pdf'), 'wb').write(data[:len(data) // 2])
open(out('not-a-pdf.pdf'), 'wb').write(b'<!DOCTYPE html><html><body>Not a PDF</body></html>')
titled('titled.pdf', chapters=4, paras=8)
bookmarked('bookmarked.pdf')
plainheads('plainheads.pdf')
