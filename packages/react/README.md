# any-viewer-react

React component for [any-viewer](https://github.com/tbask/any-viewer) — a client-side file viewer for PDF,
Word, Excel, PowerPoint, OpenDocument, images, archives, e-mail, media and more. No server conversion;
the file never leaves the browser.

```bash
npm install any-viewer any-viewer-react
```

Works with React 16.8 and newer.

```tsx
import { useRef, useState } from 'react';
import { AnyViewer, type AnyViewerHandle } from 'any-viewer-react';

export function Preview() {
  const [file, setFile] = useState<File | null>(null);
  const viewer = useRef<AnyViewerHandle>(null);

  return (
    <>
      <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      <button onClick={() => viewer.current?.openSearch()}>Search</button>
      <div style={{ height: '80vh' }}>
        <AnyViewer
          ref={viewer}
          source={file}
          locale="en-GB"
          options={{ pdf: { assetsUrl: '/pdfjs/' } }}
          onLoad={(info) => console.log(info.format)}
          onError={(error) => console.warn(error.code)}
        />
      </div>
    </>
  );
}
```

The parent element needs a height: the component fills it.

| Prop | |
| --- | --- |
| `source` | URL, `File`/`Blob`, `ArrayBuffer`, `Uint8Array`; `null` clears the viewer |
| `name`, `format`, `mimeType`, `password` | Open options |
| `locale` | Language (`en-GB`, `ru-RU`, `kk-KZ`); can change at any time, the interface and the opened file follow |
| `options` | Viewer options, read once on mount; change `key` to apply new ones |
| `onLoad` | `(info: OpenedFileInfo) => void` — a file is on screen |
| `onError` | `(error: ViewerError) => void` — a file could not be opened |
| `className`, `style` | Applied to the host `div`. Default style: `height: 100%` |

The `ref` exposes `zoomIn()`, `zoomOut()`, `zoomReset()`, `close()`, `download()`, `print()`, `openSearch(query?)`,
`closeSearch()` and `viewer` (the underlying viewer instance).

## Options

The viewer is view only by default: no download, no printing, no copying. Search inside the file is on.

| Option | Default | |
| --- | --- | --- |
| `search` | `true` | Search inside the file: toolbar button and Ctrl/Cmd+F, matches highlighted |
| `download` | `false` | Toolbar button that saves the file |
| `print` | `false` | Toolbar button that prints the file |
| `allowCopy` | `false` | Text selection and copying |
| `suppressSaveUi` | `true` | No context menu, no dragging content out |
| `links` | `'new-tab'` | Links inside files: `'new-tab'` or `'none'` |
| `toolbar` | `true` | Top bar with the file name, pages and zoom |
| `uiLanguage`, `labels` | — | Pin the interface language; your own strings |
| `passwordPrompt` | `true` | Ask for the password of a protected file |
| `pdf.assetsUrl` | — | Folder with PDF.js assets |

All options: [API reference](https://github.com/tbask/any-viewer/blob/main/docs/api.md#createviewercontainer-options).

## PDF.js assets

PDFs with non-embedded fonts, CJK text or JPEG 2000 / JBIG2 images need the PDF.js assets. Copy
`node_modules/any-viewer/dist/pdfjs` to your public folder and pass its URL as `options.pdf.assetsUrl`.

## About this package

The component lives in the main package and is also available as `any-viewer/react`; this package re-exports it,
so both imports give the same component. `any-viewer` is a peer dependency: install the matching version
(`any-viewer-react` 0.12 works with `any-viewer` 0.12).

Next.js and other SSR frameworks: the component touches the DOM only in effects, so use it from a client
component (`'use client'`). React Native has no DOM: use the
[WebView host page](https://github.com/tbask/any-viewer/blob/main/docs/flutter.md#react-native).

Full guide: [docs/react.md](https://github.com/tbask/any-viewer/blob/main/docs/react.md).

## License

MIT
