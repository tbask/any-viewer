/**
 * Search in rendered content (text, documents, slides, archive lists): every match is wrapped in a `<mark>`.
 *
 * Text is matched across inline elements — a word that is half bold is still found — but never across
 * paragraphs, table cells or lines. Only text nodes are touched, and clearing the search puts them back
 * exactly as they were.
 */
import { foldText, MAX_MATCHES } from '../core/search';
import type { RendererSearch, SearchResult } from './types';

const XHTML = 'http://www.w3.org/1999/xhtml';
/** Elements that continue the line they are in; everything else starts a new run of text. */
const INLINE = new Set(['SPAN', 'A', 'B', 'I', 'U', 'S', 'EM', 'STRONG', 'SUB', 'SUP', 'SMALL', 'CODE', 'FONT', 'MARK']);
const SKIPPED = new Set(['STYLE', 'SCRIPT', 'TEMPLATE', 'BUTTON']);

interface Piece {
  node: Text;
  from: number;
  to: number;
  match: number;
}

/** Scrolls `scroller` so that `target` is visible, without moving anything outside the viewer. */
export function revealIn(scroller: HTMLElement, target: Element): void {
  const r = target.getBoundingClientRect();
  const s = scroller.getBoundingClientRect();
  const margin = 24;
  if (r.top < s.top + margin || r.bottom > s.bottom - margin) scroller.scrollTop += r.top + r.height / 2 - (s.top + s.height / 2);
  if (r.left < s.left + margin || r.right > s.right - margin) scroller.scrollLeft += r.left + r.width / 2 - (s.left + s.width / 2);
}

export function createDomSearch(root: HTMLElement, scroller: HTMLElement): RendererSearch {
  /** The `<mark>` elements of every match: a match that crosses inline elements has several. */
  let marks: HTMLElement[][] = [];
  let current = -1;
  let revealTicket = 0;

  const clear = () => {
    const parents = new Set<Node>();
    for (const pieces of marks) {
      for (const mark of pieces) {
        const parent = mark.parentNode;
        if (!parent) continue;
        mark.replaceWith(...Array.from(mark.childNodes));
        parents.add(parent);
      }
    }
    // Joins the text nodes that were split around the marks.
    for (const parent of parents) parent.normalize();
    marks = [];
    current = -1;
    revealTicket++;
  };

  const collect = (needle: string): Piece[] => {
    const pieces: Piece[] = [];
    let total = 0;
    let run: Text[] = [];
    const flush = () => {
      if (!run.length) return;
      const nodes = run;
      run = [];
      if (total >= MAX_MATCHES) return;
      const starts: number[] = [];
      let text = '';
      for (const node of nodes) {
        starts.push(text.length);
        text += node.data;
      }
      if (text.length < needle.length) return;
      const folded = foldText(text);
      let k = 0;
      let at = folded.indexOf(needle);
      while (at >= 0 && total < MAX_MATCHES) {
        const end = at + needle.length;
        while (k + 1 < nodes.length && starts[k + 1] <= at) k++;
        for (let j = k; j < nodes.length && starts[j] < end; j++) {
          const from = Math.max(0, at - starts[j]);
          const to = Math.min(nodes[j].data.length, end - starts[j]);
          if (to > from) pieces.push({ node: nodes[j], from, to, match: total });
        }
        total++;
        at = folded.indexOf(needle, end);
      }
    };
    const walk = (parent: Node) => {
      for (let node = parent.firstChild; node; node = node.nextSibling) {
        if (node.nodeType === 3) {
          if ((node as Text).data) run.push(node as Text);
          continue;
        }
        if (node.nodeType !== 1) continue;
        const element = node as Element;
        // Charts and formulas are drawings: their text is not part of the reading flow.
        if (element.namespaceURI !== XHTML || SKIPPED.has(element.tagName)) {
          flush();
          continue;
        }
        if (INLINE.has(element.tagName)) walk(element);
        else {
          flush();
          walk(element);
          flush();
        }
      }
    };
    walk(root);
    flush();
    return pieces;
  };

  const wrap = (pieces: Piece[]) => {
    marks = [];
    const doc = root.ownerDocument;
    // Pieces come in document order; within one text node they are wrapped from the end, so earlier offsets stay valid.
    for (let i = 0; i < pieces.length; ) {
      let j = i;
      while (j + 1 < pieces.length && pieces[j + 1].node === pieces[i].node) j++;
      const made: [number, HTMLElement][] = [];
      for (let p = j; p >= i; p--) {
        const { node, from, to, match } = pieces[p];
        if (to < node.data.length) node.splitText(to);
        const middle = from > 0 ? node.splitText(from) : node;
        const mark = doc.createElement('mark');
        mark.className = 'fv-hit';
        middle.replaceWith(mark);
        mark.appendChild(middle);
        made.push([match, mark]);
      }
      for (let p = made.length - 1; p >= 0; p--) (marks[made[p][0]] ??= []).push(made[p][1]);
      i = j + 1;
    }
  };

  /** The first match that is not above the visible part: the search continues from where the reader is. */
  const firstVisible = (): number => {
    if (!marks.length) return -1;
    const top = scroller.getBoundingClientRect().top;
    let lo = 0;
    let hi = marks.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (marks[mid][0].getBoundingClientRect().bottom < top) lo = mid + 1;
      else hi = mid;
    }
    return marks[lo][0].getBoundingClientRect().bottom < top ? 0 : lo;
  };

  return {
    find(query: string): Promise<SearchResult> {
      clear();
      const needle = foldText(query);
      if (!needle) return Promise.resolve({ total: 0, start: -1 });
      wrap(collect(needle));
      return Promise.resolve({ total: marks.length, start: firstVisible(), capped: marks.length >= MAX_MATCHES });
    },
    select(index: number): void {
      for (const mark of marks[current] ?? []) mark.classList.remove('fv-hit-current');
      current = index;
      const pieces = marks[index];
      if (!pieces) return;
      for (const mark of pieces) mark.classList.add('fv-hit-current');
      // Content that is off screen is laid out lazily, so the first jump can land slightly off: look again.
      const ticket = ++revealTicket;
      let tries = 3;
      const reveal = () => {
        if (ticket !== revealTicket || !pieces[0].isConnected) return;
        revealIn(scroller, pieces[0]);
        if (tries-- > 0 && typeof requestAnimationFrame === 'function') requestAnimationFrame(reveal);
      };
      reveal();
    },
  };
}
