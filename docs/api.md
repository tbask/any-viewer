# API reference

Everything is exported from the package root:

```ts
import {
  createViewer, ViewerError, DEFAULT_LIMITS,
  detectFormat, formatFromName, formatFromMime, kindOf, isImplemented, IMPLEMENTED_FORMATS,
  LABELS_EN, LABELS_RU, LABELS_KK, LABEL_SETS, resolveLabels, normalizeLanguageTag,
} from 'any-viewer';
import type {
  Viewer, ViewerOptions, OpenOptions, OpenedFileInfo, FileSource, FileFormat, FileKind,
  ViewerLimits, PdfOptions, Labels, ViewerErrorCode,
} from 'any-viewer';
```

## `createViewer(container, options?)`

Creates a viewer inside `container` and returns a [`Viewer`](#viewer).

| Option | Default | Purpose |
| --- | --- | --- |
| `toolbar` | `true` | Top bar with the file name, pages and zoom |
| `uiLanguage` | from `locale`, then the browser | Interface language: `'en'`, `'ru'` or `'kk'`. Set it only to pin the interface to one language: it wins over `locale` and `setLocale()` |
| `labels` | — | Overrides for individual interface strings |
| `locale` | browser language | BCP 47 tag, e.g. `'en-GB'`, `'ru-RU'`, `'kk-KZ'`: numbers and dates in spreadsheets and charts, and the interface language unless `uiLanguage` is set. Can be changed later with `setLocale()` |
| `download` | `false` | Show a "Download" button in the toolbar; it saves the file as it was received |
| `print` | `false` | Show a "Print" button in the toolbar. See [Printing](#printing) |
| `wheelZoom` | scroll; zoom in diagrams | What the mouse wheel does without Ctrl/Cmd: `true` zooms in every format, `false` always scrolls. Ctrl/Cmd + wheel zooms in any case |
| `search` | `true` | Search inside the opened file: a toolbar button and Ctrl/Cmd+F. `false` removes the button and leaves the key to the browser. See [Search](#search) |
| `limits` | see [Limits](#limits) | Size limits |
| `pdf.assetsUrl` | — | URL of the folder with PDF.js assets |
| `pdf.workerSrc` | bundled | URL of an external PDF.js worker file (needed under a strict CSP) |
| `pdf.httpHeaders`, `pdf.withCredentials` | — | Authorization when a PDF is loaded by URL |
| `fetchOptions` | — | `fetch` options for every other format loaded by URL |
| `fallbackEncoding` | `'windows-1251'` | Encoding for text that is neither UTF-8 nor UTF-16 |
| `suppressSaveUi` | `true` | Turns off the context menu and dragging content out |
| `allowCopy` | `false` | `false`: text cannot be selected or copied (no selection, Ctrl/Cmd+C, X, A and the copy event are blocked). `true`: normal selection and copying |
| `strictExtension` | `false` | `true`: reject files whose extension does not match the content (error `mismatch`). By default the file opens by content |
| `openArchiveEntries` | `true` | Open files from an archive by clicking a row; `false` shows the list only |
| `passwordPrompt` | `true` | Show a password field for protected files; `false` gives only the `password` error |
| `htmlMode` | `'document'` | How HTML is shown: `'document'`, `'static'`, `'sandbox'` or `'source'`. See [HTML pages](#html-pages) |
| `useWorkers` | `true` | Parse in Web Workers; falls back to the main thread automatically on failure |
| `links` | `'new-tab'` | What a click on a link inside a file does: `'new-tab'` opens it in a new tab (in a WebView: whatever the host does with new windows), `'none'` ignores the click |
| `onLinkClick` | — | `(url: string) => void`. When set, the viewer never navigates by itself: the application decides (system browser, confirmation, nothing) |
| `onLoad` | — | `(info: OpenedFileInfo) => void`, called when a file is on screen |
| `onError` | — | `(error: ViewerError) => void` |

> If most of your text files are not Cyrillic, set `fallbackEncoding` to the legacy encoding of your users,
> for example `'windows-1252'`.

## `Viewer`

| Method | |
| --- | --- |
| `open(source, options?)` | Opens a file. Returns `Promise<OpenedFileInfo>`; rejects with `ViewerError` |
| `close()` | Closes the current file and frees its memory |
| `destroy()` | Removes the viewer. The instance cannot be used afterwards |
| `zoomIn()`, `zoomOut()`, `zoomReset()` | Zoom, the same as the toolbar buttons |
| `setLocale(locale)` | Changes the language at run time: interface strings and number and date formats. The opened file is rendered again from the bytes already loaded (scroll position and zoom are reset); `onLoad` is not called again. `undefined` returns to the browser language |
| `download()` | Saves the opened file. Works whether or not the button is shown. Returns a `Promise` |
| `print()` | Prints the opened file. Works whether or not the button is shown. Returns a `Promise` |
| `openSearch(query?)` | Opens the search bar; with `query` also searches for that text. Works whether or not the button is shown; does nothing for a file without text (images, audio, video) |
| `closeSearch()` | Closes the search bar and removes the highlighting |

### Search

The toolbar button, or Ctrl/Cmd+F while the keyboard focus is inside the viewer, opens a bar with a field, a
match counter and "previous / next". Every match is highlighted in yellow and the current one in orange.

| Key | |
| --- | --- |
| Ctrl/Cmd+F | Open the bar, or select the text in it |
| Enter, F3, Ctrl/Cmd+G | Next match |
| Shift+Enter, Shift+F3, Ctrl/Cmd+Shift+G | Previous match |
| Escape | Close the bar; the highlighting disappears |

- The search ignores case, treats every kind of space as a space and "ё" as "е". It looks for the text as
  typed: no wildcards, no regular expressions.
- It starts from what is on screen and wraps around at the end.
- **Documents, presentations, text, archive lists**: a match may run across formatting (a word that is half
  bold) but not across paragraphs or table cells. Text inside charts and formulas is not searched.
- **Spreadsheets**: the cells of the active sheet are searched by the text they show (formatted values, not
  formulas), and a cell that contains the text is highlighted as a whole. Switching the sheet repeats the search there.
- **PDF**: the text layer of every page is searched, so a search in a long PDF opened by URL downloads the pages
  it has not shown yet. A scanned PDF has no text and nothing is found in it. Highlight boxes are placed from
  the text positions PDF.js reports and may be off by a character's width in unusual fonts.
- At most 5000 matches are counted; the counter then shows `5000+`.
- The text typed into the bar stays when another file is opened in the same viewer (a file from an archive, a
  language change) and is searched there.
- Images, audio and video have nothing to search: the button is hidden and Ctrl/Cmd+F is left to the browser.

The highlight colours are the CSS variables `--fv-hit-bg` and `--fv-hit-current-bg` on the container.
Highlighting is not printed.

### Moving around the file

On a touch screen the content follows the finger. With a mouse, press and drag to move it in any direction; the
wheel scrolls and Ctrl/Cmd + wheel zooms. In a diagram the wheel zooms around the pointer without Ctrl (option `wheelZoom`). With `allowCopy: true` the left button selects text, so dragging uses the
middle button (a PDF has no selectable text and is always dragged with the left one).

### HTML pages

| `htmlMode` | |
| --- | --- |
| `'document'` (default) | The page as a document: headings, paragraphs, lists, tables, links. Scripts, styles and external resources are dropped and never reach the browser. A page that is blank without its scripts gets a notice and a button that shows it in isolation |
| `'static'` | The same, but scripts are never run: the notice has no button |
| `'sandbox'` | Every HTML file as a real page, with its scripts and styles, in an isolated frame |
| `'source'` | The markup as text |

Reports and dashboards saved as one HTML file (load-test reports, notebooks, chart exports) draw themselves with
scripts and show nothing without them. The viewer does not run scripts on its own: in the default mode the reader
sees "This page is built by scripts" and decides.

A page shown in isolation runs in an `<iframe sandbox="allow-scripts">` inside another frame of the viewer:

- it has an origin of its own, so it cannot read the application around the viewer, its cookies or its storage;
- it cannot open windows, submit forms or navigate the top page;
- a Content Security Policy allows only inline scripts and styles and `data:` / `blob:` resources: requests to
  the network — images, scripts, styles, `fetch`, WebSocket, beacons — are blocked, and the frame cannot be sent
  to another address. Links inside the page therefore do not open;
- the page gets an empty `localStorage` that lives while it is shown.

What isolation does not give: a page can keep the processor busy, and its content is whatever the file says —
treat it like any page from an unknown source. Zoom, search and printing of the viewer do not reach inside the
frame, `links` / `onLinkClick` do not apply to it, and a page that needs files next to it or a CDN will stay
incomplete. Under a Content Security Policy of the application, the frame needs `script-src 'unsafe-inline'`
and `frame-src` for `about:srcdoc` content: a stricter policy leaves the page blank. Choose `'static'` when
scripts from files must never run.

### Printing

A PDF is handed to the browser's own PDF engine, so the original file is printed, not its picture on screen.
Other formats are printed as the viewer renders them: documents, slides (one per landscape page), text, images,
archive listings. Of a spreadsheet the active sheet is printed as a plain table, up to 5000 rows, without the
pictures and charts placed on the sheet. Audio and video cannot be printed, and the button is hidden for them.

Printing uses a hidden same-origin `<iframe>`; under a Content Security Policy it needs the same
`style-src 'unsafe-inline'` as the viewer itself, and for PDF `frame-src blob:`. In mobile WebViews printing is
usually unavailable: leave the option off there.

### `FileSource`

`string | URL | Blob | ArrayBuffer | Uint8Array`. A string is a URL. `File` is a `Blob`, and its name is used automatically.

### `OpenOptions`

| Option | Purpose |
| --- | --- |
| `name` | File name: shown in the toolbar and used as a hint for format detection |
| `format` | Explicit [`FileFormat`](#fileformat-and-filekind); turns detection off |
| `mimeType` | MIME type, when known |
| `password` | Password for a protected file |

### `OpenedFileInfo`

| Field | |
| --- | --- |
| `name` | File name |
| `format` | Detected [`FileFormat`](#fileformat-and-filekind) |
| `kind` | [`FileKind`](#fileformat-and-filekind): which renderer shows the file |
| `size` | Size in bytes, when known |
| `expectedFormat` | Set when the extension promised another format and the file was opened by content |
| `damaged` | `true` when the file is truncated and only the readable part is shown |
| `empty` | `true` for a zero-length file |
| `signature` | Signer details for `p7s` / `p7m`. **The signature is not verified** |

### `FileFormat` and `FileKind`

```ts
type FileFormat =
  | 'jpg' | 'png' | 'webp' | 'bmp' | 'gif' | 'svg' | 'tiff' | 'heic'
  | 'txt' | 'md' | 'json' | 'xml' | 'html' | 'yaml' | 'sql' | 'csv' | 'pdf'
  | 'docx' | 'doc' | 'odt' | 'rtf' | 'xlsx' | 'xls' | 'ods' | 'pptx' | 'ppt' | 'odp'
  | 'eml' | 'mbox' | 'ics' | 'msg' | 'zip' | 'tar' | 'gz' | 'rar' | '7z' | 'epub'
  | 'drawio' | 'audio' | 'video' | 'dwg' | 'p7s' | 'p7m' | 'unknown';

type FileKind = 'image' | 'text' | 'table' | 'pdf' | 'document' | 'slides' | 'diagram' | 'archive' | 'media' | 'signature' | 'unknown';
```

Variants are folded into their base format: templates and macro-enabled files (`docm`, `dotx`, `xlsm`, `ppsx`, …)
report `docx`, `xlsx` or `pptx`.

## Limits

Pass any subset as `limits`; the rest comes from `DEFAULT_LIMITS`.

| Key | Default | When exceeded |
| --- | --- | --- |
| `maxFileBytes` | 200 MB | error `too-large` |
| `maxMediaBytes` | 8 GB | audio and video from a `File`/`Blob`: error `too-large` |
| `maxTextBytes` | 5 MB | the beginning of the file is shown with a notice |
| `maxTableBytes` | 50 MB | error `too-large` |
| `maxTableRows` | 500,000 | the first rows are shown with a notice |
| `maxImagePixels` | 16 MP | the image is downscaled while decoding |
| `maxCanvasPixels` | 8 MP | PDF page canvases get a lower density |
| `maxPixelRatio` | 2 | cap on `devicePixelRatio` |

## Errors

`open()` rejects with a `ViewerError`. The message is also shown on screen and passed to `onError`
(except `aborted`, which is the normal cancellation when another file is opened on top).

```ts
class ViewerError extends Error {
  code: ViewerErrorCode;
  format?: FileFormat;
  passwordState?: 'required' | 'wrong' | 'unsupported';
  cause?: unknown;
}
```

| `code` | Meaning |
| --- | --- |
| `unsupported` | The format is not supported, or the browser cannot decode it (for example an unknown video codec) |
| `not-implemented` | The format is recognised but has no renderer (`dwg`) |
| `load-failed` | The file could not be fetched |
| `too-large` | A [limit](#limits) is exceeded |
| `password` | The file is protected; see `passwordState` |
| `corrupt` | The data is damaged or is not the format it claims to be |
| `mismatch` | Extension and content differ, with `strictExtension: true` |
| `aborted` | Another `open()`, `close()` or `destroy()` interrupted this one |

`passwordState`: `required` — a password is needed (the field is on screen), `wrong` — the password did not fit,
`unsupported` — the encryption method is not supported. After the right password is entered the viewer opens the
file again and `onLoad` fires as usual.

Error messages are in English and meant for developers; what the user sees comes from [`labels`](#labels).

## Labels

`Labels` is the interface with every UI string. `LABELS_EN`, `LABELS_RU` and `LABELS_KK` (Kazakh) are complete
sets; `resolveLabels(tag?)` picks one of them for a BCP 47 tag. Kazakh is `kk`; the country code written as a
language (`kz`, `kz-KZ`) is accepted and read as `kk` — `normalizeLanguageTag(tag)` does that conversion.
The search bar uses `search`, `searchPrevious`, `searchNext`, `searchClose` and `searchNoResults`; scripted HTML pages use
`htmlScripted`, `htmlRun` and `htmlSandboxed`; a diagram with simplified shapes shows `diagramSimplified`. Two strings contain placeholders:
`shownByContent` (`{format}`) and `mediaCodecUnsupported` (`{codec}`).

## Format helpers

| Function | |
| --- | --- |
| `detectFormat(blob, { name?, mimeType? })` | `Promise<FileFormat>`: detects the format from the content of a `Blob`, then the name and MIME type |
| `formatFromName(name)` | Format by extension |
| `formatFromMime(mimeType)` | Format by MIME type |
| `kindOf(format)` | The `FileKind` of a format |
| `isImplemented(format)` | Whether the viewer can render the format |
| `IMPLEMENTED_FORMATS` | `ReadonlySet<FileFormat>` of every format with a renderer |

Use them to decide in advance whether to offer a preview:

```ts
import { formatFromName, isImplemented } from 'any-viewer';

const canPreview = isImplemented(formatFromName(file.name));
```
