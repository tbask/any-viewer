/**
 * Text search inside an opened file: the part that does not touch the DOM.
 *
 * Matching ignores case, treats every kind of space as a space and "ё" as "е". Folding keeps the length of
 * the string, so an offset in the folded text is the same offset in the original.
 */

/** At most this many matches are found and highlighted; the counter then shows "5000+". */
export const MAX_MATCHES = 5000;

const SPACES = /[\t   -   　]/g;

/** Lower case of the same length: a character whose lower case is longer (İ) is kept as it is. */
function lowerSameLength(text: string): string {
  const lower = text.toLowerCase();
  if (lower.length === text.length) return lower;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i].toLowerCase();
    out += ch.length === 1 ? ch : text[i];
  }
  return out;
}

/** Brings text to the form in which it is compared. The result has the length of the argument. */
export function foldText(text: string): string {
  return lowerSameLength(text).replace(SPACES, ' ').replace(/ё/g, 'е');
}

/** Start offsets of the non-overlapping occurrences of `needle` in `haystack` (both already folded). */
export function findAll(haystack: string, needle: string, limit = MAX_MATCHES): number[] {
  const found: number[] = [];
  if (!needle) return found;
  let at = haystack.indexOf(needle);
  while (at >= 0 && found.length < limit) {
    found.push(at);
    at = haystack.indexOf(needle, at + needle.length);
  }
  return found;
}

/**
 * Cells of a sheet that contain the folded `needle`, as a flat list of row and column pairs in reading order.
 * Rows are read in blocks so that a sheet of several hundred thousand rows is never copied whole.
 */
export function findCells(
  getRows: (start: number, end: number) => { rows: (string[] | undefined)[] },
  rowCount: number,
  needle: string,
  limit = MAX_MATCHES,
): number[] {
  const hits: number[] = [];
  if (!needle) return hits;
  const BLOCK = 2000;
  for (let start = 0; start < rowCount; start += BLOCK) {
    const { rows } = getRows(start, Math.min(rowCount, start + BLOCK));
    for (let i = 0; i < rows.length; i++) {
      const cells = rows[i];
      if (!cells) continue;
      for (let c = 0; c < cells.length; c++) {
        const value = cells[c];
        if (!value || value.length < needle.length || !foldText(value).includes(needle)) continue;
        hits.push(start + i, c);
        if (hits.length >= limit * 2) return hits;
      }
    }
  }
  return hits;
}
