# Handoff Spec: PDF to Kobo, simple edition

## Overview

**What it is.** A one-screen web tool. You drop in a PDF and get back an ebook that wraps to a Kobo's screen. The current version (`index.html`) works but asks for too much: a hero, a file list, a settings panel and a how-to section all compete for attention. This redesign keeps every capability and removes the visual noise.

**The idea in one line: the e-reader is the interface.** A single drawn Kobo sits in the middle of a quiet page. You drop the PDF onto its screen. The screen shows the conversion, then the finished book. One button underneath downloads it. Everything else is tucked away until someone asks for it.

**Who uses it.** One person with a Kobo and a PDF that's painful to read. They are probably on a laptop with the Kobo plugged in by USB. They convert one file, sometimes a handful. They don't want to make decisions; the defaults have to be right.

**Design principles**
1. **One thing to do at a time.** Each state has exactly one primary action.
2. **Show, don't explain.** The before/after on the device replaces paragraphs of copy.
3. **Calm like e-ink.** Paper tones, ink black, no gradients or glow, and motion that feels like a page refresh, not an app animation.
4. **Defaults over options.** Options exist, but behind one quiet link.

---

## Layout

A single centered column. Nothing sits side by side except inside the options sheet.

```
┌──────────────────────────────────────────────┐
│  PDF to Kobo                       How it works │  ← top bar, 64px
│                                              │
│        Long lines, tiny text? Fixed.         │  ← headline
│                                              │
│               ┌────────────┐                 │
│               │  ░░░░░░░░  │                 │
│               │  device    │                 │  ← Kobo, the drop target
│               │  screen    │                 │
│               └────────────┘                 │
│                                              │
│        [ Download for Kobo ]   Options       │  ← action row
│                                              │
│     ▢ ▢ ▢  shelf (only with 2+ files)        │
│                                              │
│   Files stay on your computer.               │  ← footer line
└──────────────────────────────────────────────┘
```

- **Content width:** `layout-max` (720px), centered, with `space-5` gutters.
- **Device width:** `device-w` = clamp(260px, 42vh × 0.75, 380px). The device sizes from the viewport **height** so device, headline and button all fit on one screen without scrolling at 1280×720 and above. This matters: the whole tool should be visible at once.
- **Vertical rhythm:** top bar → `space-7` → headline → `space-6` → device → `space-6` → action row → `space-7` → shelf → `space-8` → footer.
- There is no hero band and no second section. The how-to and limitations move into the "How it works" sheet.

---

## Design Tokens

### Color

The page takes e-ink's palette: warm-neutral paper, ink black, and one accent used only for the primary button and focus.

| Token | Light | Dark | Usage |
|---|---|---|---|
| `color-page` | #F4F3EF | #121212 | Page background |
| `color-paper` | #EBEAE4 | #E4E3DD | Device screen. **Same in both themes**, because a Kobo screen doesn't go dark. |
| `color-ink` | #1A1A1A | #EDEDEA | Main text on the page |
| `color-ink-on-paper` | #1A1A1A | #1A1A1A | Text inside the device screen |
| `color-muted` | #6B6A65 | #9A9993 | Secondary text, footer, captions |
| `color-hairline` | #DAD8D1 | #2A2A28 | Dividers, input borders, shelf outlines |
| `color-bezel` | #111111 | #1C1C1C | Device body |
| `color-bezel-edge` | #2C2C2C | #3A3A3A | 1px inner highlight on the bezel |
| `color-accent` | #1F3FD1 | #8FA6FF | Primary button fill (dark: button text is #0E1530), focus ring |
| `color-accent-press` | #1832A8 | #A9BBFF | Primary button when pressed |
| `color-success` | #1E7A48 | #5FCB8E | Inline "Saved" confirmation |
| `color-danger` | #A8261B | #FF8A7D | Inline error text |

**Why so few colors:** the device screen is the only "picture" on the page. Any color competing with it weakens the before/after effect.

### Typography

| Token | Value | Usage |
|---|---|---|
| `font-ui` | Inter, system-ui, sans-serif | All interface text |
| `font-book` | Literata (opsz 7–72), Georgia, serif | Everything inside the device screen |
| `type-headline` | font-ui 600, 40px / 1.1, letter-spacing −0.01em (mobile: 30px) | The one headline |
| `type-body` | font-ui 400, 16px / 1.5 | Sheet text, button labels |
| `type-small` | font-ui 400, 14px / 1.45 | Footer, captions, shelf titles |
| `type-screen-chrome` | font-ui 500, 11px / 1.3 | Status lines at the top and bottom of the device screen |
| `type-book` | font-book 400, `reader-size` / 1.5 | Reflowed text in the preview |
| `type-book-h1` | font-book 600, 1.45em / 1.2 | Chapter headings in the preview |

- `reader-size` defaults to 16px. The A− / A+ controls adjust it from 12px to 26px in 1px steps, and the value is remembered.
- Nothing on the page is smaller than 13px except the screen chrome. Those 11px status lines mimic the real device; keep them at 11px.

### Spacing (4px base)

| Token | Value |
|---|---|
| `space-1` | 4px |
| `space-2` | 8px |
| `space-3` | 12px |
| `space-4` | 16px |
| `space-5` | 24px |
| `space-6` | 32px |
| `space-7` | 48px |
| `space-8` | 72px |

### Shape and elevation

| Token | Value | Usage |
|---|---|---|
| `radius-device` | 28px | Device body |
| `radius-screen` | 3px | Device screen |
| `radius-control` | 12px | Buttons, inputs, segmented controls |
| `radius-sheet` | 20px | Options and How-it-works sheets |
| `shadow-device` | 0 24px 48px rgba(0,0,0,.18), 0 2px 6px rgba(0,0,0,.12) | Device only. The only shadow on the page. |
| `shadow-sheet` | 0 16px 40px rgba(0,0,0,.16) | Sheets |
| `target-min` | 44px | Minimum height and width of every interactive element |

---

## Components

| Component | Variant | Props | Notes |
|---|---|---|---|
| **TopBar** | — | — | Wordmark "PDF to Kobo" (font-ui 600, 17px) on the left. Text button "How it works" on the right opens the HowSheet. No logo or icon. |
| **Headline** | — | `text` | Fixed copy: "Long lines, tiny text? Fixed." Centered. |
| **Device** | `empty` · `dragover` · `converting` · `book` · `original` · `error` | `state`, `progress`, `book`, `chapterIndex`, `page` | The core component. Aspect ratio 3:4 screen inside a bezel: 20px on the sides and top, 28px at the bottom. It is the drop target and, while empty, a button that opens the file picker. |
| **ScreenChrome** | top · bottom | `left`, `right` | Status lines inside the screen. Top: book title (left), view label (right). Bottom: chapter (left), "Page n of N" (right). |
| **ViewToggle** | — | `value: 'book' \| 'original'` | Two-segment control under the device: "Ebook" / "Original". Shown only once a book exists. |
| **SizeStepper** | — | `value` | "A−" / "A+" pair. Shown only in the `book` view. |
| **PrimaryButton** | default · hover · pressed · busy · disabled | `label` | "Download for Kobo". Hidden until a book is ready; never shown disabled while empty. Fixed width 240px, so its label changing doesn't shift the layout. |
| **QuietLink** | — | `label` | "Options", sits beside the primary button. Text in `color-muted`, underlined on hover. |
| **Shelf** | — | `books[]`, `selectedId` | Horizontal row of book thumbnails (cover image, 64×85px, title below in `type-small`, truncated to one line). Appears only with 2+ files. The last tile is a "+" add tile. |
| **OptionsSheet** | — | `format`, `paragraphs`, `cleanup` | Popover anchored to the Options link on desktop; bottom sheet on mobile. Contents below. |
| **HowSheet** | — | — | The same container as OptionsSheet, holding the three copy-to-Kobo steps and the limitations note. |
| **InlineMessage** | success · error | `text` | One line directly under the action row. Replaces any toast. |

### OptionsSheet contents (in this order)

1. **Format.** A segmented control: "EPUB" (default) / "Kobo EPUB". Helper line under it changes with the selection:
   - EPUB: "Works on any e-reader."
   - Kobo EPUB: "Kobo's own reader: faster pages, reading stats."
2. **Paragraphs.** A segmented control: "Indented" (default) / "Spaced".
3. **Title** and **Author** text fields, pre-filled from the PDF.
4. **A "Clean-up" disclosure, collapsed by default.** It holds four switches, all on by default:
   - Remove page numbers and headers
   - Rejoin split words
   - Keep picture pages
   - Use first page as cover

Options apply to the **selected** book and are remembered as defaults for the next one. Changes re-render the preview immediately; there is no Apply button.

---

## States and Interactions

### Device states

| State | Screen shows | Under the device |
|---|---|---|
| `empty` | Centered on paper, in font-book: a simple line icon of a page with a down arrow (48px, ink), then "Drop a PDF here" (20px), then "or tap to choose" (`type-small`, muted). | Nothing. No button and no toggles. The device is the only call to action. |
| `dragover` | Screen gets a 2px inset dashed outline in `color-ink-on-paper`, 8px from the edge. Text changes to "Let go to convert". | Unchanged |
| `converting` | The file name (one line, truncated in the middle), then a progress line: a 2px-tall ink bar 60% of the screen width, filling left to right, plus "Page 12 of 240" in `type-screen-chrome`. | Unchanged |
| `book` | Reflowed preview of the selected chapter. Tap the left 40% for the previous page, the right 40% for the next. | ViewToggle + SizeStepper + page arrows in one row, then the action row |
| `original` | Page 1 (or the first page with text) of the PDF, scaled to the screen width, showing how unreadable it is. | Same, with SizeStepper hidden |
| `error` | Short message in font-book on paper, e.g. "This PDF is locked with a password." Below it, a "Try another file" text button inside the screen. | Nothing |

### Controls

| Element | State | Behavior |
|---|---|---|
| Device (empty) | Hover | Bezel lifts 2px (translateY −2px) and the shadow deepens slightly. Cursor: pointer. |
| Device (empty) | Focus | 3px `color-accent` ring outside the bezel, 4px offset. Enter or Space opens the file picker. |
| Device (empty) | Click / tap | Opens the file picker. Multiple files are allowed; only PDFs are accepted. |
| Whole page | Drag over | Any drop on the page counts. The device enters `dragover` the moment a file enters the window, not only when it is over the device. |
| PrimaryButton | Hover | Fill becomes `color-accent-press` |
| PrimaryButton | Pressed | Scale 0.98 |
| PrimaryButton | Busy | Label changes to "Packing…". Width doesn't change. Not clickable. |
| PrimaryButton | After save | Button returns to default. InlineMessage (success): "Saved. Copy it to your Kobo." with a "How?" link that opens the HowSheet. |
| PrimaryButton | Save declined | InlineMessage in muted text: "Download cancelled." Not styled as an error, because the user chose it. |
| PrimaryButton | Downloads unavailable | InlineMessage (error): "Open this page on claude.ai while signed in to download." |
| Shelf tile | Click | Selects that book. The device cross-fades to it and the options reflect it. |
| Shelf tile | Hover / focus | Shows an "×" remove button at the top-right corner (24px visual, 44px hit area). |
| Options link | Click | Opens the sheet. Focus moves to its first control. Esc or a click outside closes it and returns focus to the link. |
| Keyboard | ← / → | Turn the preview page whenever focus is not in a text field |

---

## Responsive Behavior

| Breakpoint | Changes |
|---|---|
| Desktop (>1024px) | The default layout. Sheets are popovers, 360px wide, anchored above or below their link. |
| Tablet (768–1024px) | Same as desktop. The device sizes from height, so nothing else changes. |
| Mobile (<768px) | Headline 30px. Device width = min(100% − 48px, 340px). Controls under the device wrap to two centered rows: view and size on the first, page arrows on the second. The action row stacks with a full-width primary button and Options centered below it. Sheets become bottom sheets at 100% width, max-height 85vh, with a drag handle. The Shelf scrolls horizontally with scroll-snap. |
| Short screens (height <640px) | The device minimum takes over (260px), and the page scrolls. The headline drops to `type-body` size, 600 weight, so the device stays above the fold. |

**Why the bottom sheet on mobile:** someone on a phone converts with one hand. Options must be reachable by thumb, and a popover anchored to a small link is fiddly to hit.

---

## Edge Cases

- **Empty state:** the device's `empty` state is the only empty state. Don't show an empty list or placeholder cards anywhere.
- **Long title:** truncate with an ellipsis at the end in the screen chrome (one line) and on shelf tiles (one line). The file name shown while converting is truncated in the **middle**, because the end of a file name is often what tells two similar files apart.
- **Long chapter titles:** in the bottom chrome, truncate at 28 characters with an ellipsis.
- **Very large PDF (500+ pages):** the progress shows a real page count throughout, and the page stays responsive. Let the main thread yield between pages so drags, scrolling and cancel still work. Add a "Stop" text button under the progress while converting.
- **Scanned PDF (no text layer):** convert pages to images as today. Afterwards, show an InlineMessage (muted, not an error): "This PDF is scanned, so pages stay as pictures and won't reflow."
- **Password-protected PDF:** device `error` state, "This PDF is locked with a password."
- **Not a PDF or a damaged file:** device `error` state, "This file couldn't be read as a PDF."
- **Several files dropped:** convert them in order. The first finished book shows on the device straight away. The others appear on the shelf with a thin progress ring over their tile while waiting.
- **Same title twice:** filenames get " (2)", " (3)" appended at download.
- **Non-Latin text (Arabic, Hebrew, CJK):** the preview and ebook carry `lang` and `dir` from the PDF when known. Right-to-left text sets `dir="rtl"` on the screen content, and page turns reverse direction. CJK PDFs without embedded fonts may extract poorly; for those, show "Some characters may be missing" as a muted InlineMessage.
- **Libraries fail to load (offline or blocked):** the empty device reads "Couldn't load the converter. Check your connection and reload."
- **Slow connection:** the page's own text renders first; the conversion libraries load after it. If someone drops a file before they're ready, show the `converting` state with "Getting ready…" until they are, rather than refusing the drop.
- **Missing metadata:** title falls back to the file name, cleaned (no extension, underscores become spaces). The author field stays empty with the placeholder "Unknown".

---

## Animation / Motion

Every motion imitates e-ink: short, flat and a little stepped. Nothing bounces or slides far.

| Element | Trigger | Animation | Duration | Easing |
|---|---|---|---|---|
| Device screen | Content changes (book ready, chapter switch, view toggle) | **E-ink refresh:** the screen flashes to solid `color-ink-on-paper` at 85% opacity for one frame, then the new content fades in | 60ms flash + 180ms fade | `steps(2)` for the flash, `ease-out` for the fade |
| Device screen | Page turn | Content swaps instantly with no slide, like the real device. Optionally a 40ms 10% darken. | 40ms | linear |
| Device | Hover (empty) | Lift 2px | 160ms | `cubic-bezier(.2,.7,.3,1)` |
| Progress bar | Each page converted | Width eases to the new value | 120ms | ease-out |
| Sheet | Open | Fade + 8px rise (desktop) / slide up from the bottom (mobile) | 200ms | `cubic-bezier(.2,.7,.3,1)` |
| Sheet | Close | Reverse of open | 140ms | ease-in |
| InlineMessage | Appear | Fade in | 160ms | ease-out |

Under `prefers-reduced-motion: reduce`, turn all motion off. The refresh flash especially must go, since flashing can bother some people.

---

## Accessibility Notes

**Focus order:** wordmark → How it works → device (while empty) → view toggle → A− → A+ → previous page → next page → Download for Kobo → Options → shelf tiles (each with its remove button) → footer.

**ARIA**
- Device while empty: `role="button"`, `aria-label="Choose a PDF to convert"`. Once a book is showing, drop the button role and make the screen `role="region"` with `aria-label="Ebook preview"` and `aria-roledescription="e-reader screen"`.
- Tap zones on the screen are real `<button>`s: "Previous page" and "Next page".
- A polite live region (`aria-live="polite"`) announces:
  - "Converting [title]"
  - progress at most every 10% ("Converting, 40 percent")
  - "[title] is ready"
  - "Page 3 of 18" after page turns
  - save results and errors
- The progress bar is `role="progressbar"` with `aria-valuenow`, `aria-valuemin`, `aria-valuemax` and `aria-valuetext` ("Page 12 of 240").
- ViewToggle and segmented controls are `role="radiogroup"` with `role="radio"` items, not pressed-state buttons. They are mutually exclusive.
- Sheets are `role="dialog"`, `aria-modal="true"` on mobile only, labelled by their heading, and trap focus while open.
- The shelf is a `role="listbox"` with `aria-label="Your books"`. Tiles are `role="option"` with `aria-selected`.

**Keyboard**
- Enter / Space on the empty device opens the picker.
- ← / → turn pages; Home / End jump to the first / last page of the chapter.
- Esc closes any sheet.
- Delete on a focused shelf tile removes it, with "Removed [title]. Undo" in the InlineMessage for 6 seconds.

**Contrast**
- Every text/background pair meets WCAG AA. `color-muted` on `color-page` is the tightest pair; verify it at 4.5:1 in both themes.
- Screen chrome at 11px is decorative mimicry, but keep it at ≥4.5:1 anyway.

**Screen readers:** the reflowed preview is real text, so it reads naturally. The "Original" view image has the alt text "Page 1 of the original PDF, shrunk to the screen width".

---

## What's removed from the current version, and why

| Removed | Why |
|---|---|
| Dark hero band | The page no longer needs a frame around the device. A quiet page lets the device carry the design. |
| Separate "Your books" list with buttons per row | Replaced by the device (selected book) and the shelf (the others). There is one Download button, for whatever is on screen. |
| Always-visible settings panel | Defaults are right for most PDFs. The options sheet is one click away. |
| Getting-it-onto-your-Kobo section | Moved into the HowSheet, which is also linked from the "Saved" message, where it's needed. |
| "Words a line" statistic | The Ebook / Original toggle makes the same point better. |
