import { describe, expect, it } from 'vitest';
import { findAll, findCells, foldText, MAX_MATCHES } from '../src/core/search';
import { openCsv } from '../src/core/table-source';

describe('search: text folding', () => {
  it('ignores case, kinds of spaces and ё/е, and keeps the length', () => {
    expect(foldText('Hello World')).toBe('hello world');
    expect(foldText('ПРИВЕТ, Ёжик')).toBe('привет, ежик');
    expect(foldText('a b\tc d')).toBe('a b c d');
    expect(foldText('Қазақстан ӘЛЕМ')).toBe('қазақстан әлем');
    for (const text of ['İstanbul İİ', 'Straße', 'ǅ', 'a😀B', '']) expect(foldText(text).length, text).toBe(text.length);
  });

  it('a character whose lower case is longer does not shift what follows it', () => {
    const text = 'İİ needle';
    expect(findAll(foldText(text), foldText('NEEDLE'))).toEqual([text.indexOf('needle')]);
  });
});

describe('search: occurrences', () => {
  it('finds every occurrence without overlaps', () => {
    expect(findAll('abcabcabc', 'abc')).toEqual([0, 3, 6]);
    expect(findAll('aaaa', 'aa')).toEqual([0, 2]);
    expect(findAll('abc', '')).toEqual([]);
    expect(findAll('abc', 'x')).toEqual([]);
  });

  it('stops at the limit', () => {
    expect(findAll('a'.repeat(100), 'a', 7)).toHaveLength(7);
    expect(findAll('a'.repeat(MAX_MATCHES + 50), 'a')).toHaveLength(MAX_MATCHES);
  });
});

describe('search: table cells', () => {
  const csv = (text: string) => openCsv(new TextEncoder().encode(text), { maxRows: 100_000 }).openSheet(0);

  it('returns the cells that contain the text, in reading order', async () => {
    const sheet = await csv('Name;City\nАлёна;Алматы\nBob;almaty\nalmaz;Paris\n');
    const hits = findCells((a, b) => sheet.getRows(a, b), sheet.meta.rowCount, foldText('ALMA'));
    expect(hits).toEqual([2, 1, 3, 0]);
    expect(findCells((a, b) => sheet.getRows(a, b), sheet.meta.rowCount, foldText('алена'))).toEqual([1, 0]);
    expect(findCells((a, b) => sheet.getRows(a, b), sheet.meta.rowCount, '')).toEqual([]);
  });

  it('reads a long sheet in blocks and stops at the limit', async () => {
    const rows = Array.from({ length: 5000 }, (_, i) => `row ${i},x`);
    const sheet = await csv(rows.join('\n'));
    const all = findCells((a, b) => sheet.getRows(a, b), sheet.meta.rowCount, 'row 4999');
    expect(all).toEqual([4999, 0]);
    const some = findCells((a, b) => sheet.getRows(a, b), sheet.meta.rowCount, 'row', 10);
    expect(some).toHaveLength(20);
    expect(some.slice(-2)).toEqual([9, 0]);
  });
});
