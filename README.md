# any-viewer

[![npm](https://img.shields.io/npm/v/any-viewer.svg)](https://www.npmjs.com/package/any-viewer)
[![CI](https://github.com/tbask/any-viewer/actions/workflows/ci.yml/badge.svg)](https://github.com/tbask/any-viewer/actions/workflows/ci.yml)
[![license](https://img.shields.io/npm/l/any-viewer.svg)](./LICENSE)

View files right in the browser or in a mobile WebView — no download, no server-side conversion,
no third-party services. The file never leaves the device.

- **40+ formats**: PDF, Word, Excel, PowerPoint (modern and legacy binary), OpenDocument, RTF, CSV, images,
  archives (ZIP, 7z, tar; RAR as a file list), draw.io diagrams, e-mail, e-books, audio and video. [Full list →](./docs/formats.md)
- **Client-side only**: the parsers are the project's own TypeScript with no runtime dependencies. The only
  bundled third-party component is PDF.js, for PDF.
- **Light on the client**: the core is about 26 kB gzipped; the code for each format is loaded on first use.
  Parsing runs in Web Workers, tables and PDF pages are virtualized.
- **Framework-agnostic**: plain DOM API, plus ready bindings for [Angular 17+](./docs/angular.md),
  [React](./docs/react.md) (`any-viewer-react`) and a host page for [Flutter and other WebViews](./docs/flutter.md).
- **Search inside the file**: Ctrl/Cmd+F or the toolbar button, matches highlighted in yellow, a counter and
  previous / next — in documents, spreadsheets, presentations, PDF, text and archive lists.
- **View only by default**: no download or print button unless you switch them on; context menu, drag-out,
  text selection and copying are off.
  This is a UI convenience, [not copy protection](./docs/security.md#no-download-button-is-not-copy-protection).

> **Status: 0.x.** The API may still change between minor versions. Rendering aims to make content readable
> and recognisable, not to reproduce the printed page pixel for pixel. See [what is and is not verified](./docs/verification.md).

## Install

```bash
npm install any-viewer
```

## Quick start

```ts
import { createViewer } from 'any-viewer';

const viewer = createViewer(document.getElementById('viewer')!, {
  pdf: { assetsUrl: '/pdfjs/' }, // optional, see "PDF.js assets" below
  onError: (error) => console.warn(error.code, error.message),
});

await viewer.open('/api/files/42', { name: 'contract.pdf' }); // by URL
await viewer.open(file);                                      // File or Blob
await viewer.open(arrayBuffer, { name: 'report.csv' });       // raw bytes

viewer.close();   // close the file and free memory
viewer.destroy(); // remove the viewer
```

The container needs a size (for example `height: 100%` or `100vh`); the viewer fills it.
The UI lives in a Shadow DOM, so it neither picks up nor leaks styles.

### Angular 17+

```bash
npm install any-viewer any-viewer-angular
```

```ts
import { Component } from '@angular/core';
import { AnyViewerComponent } from 'any-viewer-angular';

@Component({
  standalone: true,
  imports: [AnyViewerComponent],
  template: `<any-viewer [source]="url" name="contract.pdf" (failed)="onFailed($event)" />`,
  styles: [':host { display: block; height: 100vh; }'],
})
export class PreviewComponent {
  url = '/api/files/42';
  onFailed(error: { code: string }) { console.warn(error.code); }
}
```

[Angular guide →](./docs/angular.md)

### React

```tsx
import { AnyViewer } from 'any-viewer-react'; // or 'any-viewer/react' from the main package

export function Preview({ file }: { file: File }) {
  return (
    <div style={{ height: '100vh' }}>
      <AnyViewer source={file} onError={(error) => console.warn(error.code)} />
    </div>
  );
}
```

[React guide →](./docs/react.md)

### Flutter, React Native, native WebView

The package ships a ready host page (`dist/standalone/viewer.html`) and a single-file build without ES modules.
Load the page into a WebView and pass a URL or the file bytes. [WebView guide →](./docs/flutter.md)

### Plain `<script>` tag

```html
<div id="viewer" style="height: 100vh"></div>
<script src="https://unpkg.com/any-viewer/dist/standalone/any-viewer.global.js"></script>
<script>
  const viewer = AnyViewer.createViewer(document.getElementById('viewer'));
  viewer.open('/files/report.xlsx');
</script>
```

The single-file build is about 2.8 MB (925 kB gzipped) because everything, PDF.js included, is inlined.
Prefer the npm package with a bundler: it loads only the code a given file needs.

## Options

Out of the box the viewer is **view only**: the file cannot be downloaded, printed, copied or dragged out.
Every restriction is an option, so each application opens up exactly what it needs:

```ts
const viewer = createViewer(container, {
  download: true,   // off by default
  print: true,      // off by default
  allowCopy: true,  // off by default
  locale: 'kk-KZ',
});

viewer.setLocale('ru-RU'); // switches the interface and number formats at run time
```

| Option | Default | What it does |
| --- | --- | --- |
| `download` | `false` | Toolbar button that saves the file |
| `print` | `false` | Toolbar button that prints the file |
| `allowCopy` | `false` | Text selection and copying. Off: no selection, Ctrl/Cmd+C, X, A are blocked |
| `wheelZoom` | — | Mouse wheel without Ctrl: by default it scrolls, and zooms in diagrams; `true` / `false` force one or the other |
| `search` | `true` | Search inside the file: toolbar button and Ctrl/Cmd+F, matches highlighted. `false` removes it |
| `suppressSaveUi` | `true` | Turns off the context menu and dragging content out |
| `links` | `'new-tab'` | Links inside files: `'new-tab'` or `'none'`; `onLinkClick` hands them to the application |
| `toolbar` | `true` | Top bar with the file name, pages and zoom |
| `locale` | browser language | Interface language (`en`, `ru`, `kk`) and number and date formats; changed at run time with `setLocale()` |
| `uiLanguage` | follows `locale` | Pins the interface to one language |
| `labels` | — | Your own interface strings, for any language |
| `passwordPrompt` | `true` | Ask for the password of a protected file |
| `openArchiveEntries` | `true` | Open files from inside an archive |
| `strictExtension` | `false` | Reject files whose extension does not match the content |
| `htmlMode` | `'document'` | HTML as a document without scripts; `'sandbox'` runs a page in an isolated frame, `'static'` never does, `'source'` shows the markup |
| `limits` | see the reference | Maximum file, table and image sizes |
| `pdf`, `fetchOptions` | — | PDF.js assets and authorization for files loaded by URL |

These restrictions are a UI convenience, [not copy protection](./docs/security.md#no-download-button-is-not-copy-protection).
All options with details: [API reference](./docs/api.md#createviewercontainer-options).

## Supported formats

| Family | Formats |
| --- | --- |
| Documents | pdf, docx, doc, odt, rtf, epub, html, md, txt and other plain text |
| Spreadsheets | xlsx, xls, ods, csv, tsv |
| Presentations | pptx, ppt, odp |
| Diagrams | drawio (draw.io / diagrams.net), also when saved as .xml |
| Images | jpg, png, webp, gif, bmp, svg, tiff; heic where the browser supports it |
| Archives | zip, 7z, tar, gz — with opening files from inside the archive; rar — the file list |
| E-mail and calendar | eml, msg, mbox, ics |
| Media | mp3, wav, m4a, ogg, mp4, webm, mov (browser codecs) |
| Signatures | p7s, p7m (CMS / PKCS#7) — shows who signed; **does not verify** the signature |

Password-protected Office files and PDFs open after the password is entered; decryption happens in the browser.
The format is detected from the content, so a renamed file opens as what it really is.
Details, limits and what is not rendered: [docs/formats.md](./docs/formats.md).

## Documentation

| | |
| --- | --- |
| [Getting started](./docs/getting-started.md) | Installation, bundlers, sizing, theming, PDF.js assets |
| [API reference](./docs/api.md) | `createViewer`, options, limits, errors, labels |
| [Formats](./docs/formats.md) | What is rendered for every format and what is not |
| [Angular](./docs/angular.md) | `any-viewer-angular` for Angular 17+ |
| [React](./docs/react.md) | `any-viewer-react`, or `any-viewer/react` from the main package |
| [Flutter and WebViews](./docs/flutter.md) | Host page, message bridge, Dart example |
| [Security and privacy](./docs/security.md) | CSP, untrusted files, copy protection caveats |
| [Verification status](./docs/verification.md) | What has been tested and what has not |
| [Independent review](./docs/review-0.7.0.md) | Findings of an external review of 0.7.0 and their status |
| [Troubleshooting](./docs/troubleshooting.md) | Common problems |

## PDF.js assets

The package contains `dist/pdfjs/` with CMaps, standard fonts, wasm decoders and ICC profiles (about 4 MB).
Serve the folder as static files and pass its URL as `pdf.assetsUrl`. Most PDFs open without it; it is needed
for files with non-embedded standard fonts, CJK encodings and JPEG 2000 / JBIG2 images (typical for scans).
Files are fetched on demand, only those a particular document needs.

## Browser support

Evergreen browsers with ES2020, Shadow DOM and Web Workers. Automated tests run in Chrome (desktop and
phone emulation). Safari, Firefox and real mobile WebViews have **not** been tested yet — see
[verification status](./docs/verification.md).

## Contributing

Bug reports with a sample file are the most valuable contribution. See [CONTRIBUTING.md](./CONTRIBUTING.md).
To report a vulnerability, follow [SECURITY.md](./SECURITY.md).

## License

[MIT](./LICENSE). Bundled third-party code (PDF.js, Apache-2.0, and the fonts and decoders it ships with) and
the references of the format readers are listed in [NOTICE.md](./NOTICE.md).
