import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatColor, formatValue, createLocale } from '../src/core/numfmt';
import { parseHtml } from '../src/formats/html';
import { openWorkbook } from '../src/formats/tables';
import { sandboxDocument, withPolicy } from '../src/renderers/sandbox';

describe('html pages built by scripts', () => {
  it('a page with scripts and no text of its own is marked as scripted', () => {
    const app = '<!DOCTYPE html><html><head><title>Report</title><script>var x = "<body><p>not markup</p></body>";</script></head><body><div id="root"></div><noscript>Enable JavaScript</noscript><script>render()</script></body></html>';
    const model = parseHtml(app);
    expect(model.blocks).toHaveLength(0);
    expect(model.scripted).toBe(true);
  });

  it('an ordinary page is not: neither one with text and a script, nor an empty one without scripts', () => {
    const article = `<html><body><h1>Title</h1><p>${'Readable text. '.repeat(30)}</p><script>track()</script></body></html>`;
    expect(parseHtml(article).scripted).toBeUndefined();
    expect(parseHtml('<html><body><div></div></body></html>').scripted).toBeUndefined();
  });

  it('the policy goes before everything in the file and after its doctype', () => {
    const page = withPolicy('<!-- saved -->\n<!DOCTYPE html><html><head><script>go()</script></head></html>', true);
    expect(page.indexOf('<!DOCTYPE html>')).toBeLessThan(page.indexOf('Content-Security-Policy'));
    expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.indexOf('go()'));
    expect(withPolicy('<p>quirks</p>', true).startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true);
  });

  it('the policy closes the network and the frame cannot be navigated away', () => {
    const page = withPolicy('<p>x</p>', true);
    const policy = /content="([^"]*)"/.exec(page)![1];
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-src 'none'");
    expect(policy).toContain("form-action 'none'");
    expect(policy).not.toMatch(/https?:|\*/);
    expect(policy).not.toContain('connect-src');
  });

  it('the file is escaped into the inner frame of our own document', () => {
    const doc = sandboxDocument('<p title="a&b">"quoted"</p>', true);
    expect(doc).toContain('<iframe sandbox="allow-scripts"');
    expect(doc).not.toContain('allow-same-origin');
    expect(doc).toContain('&quot;quoted&quot;');
    expect(doc).toContain('title=&quot;a&amp;b&quot;');
    // Only our own attribute quotes are left unescaped: the file cannot close the srcdoc attribute.
    const srcdoc = /srcdoc="([^"]*)"/.exec(doc)![1];
    expect(doc.endsWith(`srcdoc="${srcdoc}"></iframe>`)).toBe(true);
  });

  it('text selection is switched off inside the page unless copying is allowed', () => {
    expect(withPolicy('<p>x</p>', false)).toContain('user-select:none');
    expect(withPolicy('<p>x</p>', true)).not.toContain('user-select:none');
  });
});

describe('number format colours', () => {
  const locale = createLocale('ru-RU');

  it('a section colour applies to the numbers of that section only', () => {
    const code = '#,##0.00;[Red]\\-#,##0.00';
    expect(formatColor(-2500.5, code)).toBe('#ff0000');
    expect(formatColor(2500.5, code)).toBeUndefined();
    expect(formatColor(0, code)).toBeUndefined();
    expect(formatValue(-2500.5, code, locale)).toBe('-2 500,50');
  });

  it('named colours, palette colours and conditions', () => {
    expect(formatColor(5, '[Blue]0;[Red]-0')).toBe('#0000ff');
    expect(formatColor(5, '[Color 3]0')).toBe('#ff0000');
    expect(formatColor(1500, '[Green][>=1000]0;[Red]0')).toBe('#00ff00');
    expect(formatColor(15, '[Green][>=1000]0;[Red]0')).toBe('#ff0000');
    expect(formatColor(5, '0.00')).toBeUndefined();
    expect(formatColor(5, '[$-419]0.00')).toBeUndefined();
    expect(formatColor(5, undefined)).toBeUndefined();
  });

  it('xlsx and xls: negative numbers of a "red" format are red, the rest keep the cell colour', async () => {
    for (const format of ['xlsx', 'xls'] as const) {
      const bytes = readFileSync(new URL(`./fixtures/office/excel-features.${format}`, import.meta.url));
      const workbook = await openWorkbook(format, new Blob([bytes]), { maxRows: 1000, lang: 'ru-RU' });
      const sheet = await workbook.openSheet(1);
      const block = sheet.getRows(0, 30);
      const colorOf = (code: string, col: number) => {
        const row = block.rows.findIndex((cells) => cells?.[0] === code);
        return sheet.meta.styles?.[block.styles?.[row]?.[col] ?? 0]?.color;
      };
      expect(colorOf('[X07-14]', 2), format).toBe('#ff0000');
      expect(colorOf('[X07-05]', 3), format).toBe('#ff0000');
      expect(colorOf('[X07-04]', 3), format).toBeUndefined();
      expect(colorOf('[X07-15]', 2), format).toBeUndefined();
    }
  });
});
