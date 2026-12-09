/**
 * Reader of draw.io (diagrams.net) diagrams: `.drawio`, `.dio` and the same XML under `.xml`.
 *
 * The file is `<mxfile>` with one `<diagram>` per page. A page is an `<mxGraphModel>`, written either as XML
 * or as text: the XML deflated, then base64, the whole URL-encoded before deflating. The model is a flat list of
 * cells — vertices and edges — each with a geometry and a style string (`key=value;key=value`), as described
 * in the mxGraph documentation (mxGraph and draw.io are published under the Apache License 2.0).
 *
 * Every page becomes a canvas of the common presentation model, so diagrams share the slide renderer.
 * What is simplified:
 * - connectors are routed by simple rules (straight, one or two elbows, through the waypoints of the file),
 *   not by the router of draw.io, so their path may differ from the original;
 * - a shape whose outline is stored in the file (`shape=stencil(…)`, as in diagrams imported from Visio) is
 *   drawn from that outline;
 * - shapes of the draw.io stencil libraries (`mxgraph.aws4.*`, `mxgraph.cisco.*` and so on) are not part of
 *   this package: such a shape is drawn as a rectangle with its label;
 * - line ends other than arrows (circles, diamonds, crow's feet) are not drawn.
 */
import type { DocImage, Inline, RunStyle } from '../core/docmodel';
import { inflateRaw } from '../core/inflate';
import type { Slide, SlidePara, SlideShape, SlidesModel } from '../core/slidemodel';
import { attr, child, childrenOf, parseXml, textContent, type XmlNode } from '../core/xml';
import { parseHtmlTree } from './html';

const MAX_PAGES = 200;
const MAX_CELLS = 20_000;
const MAX_PAGE_XML = 64 * 1024 * 1024;
const PAGE_MARGIN = 24;
/** Sizes in a diagram are pixels; the model keeps font sizes in points. */
const PX_TO_PT = 0.75;

type Style = Record<string, string>;
interface Pt {
  x: number;
  y: number;
}
interface Rect extends Pt {
  w: number;
  h: number;
}

interface Cell {
  id: string;
  parent?: string;
  value: string;
  style: Style;
  /** Style names without a value: `ellipse`, `swimlane`, `text`, `edgeLabel`. */
  names: string[];
  vertex: boolean;
  edge: boolean;
  source?: string;
  target?: string;
  hidden: boolean;
  collapsed: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  relative: boolean;
  points: Pt[];
  sourcePoint?: Pt;
  targetPoint?: Pt;
  offset?: Pt;
}

const num = (value: string | undefined, fallback = 0): number => {
  const n = value === undefined ? NaN : Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const NAMED_COLORS: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080',
  gray: '#808080', grey: '#808080', silver: '#c0c0c0', cyan: '#00ffff', magenta: '#ff00ff', pink: '#ffc0cb', brown: '#a52a2a', lightgray: '#d3d3d3',
  lightgrey: '#d3d3d3', darkgray: '#a9a9a9', darkgrey: '#a9a9a9', navy: '#000080', teal: '#008080', maroon: '#800000', lime: '#00ff00', olive: '#808000',
};

/** A colour of a style as #rrggbb. `none` gives undefined; a missing or "default" value gives the fallback. */
export function drawioColor(value: string | undefined, fallback?: string): string | undefined {
  if (value === undefined) return fallback;
  let v = value.trim();
  // light-dark(a, b): the colour for the light theme is taken.
  const themed = /^light-dark\(\s*([^,]+),/i.exec(v);
  if (themed) v = themed[1].trim();
  const lower = v.toLowerCase();
  if (lower === 'default' || lower === 'inherit' || lower === '') return fallback;
  if (lower === 'none' || lower === 'transparent') return undefined;
  if (/^#[0-9a-f]{6}$/.test(lower)) return lower;
  if (/^#[0-9a-f]{8}$/.test(lower)) return lower.slice(0, 7);
  if (/^#[0-9a-f]{3}$/.test(lower)) return `#${lower[1]}${lower[1]}${lower[2]}${lower[2]}${lower[3]}${lower[3]}`;
  if (/^[0-9a-f]{6}$/.test(lower)) return `#${lower}`;
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(lower);
  if (rgb) return `#${[rgb[1], rgb[2], rgb[3]].map((c) => Math.min(255, Number(c)).toString(16).padStart(2, '0')).join('')}`;
  return NAMED_COLORS[lower] ?? fallback;
}

export function parseStyle(text: string | undefined): { style: Style; names: string[] } {
  const style: Style = {};
  const names: string[] = [];
  for (const part of (text ?? '').split(';')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    if (eq < 0) names.push(part.trim());
    else style[part.slice(0, eq).trim()] = part.slice(eq + 1);
  }
  return { style, names };
}

function base64Bytes(text: string): Uint8Array {
  const binary = atob(text.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The graph model of a page: given as XML, or deflated and base64-encoded. */
export function pageModel(diagram: XmlNode): XmlNode | undefined {
  const direct = child(diagram, 'mxGraphModel');
  if (direct) return direct;
  const text = textContent(diagram).trim();
  if (!text) return undefined;
  const xml = decodeURIComponent(new TextDecoder().decode(inflateRaw(base64Bytes(text), undefined, MAX_PAGE_XML)));
  return parseXml(xml);
}

function readPoint(node: XmlNode | undefined): Pt | undefined {
  return node ? { x: num(attr(node, 'x')), y: num(attr(node, 'y')) } : undefined;
}

function readCells(model: XmlNode): Cell[] {
  const cells: Cell[] = [];
  for (const node of childrenOf(child(model, 'root'))) {
    // A cell with custom properties is wrapped: the wrapper carries the id and the label.
    const wrapped = node.name === 'UserObject' || node.name === 'object';
    const cell = wrapped ? child(node, 'mxCell') : node.name === 'mxCell' ? node : undefined;
    if (!cell) continue;
    const id = attr(wrapped ? node : cell, 'id');
    if (id === undefined) continue;
    const geometry = child(cell, 'mxGeometry');
    const point = (name: string) => readPoint(childrenOf(geometry, 'mxPoint').find((p) => attr(p, 'as') === name));
    const { style, names } = parseStyle(attr(cell, 'style'));
    cells.push({
      id,
      parent: attr(cell, 'parent'),
      value: (wrapped ? attr(node, 'label') : attr(cell, 'value')) ?? '',
      style,
      names,
      vertex: attr(cell, 'vertex') === '1',
      edge: attr(cell, 'edge') === '1',
      source: attr(cell, 'source'),
      target: attr(cell, 'target'),
      hidden: attr(cell, 'visible') === '0',
      collapsed: attr(cell, 'collapsed') === '1',
      x: num(attr(geometry, 'x')),
      y: num(attr(geometry, 'y')),
      w: num(attr(geometry, 'width')),
      h: num(attr(geometry, 'height')),
      relative: attr(geometry, 'relative') === '1',
      points: childrenOf(childrenOf(geometry, 'Array').find((a) => attr(a, 'as') === 'points'), 'mxPoint').map((p) => readPoint(p)!),
      sourcePoint: point('sourcePoint'),
      targetPoint: point('targetPoint'),
      offset: point('offset'),
    });
    if (cells.length >= MAX_CELLS) break;
  }
  return cells;
}

// ----- labels -----

const BLOCK_TAGS = new Set(['div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'table', 'tr', 'blockquote', 'pre', 'hr']);
const FONT_SIZES = [7.5, 7.5, 10, 12, 13.5, 18, 24, 36];

function cssSize(value: string, current: number): number | undefined {
  const m = /^([\d.]+)\s*(px|pt|em|rem|%)?$/.exec(value.trim());
  if (!m) return undefined;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const size = m[2] === 'pt' ? n : m[2] === 'em' || m[2] === 'rem' ? n * current : m[2] === '%' ? (n / 100) * current : n * PX_TO_PT;
  return Math.min(300, Math.max(3, size));
}

/** The formatting an element adds to its text: tags of old HTML and the inline style. */
function elementStyle(node: XmlNode, base: RunStyle): { s: RunStyle; align?: SlidePara['align'] } {
  const s: RunStyle = { ...base };
  let align: SlidePara['align'];
  const name = node.name;
  if (name === 'b' || name === 'strong' || /^h[1-6]$/.test(name)) s.b = 1;
  if (name === 'i' || name === 'em') s.i = 1;
  if (name === 'u') s.u = 1;
  if (name === 's' || name === 'strike' || name === 'del') s.s = 1;
  if (name === 'sup' || name === 'sub') s.va = name;
  if (name === 'h1') s.size = (base.size ?? 9) * 2;
  if (name === 'h2') s.size = (base.size ?? 9) * 1.5;
  if (name === 'h3') s.size = (base.size ?? 9) * 1.17;
  if (name === 'font') {
    const color = drawioColor(node.attrs.color);
    if (color) s.color = color;
    if (node.attrs.face) s.font = node.attrs.face.split(',')[0].replace(/["']/g, '').trim();
    const size = Number(node.attrs.size);
    if (size >= 1 && size <= 7) s.size = FONT_SIZES[size];
  }
  const alignAttr = (node.attrs.align ?? '').toLowerCase();
  if (alignAttr === 'left' || alignAttr === 'center' || alignAttr === 'right') align = alignAttr;
  for (const rule of (node.attrs.style ?? '').split(';')) {
    const colon = rule.indexOf(':');
    if (colon < 0) continue;
    const key = rule.slice(0, colon).trim().toLowerCase();
    const value = rule.slice(colon + 1).trim();
    const lower = value.toLowerCase();
    if (key === 'color') {
      // Fully transparent text is not there for the reader.
      if (/^(transparent|rgba\([^)]*,\s*0(\.0+)?\s*\))$/.test(lower)) s.hide = 1;
      else s.color = drawioColor(value, s.color);
    }
    else if (key === 'background-color' || key === 'background') {
      const bg = drawioColor(value);
      if (bg) s.bg = bg;
    } else if (key === 'font-size') {
      if (/^0(\.0+)?(px|pt|em|rem|%)?$/.test(lower)) s.hide = 1;
      else s.size = cssSize(lower, s.size ?? 9) ?? s.size;
    } else if ((key === 'display' && lower === 'none') || (key === 'visibility' && lower === 'hidden') || (key === 'opacity' && Number(lower) === 0)) s.hide = 1;
    else if (key === 'font-weight') s.b = lower === 'bold' || lower === 'bolder' || Number(lower) >= 600 ? 1 : 0;
    else if (key === 'font-style') s.i = lower === 'italic' || lower === 'oblique' ? 1 : 0;
    else if (key === 'text-decoration' || key === 'text-decoration-line') {
      if (lower.includes('underline')) s.u = 1;
      if (lower.includes('line-through')) s.s = 1;
    } else if (key === 'font-family') s.font = value.split(',')[0].replace(/["']/g, '').trim() || s.font;
    else if (key === 'text-align' && (lower === 'left' || lower === 'center' || lower === 'right')) align = lower;
  }
  return { s, align };
}

/** Top and bottom margin of a `<p>` in points: from its style, otherwise one line each. */
function paragraphMargins(style: string | undefined, size: number): [number, number] {
  let top = size;
  let bottom = size;
  const length = (value: string): number | undefined => {
    const v = value.trim().toLowerCase();
    if (v === 'auto' || /^0(px|pt|em|rem|%)?$/.test(v)) return 0;
    return cssSize(v, size) ?? undefined;
  };
  for (const rule of (style ?? '').split(';')) {
    const colon = rule.indexOf(':');
    if (colon < 0) continue;
    const key = rule.slice(0, colon).trim().toLowerCase();
    const value = rule.slice(colon + 1).trim();
    if (key === 'margin') {
      const parts = value.split(/\s+/);
      top = length(parts[0]) ?? top;
      bottom = length(parts[2] ?? parts[0]) ?? bottom;
    } else if (key === 'margin-top') top = length(value) ?? top;
    else if (key === 'margin-bottom') bottom = length(value) ?? bottom;
  }
  return [top, bottom];
}

/** A label as paragraphs. With `html=1` the label is HTML: its text and simple formatting are kept, nothing else. */
export function labelParas(value: string, html: boolean, base: RunStyle, align: SlidePara['align']): SlidePara[] {
  const paras: SlidePara[] = [];
  let runs: Inline[] = [];
  let currentAlign = align;
  const flush = (force = false) => {
    if (runs.length || force) paras.push({ runs, align: currentAlign });
    runs = [];
  };
  if (!html) {
    for (const line of value.split('\n')) {
      if (line) runs.push({ k: 'text', text: line, s: base });
      flush(true);
    }
  } else {
    const walk = (node: XmlNode, s: RunStyle, href: string | undefined) => {
      if (node.name === '#text') {
        // Runs of ordinary white space collapse; a no-break space stays and keeps its words on one line.
        const text = node.text.replace(/[ \t\r\n\f]+/g, ' ');
        if (text === ' ' && !runs.length) return;
        if (text && !s.hide) runs.push(href ? { k: 'text', text, s, href } : { k: 'text', text, s });
        return;
      }
      if (node.name === 'br') {
        flush(true);
        return;
      }
      if (node.name === 'script' || node.name === 'style' || node.name === 'img' || node.name === 'head' || node.name === 'title') return;
      const own = elementStyle(node, s);
      const block = BLOCK_TAGS.has(node.name);
      const outerAlign = currentAlign;
      const firstPara = paras.length;
      if (block) {
        flush();
        if (own.align) currentAlign = own.align;
        if (node.name === 'li') runs.push({ k: 'text', text: '• ', s: own.s });
      }
      const link = node.name === 'a' && node.attrs.href ? node.attrs.href : href;
      for (const c of node.children) walk(c, own.s, link);
      if (node.name === 'td' || node.name === 'th') runs.push({ k: 'text', text: '  ', s: own.s });
      if (block) {
        flush();
        currentAlign = outerAlign;
        // The height of a line follows the font size of the block itself, when its style sets one.
        if (own.s.size !== undefined && own.s.size !== s.size) for (let i = firstPara; i < paras.length; i++) paras[i].size ??= own.s.size;
        // A paragraph has the margins a browser gives it — one line above and below — unless its style says otherwise.
        if (node.name === 'p' && paras.length > firstPara) {
          const [top, bottom] = paragraphMargins(node.attrs.style, own.s.size ?? 9);
          if (top) paras[firstPara].mt = Math.max(paras[firstPara].mt ?? 0, top);
          if (bottom) paras[paras.length - 1].mb = bottom;
        }
      }
    };
    walk(parseHtmlTree(value.replace(/&nbsp;/gi, '&#160;')), base, undefined);
    flush();
  }
  // Margins of neighbouring paragraphs overlap, as in a browser: the larger of the two is the gap.
  for (let i = 1; i < paras.length; i++) {
    const gap = Math.max(paras[i - 1].mb ?? 0, paras[i].mt ?? 0);
    delete paras[i - 1].mb;
    if (gap) paras[i].mt = gap;
    else delete paras[i].mt;
  }
  // Spaces at the edges of a line are not shown; an empty line keeps its height.
  for (const para of paras) {
    const first = para.runs[0];
    if (first?.k === 'text') first.text = first.text.replace(/^ +/, '');
    const last = para.runs[para.runs.length - 1];
    if (last?.k === 'text') last.text = last.text.replace(/ +$/, '');
    para.runs = para.runs.filter((r) => r.k !== 'text' || r.text !== '');
    if (!para.runs.length) para.runs.push({ k: 'text', text: ' ', s: base });
  }
  const blank = (p: SlidePara) => p.runs.length === 1 && p.runs[0].k === 'text' && p.runs[0].text === ' ';
  // Empty lines around the text are kept: they are how a label is pushed below or above an icon.
  return paras.every(blank) ? [] : paras;
}

function textStyle(style: Style, defaultSize = 12): RunStyle {
  const s: RunStyle = { size: Math.min(300, Math.max(3, num(style.fontSize, defaultSize) * PX_TO_PT)), color: drawioColor(style.fontColor, '#000000') ?? '#000000' };
  const bits = num(style.fontStyle);
  if (bits & 1) s.b = 1;
  if (bits & 2) s.i = 1;
  if (bits & 4) s.u = 1;
  if (bits & 8) s.s = 1;
  if (style.fontFamily) s.font = style.fontFamily;
  const bg = drawioColor(style.labelBackgroundColor);
  if (bg) s.bg = bg;
  return s;
}

// ----- outlines -----

type Path = (string | number)[];

/** An ellipse as four curves; coordinates are fractions of the shape frame. */
function ellipsePath(cx: number, cy: number, rx: number, ry: number): Path {
  const k = 0.5523;
  return [
    'M', cx - rx, cy,
    'C', cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry,
    'C', cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy,
    'C', cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry,
    'C', cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy,
    'Z',
  ];
}

/** Turns an outline drawn for the default direction (east) to the direction of the style. */
function turned(path: Path, direction: string | undefined): Path {
  if (direction !== 'south' && direction !== 'west' && direction !== 'north') return path;
  const out: Path = [];
  for (let i = 0; i < path.length; i++) {
    const item = path[i];
    if (typeof item === 'string') {
      out.push(item);
      continue;
    }
    const x = item;
    const y = path[++i] as number;
    if (direction === 'south') out.push(1 - y, x);
    else if (direction === 'west') out.push(1 - x, 1 - y);
    else out.push(y, 1 - x);
  }
  return out;
}

/**
 * A generic picture for an icon of a stencil library, chosen by the words in its name. The libraries themselves
 * are not part of this package, so a database is drawn as a cylinder, a server as a box with slots, and so on.
 */
function genericIcon(name: string): Partial<SlideShape> | undefined {
  if (/cloud/.test(name)) return { geom: 'cloud' };
  if (/sql|database|\bdb\b|_db|storage|redis|cache|elasticsearch|bucket|dynamo|mongo|datastore/.test(name)) return { geom: 'can' };
  if (/firewall/.test(name)) {
    // A wall of bricks.
    return { path: ['M', 0, 0, 'L', 1, 0, 'L', 1, 1, 'L', 0, 1, 'Z', 'M', 0, 0.33, 'L', 1, 0.33, 'M', 0, 0.67, 'L', 1, 0.67, 'M', 0.5, 0, 'L', 0.5, 0.33, 'M', 0.25, 0.33, 'L', 0.25, 0.67, 'M', 0.75, 0.33, 'L', 0.75, 0.67, 'M', 0.5, 0.67, 'L', 0.5, 1] };
  }
  if (/server|host|instance|rack|ec2|compute|vm\b|virtual_machine|node/.test(name)) {
    // A box with two slots and a light.
    return { path: ['M', 0.15, 0, 'L', 0.85, 0, 'L', 0.85, 1, 'L', 0.15, 1, 'Z', 'M', 0.28, 0.15, 'L', 0.72, 0.15, 'M', 0.28, 0.28, 'L', 0.72, 0.28, ...ellipsePath(0.5, 0.8, 0.06, 0.05)] };
  }
  if (/router|switch|gateway|load_?balancer|hub/.test(name)) return { shape: 'ellipse' };
  if (/user|person|actor|client|people/.test(name)) return { path: [...ellipsePath(0.5, 0.2, 0.2, 0.2), 'M', 0, 1, 'C', 0, 0.55, 0.2, 0.42, 0.5, 0.42, 'C', 0.8, 0.42, 1, 0.55, 1, 1, 'Z'] };
  return undefined;
}

const RECT: Path = ['M', 0, 0, 'L', 1, 0, 'L', 1, 1, 'L', 0, 1, 'Z'];

/** Shapes of the flowchart set that have a counterpart among the outlines the viewer draws. */
const FLOWCHART: Record<string, Partial<SlideShape>> = {
  decision: { geom: 'diamond' }, terminator: { geom: 'flowChartTerminator' }, document: { geom: 'flowChartDocument' }, data: { geom: 'parallelogram' },
  process: { shape: 'rect' }, preparation: { geom: 'hexagon' }, database: { geom: 'can' }, direct_data: { geom: 'can' }, stored_data: { shape: 'round' },
  start_1: { shape: 'ellipse' }, start_2: { shape: 'ellipse' }, 'on-page_reference': { shape: 'ellipse' }, or: { shape: 'ellipse' }, summing_function: { shape: 'ellipse' },
  merge_or_storage: { geom: 'flowChartMerge' }, extract_or_measurement: { geom: 'triangle' }, manual_operation: { geom: 'trapezoid', flipV: true },
  display: { shape: 'round' }, delay: { shape: 'round' }, card: { geom: 'snip1Rect' }, annotation_1: { shape: 'rect' }, annotation_2: { shape: 'rect' },
};

interface Outline {
  look: Partial<SlideShape>;
  /** The shape is drawn in a simplified form. */
  rough?: boolean;
}

/** The outline of a vertex by its shape name. `w` and `h` are needed for parts measured in pixels. */
function outline(kind: string, style: Style, w: number, h: number): Outline {
  const fx = (px: number) => Math.min(0.5, px / Math.max(w, 1));
  const fy = (px: number) => Math.min(0.5, px / Math.max(h, 1));
  const dir = style.direction;
  switch (kind) {
    case 'rectangle':
    case 'label':
    case 'text':
    case 'group':
    case 'edgeLabel':
    case 'image':
    case 'table':
    case 'tableRow':
    case 'mxgraph.basic.rect':
      return { look: { shape: style.rounded === '1' ? 'round' : 'rect' } };
    case 'ellipse':
    case 'doubleEllipse':
    case 'lineEllipse':
    case 'orEllipse':
    case 'sumEllipse':
    case 'endState':
    case 'startState':
      return { look: { shape: 'ellipse' } };
    case 'rhombus':
      return { look: { geom: 'diamond' } };
    case 'triangle':
      return { look: { path: turned(['M', 0, 0, 'L', 1, 0.5, 'L', 0, 1, 'Z'], dir) } };
    case 'hexagon':
      return { look: { geom: 'hexagon' } };
    case 'cloud':
      return { look: { geom: 'cloud' } };
    case 'cylinder':
    case 'cylinder2':
    case 'cylinder3':
    case 'datastore':
      return { look: { geom: 'can' } };
    case 'parallelogram':
      return { look: { geom: 'parallelogram' } };
    case 'trapezoid':
      return { look: { geom: 'trapezoid' } };
    case 'step':
      return { look: { geom: 'chevron' } };
    case 'document':
      return { look: { geom: 'flowChartDocument' } };
    case 'callout':
      return { look: { geom: 'wedgeRectCallout' } };
    case 'singleArrow':
    case 'mxgraph.arrows2.arrow':
      return { look: { geom: 'rightArrow' } };
    case 'doubleArrow':
    case 'mxgraph.arrows2.twoWayArrow':
      return { look: { geom: 'leftRightArrow' } };
    case 'cross':
      return { look: { geom: 'plus' } };
    case 'process': {
      const s = Math.min(0.5, Math.max(0, num(style.size, 0.1)));
      return { look: { path: turned([...RECT, 'M', s, 0, 'L', s, 1, 'M', 1 - s, 0, 'L', 1 - s, 1], dir) } };
    }
    case 'note': {
      const x = fx(num(style.size, 30));
      const y = fy(num(style.size, 30));
      return { look: { path: ['M', 0, 0, 'L', 1 - x, 0, 'L', 1, y, 'L', 1, 1, 'L', 0, 1, 'Z', 'M', 1 - x, 0, 'L', 1 - x, y, 'L', 1, y] } };
    }
    case 'card': {
      const x = fx(num(style.size, 30));
      const y = fy(num(style.size, 30));
      return { look: { path: ['M', x, 0, 'L', 1, 0, 'L', 1, 1, 'L', 0, 1, 'L', 0, y, 'Z'] } };
    }
    case 'cube': {
      const x = fx(num(style.size, 20));
      const y = fy(num(style.size, 20));
      return { look: { path: ['M', 0, 0, 'L', 1 - x, 0, 'L', 1, y, 'L', 1, 1, 'L', x, 1, 'L', 0, 1 - y, 'Z', 'M', 0, 0, 'L', x, y, 'L', 1, y, 'M', x, y, 'L', x, 1] } };
    }
    case 'internalStorage': {
      const x = fx(num(style.dx, 20));
      const y = fy(num(style.dy, 20));
      return { look: { path: [...RECT, 'M', x, 0, 'L', x, 1, 'M', 0, y, 'L', 1, y] } };
    }
    case 'offPageConnector':
      return { look: { path: ['M', 0, 0, 'L', 1, 0, 'L', 1, 0.6, 'L', 0.5, 1, 'L', 0, 0.6, 'Z'] } };
    case 'manualInput':
      return { look: { path: ['M', 0, 0.3, 'L', 1, 0, 'L', 1, 1, 'L', 0, 1, 'Z'] } };
    case 'delay':
      return { look: { path: ['M', 0, 0, 'L', 0.5, 0, 'C', 1.16, 0, 1.16, 1, 0.5, 1, 'L', 0, 1, 'Z'] } };
    case 'line':
      return { look: { path: turned(['M', 0, 0.5, 'L', 1, 0.5], dir), fill: undefined } };
    case 'umlActor':
      return { look: { path: [...ellipsePath(0.5, 0.125, 0.25, 0.125), 'M', 0.5, 0.25, 'L', 0.5, 0.667, 'M', 0, 0.333, 'L', 1, 0.333, 'M', 0.5, 0.667, 'L', 0, 1, 'M', 0.5, 0.667, 'L', 1, 1] } };
    case 'actor':
      return { look: { path: [...ellipsePath(0.5, 0.2, 0.2, 0.2), 'M', 0, 1, 'C', 0, 0.55, 0.2, 0.42, 0.5, 0.42, 'C', 0.8, 0.42, 1, 0.55, 1, 1, 'Z'] } };
  }
  if (kind.startsWith('mxgraph.flowchart.')) {
    const known = FLOWCHART[kind.slice('mxgraph.flowchart.'.length)];
    if (known) return { look: known };
  }
  // An icon of a stencil library: a generic picture of the same kind of thing, drawn by this project.
  if (kind.startsWith('mxgraph.')) {
    const generic = genericIcon(`${kind} ${style.prIcon ?? ''} ${style.resIcon ?? ''}`.toLowerCase());
    if (generic) return { look: generic, rough: true };
  }
  // A shape of a stencil library, or one this reader does not know: its frame with the label. The perimeter
  // the style names for connectors tells whether the shape is round or a diamond (events and gateways of BPMN).
  if (style.perimeter === 'ellipsePerimeter') return { look: { shape: 'ellipse' }, rough: true };
  if (style.perimeter === 'rhombusPerimeter') return { look: { geom: 'diamond' }, rough: true };
  if (style.perimeter === 'hexagonPerimeter2' || style.perimeter === 'hexagonPerimeter') return { look: { geom: 'hexagon' }, rough: true };
  return { look: { shape: style.rounded === '1' ? 'round' : 'rect' }, rough: true };
}

/** An elliptical arc of a path as cubic curves (the conversion SVG implementations use). */
function arcCurves(x0: number, y0: number, rx: number, ry: number, rotation: number, large: boolean, sweep: boolean, x: number, y: number): number[][] {
  if (rx === 0 || ry === 0 || (x0 === x && y0 === y)) return [];
  const phi = (rotation * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x0 - x) / 2;
  const dy = (y0 - y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  const scale = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (scale > 1) {
    rx *= Math.sqrt(scale);
    ry *= Math.sqrt(scale);
  }
  const sign = large === sweep ? -1 : 1;
  const k = sign * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
  const cx1 = (k * rx * y1) / ry;
  const cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (x0 + x) / 2;
  const cy = sin * cx1 + cos * cy1 + (y0 + y) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const start = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let sweepAngle = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && sweepAngle > 0) sweepAngle -= 2 * Math.PI;
  else if (sweep && sweepAngle < 0) sweepAngle += 2 * Math.PI;
  const pieces = Math.max(1, Math.ceil(Math.abs(sweepAngle) / (Math.PI / 2) - 1e-9));
  const step = sweepAngle / pieces;
  const t = (4 / 3) * Math.tan(step / 4);
  const point = (a: number, ox: number, oy: number): [number, number] => {
    const px = rx * (Math.cos(a) + ox);
    const py = ry * (Math.sin(a) + oy);
    return [cx + cos * px - sin * py, cy + sin * px + cos * py];
  };
  const out: number[][] = [];
  for (let i = 0; i < pieces; i++) {
    const a0 = start + i * step;
    const a1 = a0 + step;
    out.push([...point(a0, -t * Math.sin(a0), t * Math.cos(a0)), ...point(a1, t * Math.sin(a1), -t * Math.cos(a1)), ...point(a1, 0, 0)]);
  }
  return out;
}

const MAX_STENCIL_XML = 4 * 1024 * 1024;

/**
 * A shape whose outline is stored in the file itself: `shape=stencil(…)`, the outline as deflated XML. This is how
 * diagrams imported from Visio keep their shapes. The paths of the outline and how each is painted are read;
 * colours come from the style of the cell.
 */
export function stencilLayers(shape: string): SlideShape['layers'] | undefined {
  try {
    const xml = decodeURIComponent(new TextDecoder().decode(inflateRaw(base64Bytes(shape.slice('stencil('.length, shape.endsWith(')') ? -1 : undefined)), undefined, MAX_STENCIL_XML)));
    const root = parseXml(xml);
    const w = num(attr(root, 'w'), 100) || 100;
    const h = num(attr(root, 'h'), 100) || 100;
    const layers: NonNullable<SlideShape['layers']> = [];
    let pending: Path | undefined;
    const at = (node: XmlNode, x: string, y: string): [number, number] => [num(attr(node, x)) / w, num(attr(node, y)) / h];
    const pathOf = (node: XmlNode): Path => {
      const path: Path = [];
      let last: [number, number] = [0, 0];
      for (const op of childrenOf(node)) {
        if (op.name === 'move' || op.name === 'line') {
          last = at(op, 'x', 'y');
          path.push(op.name === 'move' ? 'M' : 'L', ...last);
        } else if (op.name === 'curve') {
          last = at(op, 'x3', 'y3');
          path.push('C', ...at(op, 'x1', 'y1'), ...at(op, 'x2', 'y2'), ...last);
        } else if (op.name === 'quad') {
          // A quadratic curve as a cubic one.
          const c = at(op, 'x1', 'y1');
          const end = at(op, 'x2', 'y2');
          path.push('C', last[0] + ((c[0] - last[0]) * 2) / 3, last[1] + ((c[1] - last[1]) * 2) / 3, end[0] + ((c[0] - end[0]) * 2) / 3, end[1] + ((c[1] - end[1]) * 2) / 3, ...end);
          last = end;
        } else if (op.name === 'arc') {
          const end = at(op, 'x', 'y');
          // Radii are converted with the frame: the arc is computed in the units of the outline.
          const curves = arcCurves(last[0] * w, last[1] * h, num(attr(op, 'rx')), num(attr(op, 'ry')), num(attr(op, 'x-axis-rotation')), attr(op, 'large-arc-flag') === '1', attr(op, 'sweep-flag') === '1', end[0] * w, end[1] * h);
          if (!curves.length) path.push('L', ...end);
          for (const c of curves) path.push('C', c[0] / w, c[1] / h, c[2] / w, c[3] / h, c[4] / w, c[5] / h);
          last = end;
        } else if (op.name === 'close') path.push('Z');
      }
      return path;
    };
    const rectPath = (node: XmlNode): Path => {
      const [x, y] = at(node, 'x', 'y');
      const [rw, rh] = at(node, 'w', 'h');
      return node.name === 'ellipse' ? ellipsePath(x + rw / 2, y + rh / 2, rw / 2, rh / 2) : ['M', x, y, 'L', x + rw, y, 'L', x + rw, y + rh, 'L', x, y + rh, 'Z'];
    };
    for (const section of [child(root, 'background'), child(root, 'foreground')]) {
      for (const op of childrenOf(section)) {
        if (op.name === 'path') pending = pathOf(op);
        else if (op.name === 'rect' || op.name === 'roundrect' || op.name === 'ellipse') pending = rectPath(op);
        else if ((op.name === 'fill' || op.name === 'stroke' || op.name === 'fillstroke') && pending?.length) {
          layers.push({ path: pending, fill: op.name !== 'stroke', stroke: op.name !== 'fill' });
          if (layers.length >= 200) return layers;
        }
      }
      // A background without a paint instruction is painted with the foreground's first one: fill and outline.
      if (section && section.name === 'background' && pending?.length && !layers.length) layers.push({ path: pending, fill: true, stroke: true });
    }
    return layers.length ? layers : undefined;
  } catch {
    return undefined;
  }
}

const SHAPE_NAMES = new Set(['ellipse', 'rhombus', 'triangle', 'hexagon', 'cloud', 'cylinder', 'actor', 'swimlane', 'text', 'image', 'label', 'line', 'group', 'edgeLabel', 'doubleEllipse']);

// ----- connectors -----

type Perimeter = 'rect' | 'ellipse' | 'rhombus';
type Axis = 'h' | 'v';

const center = (r: Rect): Pt => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** The point where a line from the centre of a shape towards `to` leaves it. */
function perimeterPoint(r: Rect, kind: Perimeter, to: Pt, orthogonal: boolean): Pt {
  const c = center(r);
  if (orthogonal && kind === 'rect') {
    // A connector with right angles leaves the side squarely when the next point lies opposite that side.
    if (to.x >= r.x && to.x <= r.x + r.w) return { x: to.x, y: to.y < c.y ? r.y : r.y + r.h };
    if (to.y >= r.y && to.y <= r.y + r.h) return { x: to.x < c.x ? r.x : r.x + r.w, y: to.y };
  }
  const dx = to.x - c.x;
  const dy = to.y - c.y;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return c;
  const a = Math.max(r.w / 2, 0.01);
  const b = Math.max(r.h / 2, 0.01);
  let t: number;
  if (kind === 'ellipse') t = 1 / Math.sqrt((dx / a) ** 2 + (dy / b) ** 2);
  else if (kind === 'rhombus') t = 1 / (Math.abs(dx) / a + Math.abs(dy) / b);
  else t = Math.min(Math.abs(dx) > 1e-6 ? a / Math.abs(dx) : Infinity, Math.abs(dy) > 1e-6 ? b / Math.abs(dy) : Infinity);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** Along which axis a connector leaves a point on the border of a shape. */
function sideAxis(p: Pt, r: Rect | undefined): Axis {
  if (!r) return 'h';
  const horizontal = Math.min(Math.abs(p.x - r.x), Math.abs(p.x - r.x - r.w));
  const vertical = Math.min(Math.abs(p.y - r.y), Math.abs(p.y - r.y - r.h));
  return horizontal <= vertical ? 'h' : 'v';
}

/** Joins two points with horizontal and vertical segments, leaving `a` and arriving at `b` along the given axes. */
function elbow(a: Pt, axisA: Axis | undefined, b: Pt, axisB: Axis | undefined): Pt[] {
  if (Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5) return [];
  if (axisA === 'h' && axisB === 'h') {
    const x = (a.x + b.x) / 2;
    return [{ x, y: a.y }, { x, y: b.y }];
  }
  if (axisA === 'v' && axisB === 'v') {
    const y = (a.y + b.y) / 2;
    return [{ x: a.x, y }, { x: b.x, y }];
  }
  if (axisA === 'v' || (axisA === undefined && axisB === 'h')) return [{ x: a.x, y: b.y }];
  return [{ x: b.x, y: a.y }];
}

function overlap(a0: number, a1: number, b0: number, b1: number): number | undefined {
  const lo = Math.max(a0, b0);
  const hi = Math.min(a1, b1);
  return hi > lo ? (lo + hi) / 2 : undefined;
}

interface Terminal {
  rect?: Rect;
  perimeter: Perimeter;
  /** A point given by the file: a fixed connection point of the shape or a loose end of the connector. */
  fixed?: Pt;
}

/** The path of a connector as a polyline. */
export function routeEdge(source: Terminal, target: Terminal, waypoints: Pt[], edgeStyle: string | undefined, elbowVertical: boolean): Pt[] | undefined {
  const orthogonal = edgeStyle === 'orthogonalEdgeStyle' || edgeStyle === 'elbowEdgeStyle' || edgeStyle === 'segmentEdgeStyle' || edgeStyle === 'entityRelationEdgeStyle';
  const anchor = (t: Terminal): Pt | undefined => t.fixed ?? (t.rect ? center(t.rect) : undefined);
  const a0 = anchor(source);
  const b0 = anchor(target);
  if (!a0 || !b0) return undefined;

  // Two shapes joined by a connector with right angles and no waypoints: straight when they face each other,
  // otherwise two elbows in the gap between them.
  if (orthogonal && !waypoints.length && !source.fixed && !target.fixed && source.rect && target.rect) {
    const s = source.rect;
    const t = target.rect;
    const x = overlap(s.x, s.x + s.w, t.x, t.x + t.w);
    const y = overlap(s.y, s.y + s.h, t.y, t.y + t.h);
    const below = t.y >= s.y + s.h;
    const above = t.y + t.h <= s.y;
    const right = t.x >= s.x + s.w;
    const left = t.x + t.w <= s.x;
    if (x !== undefined && (below || above) && edgeStyle !== 'entityRelationEdgeStyle') return [{ x, y: below ? s.y + s.h : s.y }, { x, y: below ? t.y : t.y + t.h }];
    if (y !== undefined && (right || left)) return [{ x: right ? s.x + s.w : s.x, y }, { x: right ? t.x : t.x + t.w, y }];
    const sc = center(s);
    const tc = center(t);
    const horizontal = edgeStyle === 'entityRelationEdgeStyle' || (edgeStyle === 'elbowEdgeStyle' ? !elbowVertical : (right || left) && (Math.abs(tc.x - sc.x) >= Math.abs(tc.y - sc.y) || !(below || above)));
    if (edgeStyle !== 'entityRelationEdgeStyle' && edgeStyle !== 'elbowEdgeStyle' && (right || left) && (below || above)) {
      // Shapes apart in both directions: one elbow. The line leaves along the longer way and enters the other
      // shape from the side that faces the source.
      if (horizontal) return [{ x: right ? s.x + s.w : s.x, y: sc.y }, { x: tc.x, y: sc.y }, { x: tc.x, y: below ? t.y : t.y + t.h }];
      return [{ x: sc.x, y: below ? s.y + s.h : s.y }, { x: sc.x, y: tc.y }, { x: right ? t.x : t.x + t.w, y: tc.y }];
    }
    if (horizontal && (right || left)) {
      const start = { x: right ? s.x + s.w : s.x, y: sc.y };
      const end = { x: right ? t.x : t.x + t.w, y: tc.y };
      return [start, ...elbow(start, 'h', end, 'h'), end];
    }
    if (below || above) {
      const start = { x: sc.x, y: below ? s.y + s.h : s.y };
      const end = { x: tc.x, y: below ? t.y : t.y + t.h };
      return [start, ...elbow(start, 'v', end, 'v'), end];
    }
  }

  const start = source.fixed ?? perimeterPoint(source.rect!, source.perimeter, waypoints[0] ?? b0, orthogonal);
  const end = target.fixed ?? perimeterPoint(target.rect!, target.perimeter, waypoints[waypoints.length - 1] ?? a0, orthogonal);
  const through = [start, ...waypoints, end];
  if (!orthogonal) return through;
  const out: Pt[] = [start];
  for (let i = 1; i < through.length; i++) {
    const a = through[i - 1];
    const b = through[i];
    const axisA = i === 1 && source.rect ? sideAxis(a, source.rect) : undefined;
    const axisB = i === through.length - 1 && target.rect ? sideAxis(b, target.rect) : undefined;
    out.push(...elbow(a, axisA, b, axisB), b);
  }
  return out;
}

/**
 * The point at the given share (0–1) of the length of a polyline, moved `across` pixels at a right angle to the
 * segment it lies on: a positive distance is above a line that runs to the right (as draw.io lays labels out).
 */
function pointAlong(points: Pt[], share: number, across = 0): Pt {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  let left = total * Math.min(1, Math.max(0, share));
  for (let i = 1; i < points.length; i++) {
    const length = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    if (left <= length && length > 0) {
      const k = left / length;
      const dx = points[i].x - points[i - 1].x;
      const dy = points[i].y - points[i - 1].y;
      return { x: points[i - 1].x + dx * k + (dy / length) * across, y: points[i - 1].y + dy * k - (dx / length) * across };
    }
    left -= length;
  }
  return points[points.length - 1];
}

/**
 * Where the label of a connector is: its geometry gives the place along the line (−1 the start, 0 the middle,
 * 1 the end), the distance from the line in pixels, and a further shift.
 */
function labelPoint(cell: Cell, path: Pt[]): Pt {
  const at = cell.relative ? pointAlong(path, (Math.min(1, Math.max(-1, cell.x)) + 1) / 2, cell.y) : pointAlong(path, 0.5);
  return { x: at.x + (cell.offset?.x ?? 0), y: at.y + (cell.offset?.y ?? 0) };
}

const ARROWS = new Set(['classic', 'classicThin', 'block', 'blockThin', 'open', 'openThin', 'openAsync', 'async', 'box']);

// ----- pages -----

interface PageResult {
  slide: Slide;
  rough: boolean;
}

function buildPage(model: XmlNode, images: Record<string, DocImage>, imageIds: Map<string, string | undefined>): PageResult {
  const cells = readCells(model);
  const byId = new Map(cells.map((c) => [c.id, c]));
  let rough = false;

  const hiddenCache = new Map<string, boolean>();
  const isHidden = (cell: Cell, depth = 0): boolean => {
    const cached = hiddenCache.get(cell.id);
    if (cached !== undefined) return cached;
    const parent = cell.parent !== undefined ? byId.get(cell.parent) : undefined;
    const hidden = cell.hidden || (!!parent && depth < 64 && (parent.collapsed || isHidden(parent, depth + 1)));
    hiddenCache.set(cell.id, hidden);
    return hidden;
  };

  // Geometry of a vertex is relative to its parent vertex (a group, a container); layers have no offset.
  const rects = new Map<string, Rect>();
  const rectOf = (cell: Cell, depth = 0): Rect => {
    const known = rects.get(cell.id);
    if (known) return known;
    const parent = cell.parent !== undefined ? byId.get(cell.parent) : undefined;
    let rect: Rect = { x: cell.x, y: cell.y, w: cell.w, h: cell.h };
    if (parent?.vertex && depth < 64) {
      const p = rectOf(parent, depth + 1);
      rect = cell.relative
        ? { x: p.x + cell.x * p.w + (cell.offset?.x ?? 0), y: p.y + cell.y * p.h + (cell.offset?.y ?? 0), w: cell.w, h: cell.h }
        : { x: p.x + cell.x, y: p.y + cell.y, w: cell.w, h: cell.h };
    }
    rects.set(cell.id, rect);
    return rect;
  };
  const originOf = (cell: Cell): Pt => {
    const parent = cell.parent !== undefined ? byId.get(cell.parent) : undefined;
    return parent?.vertex ? rectOf(parent) : { x: 0, y: 0 };
  };

  const kindOf = (cell: Cell): string => cell.style.shape ?? cell.names.find((n) => SHAPE_NAMES.has(n)) ?? 'rectangle';

  const imageOf = (source: string | undefined): string | undefined => {
    if (!source) return undefined;
    if (imageIds.has(source)) return imageIds.get(source);
    let id: string | undefined;
    const m = /^data:(image\/(?:png|jpeg|jpg|gif|webp|bmp|svg\+xml))(;base64)?,(.*)$/i.exec(source);
    if (m) {
      try {
        const payload = m[3];
        const bytes = /^(%3C|<)/i.test(payload) ? new TextEncoder().encode(decodeURIComponent(payload)) : base64Bytes(decodeURIComponent(payload));
        id = `img${imageIds.size + 1}`;
        images[id] = { mime: m[1].toLowerCase().replace('image/jpg', 'image/jpeg'), data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
      } catch {
        id = undefined;
      }
    }
    // A picture by address (a web link, a library of the editor) is not loaded: viewing a file makes no requests.
    imageIds.set(source, id);
    return id;
  };

  const shapes: SlideShape[] = [];
  const edgePaths = new Map<string, Pt[]>();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const extend = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  // The built-in "text" style of the editor puts its label at the top left; every other label is centred.
  const align = (style: Style, text = false): SlidePara['align'] => (style.align === 'left' || style.align === 'right' || style.align === 'center' ? style.align : text ? 'left' : 'center');
  const anchor = (style: Style, text = false): SlideShape['anchor'] => (style.verticalAlign === 'top' || style.verticalAlign === 'bottom' || style.verticalAlign === 'middle' ? style.verticalAlign : text ? 'top' : 'middle');
  const padding = (style: Style): [number, number, number, number] => {
    const base = 2 + num(style.spacing, 2);
    return [base + num(style.spacingTop), base + num(style.spacingRight), base + num(style.spacingBottom), base + num(style.spacingLeft)];
  };

  /** A label centred on a point: the label of a connector. */
  const pointLabel = (cell: Cell, at: Pt) => {
    // Labels of connectors are a little smaller than those of shapes.
    const base = textStyle(cell.style, 11);
    if (!base.bg) base.bg = '#ffffff';
    const paras = labelParas(cell.value, cell.style.html === '1', base, align(cell.style));
    if (!paras.length) return;
    shapes.push({ x: at.x - 1, y: at.y - 1, w: 2, h: 2, paras, anchor: anchor(cell.style), nowrap: true, pad: 0, textSize: base.size });
    extend(at.x - 60, at.y - 12);
    extend(at.x + 60, at.y + 12);
  };

  const addVertex = (cell: Cell) => {
    const parent = cell.parent !== undefined ? byId.get(cell.parent) : undefined;
    if (parent?.edge) return; // a label of a connector: placed once the connectors are routed
    const r = rectOf(cell);
    const style = cell.style;
    const kind = kindOf(cell);
    const plain = kind === 'text' || kind === 'group' || kind === 'edgeLabel' || kind === 'image';
    const fill = drawioColor(style.fillColor, plain ? undefined : '#ffffff');
    const stroke = drawioColor(style.strokeColor, plain ? undefined : '#000000');
    const common: Partial<SlideShape> = {};
    if (stroke) {
      common.stroke = stroke;
      common.strokeWidth = Math.max(0.5, num(style.strokeWidth, 1));
      if (style.dashed === '1') common.dash = true;
    }
    const rotation = num(style.rotation);
    if (rotation) common.rot = rotation;
    if (style.flipH === '1') common.flipH = true;
    if (style.flipV === '1') common.flipV = true;
    if (style.shadow === '1') common.shadow = true;
    const opacity = Math.min(num(style.opacity, 100), num(style.fillOpacity, 100));
    const filled: Partial<SlideShape> = {};
    if (fill) {
      filled.fill = fill;
      if (opacity < 100) filled.alpha = Math.max(0, opacity) / 100;
      const second = drawioColor(style.gradientColor);
      if (second) {
        const direction = style.gradientDirection ?? 'south';
        const reverse = direction === 'north' || direction === 'west';
        filled.gradient = { angle: direction === 'east' || direction === 'west' ? 0 : 90, stops: [{ at: 0, color: reverse ? second : fill }, { at: 1, color: reverse ? fill : second }] };
      }
    }

    const html = style.html === '1';
    const base = textStyle(style);
    const isText = cell.names.includes('text');
    const paras = cell.value ? labelParas(cell.value, html, base, align(style, isText)) : [];
    const text: Partial<SlideShape> = paras.length ? { paras, anchor: anchor(style, isText), pad: padding(style), textSize: base.size, ...(style.whiteSpace === 'wrap' ? {} : { nowrap: true }), ...(style.horizontal === '0' ? { textRot: 270 as const } : {}) } : {};
    extend(r.x, r.y);
    extend(r.x + r.w, r.y + r.h);

    if (kind === 'swimlane') {
      // A container: a frame with a title band along its top (or along its left side).
      const size = Math.max(0, num(style.startSize, 23));
      const sideways = style.horizontal === '0';
      const body = drawioColor(style.swimlaneFillColor);
      shapes.push({ ...r, shape: 'rect', ...common, ...(body ? { fill: body } : {}) });
      const band: Rect = sideways ? { x: r.x, y: r.y, w: Math.min(size, r.w), h: r.h } : { x: r.x, y: r.y, w: r.w, h: Math.min(size, r.h) };
      shapes.push({ ...band, shape: style.rounded === '1' ? 'round' : 'rect', ...common, ...filled, ...text });
      return;
    }
    if (kind === 'umlLifeline') {
      // A participant of a sequence diagram: a box with the name and a dashed line down from it.
      const size = Math.min(r.h, Math.max(0, num(style.size, 40)));
      shapes.push({ x: r.x, y: r.y, w: r.w, h: size, shape: 'rect', ...common, ...filled, ...text });
      if (stroke && r.h > size) shapes.push({ x: r.x, y: r.y + size, w: r.w, h: r.h - size, path: ['M', 0.5, 0, 'L', 0.5, 1], stroke, strokeWidth: common.strokeWidth, dash: true });
      return;
    }
    if (kind === 'partialRectangle') {
      // A rectangle with some of its sides missing: the cells of a table.
      if (fill) shapes.push({ ...r, shape: 'rect', ...filled });
      const sides: Path = [];
      if (style.top !== '0') sides.push('M', 0, 0, 'L', 1, 0);
      if (style.right !== '0') sides.push('M', 1, 0, 'L', 1, 1);
      if (style.bottom !== '0') sides.push('M', 0, 1, 'L', 1, 1);
      if (style.left !== '0') sides.push('M', 0, 0, 'L', 0, 1);
      if (stroke && sides.length) shapes.push({ ...r, path: sides, ...common });
      if (paras.length) shapes.push({ ...r, ...text });
      return;
    }

    const embedded = kind.startsWith('stencil(') ? stencilLayers(kind) : undefined;
    const { look, rough: simplified } = embedded ? { look: { layers: embedded } as Partial<SlideShape>, rough: false } : outline(kind, style, r.w, r.h);
    if (simplified && kind !== 'rectangle') rough = true;
    const shape: SlideShape = { ...r, ...look, ...common, ...filled };
    if (simplified && kind.startsWith('mxgraph.')) {
      // An icon of a stencil library usually has no colours of its own in the style: without them it would be
      // an empty patch. A generic picture gets quiet colours, an unknown icon a dashed frame.
      const drawn = !!(look.geom || look.path || look.shape === 'ellipse');
      if (!stroke) {
        shape.stroke = drawn ? '#5f6b7a' : '#9aa1ab';
        shape.strokeWidth = 1;
        if (!drawn) shape.dash = true;
      } else if (drawn) {
        // The style describes the icon of the library, not this picture: its dashes would only blur it.
        delete shape.dash;
        shape.strokeWidth = Math.max(1.5, shape.strokeWidth ?? 1);
      }
      if (style.fillColor === undefined) {
        if (drawn) shape.fill = '#e8ecf1';
        else delete shape.fill;
      }
    }
    if (kind === 'line') delete shape.fill;
    const picture = kind === 'image' || kind === 'label' || style.image ? style.image : undefined;
    if (picture && kind !== 'label') {
      const id = imageOf(picture);
      if (id) shape.img = id;
      else {
        // A picture that is not in the file (a web address, an icon of the editor) is not loaded: viewing a file
        // makes no requests. A dashed frame marks its place.
        rough = true;
        if (!shape.stroke) {
          shape.stroke = '#9aa1ab';
          shape.strokeWidth = 1;
          shape.dash = true;
        }
      }
    }

    // A label outside the shape: under a picture, beside an icon.
    const vertical = style.verticalLabelPosition;
    const horizontal = style.labelPosition;
    if (paras.length && (vertical === 'top' || vertical === 'bottom' || horizontal === 'left' || horizontal === 'right')) {
      shapes.push(shape);
      const box: Rect = { ...r };
      if (vertical === 'bottom') box.y = r.y + r.h;
      else if (vertical === 'top') box.y = r.y - r.h;
      if (horizontal === 'left') box.x = r.x - r.w;
      else if (horizontal === 'right') box.x = r.x + r.w;
      const label: SlideShape = { ...box, ...text };
      if (rotation) label.rot = rotation;
      shapes.push(label);
      extend(box.x, box.y);
      extend(box.x + box.w, box.y + Math.min(box.h, 40));
      return;
    }
    shapes.push({ ...shape, ...text });
  };

  const addEdge = (cell: Cell) => {
    const style = cell.style;
    const origin = originOf(cell);
    const shift = (p: Pt | undefined): Pt | undefined => (p ? { x: p.x + origin.x, y: p.y + origin.y } : undefined);
    const terminal = (id: string | undefined, loose: Pt | undefined, fx: string | undefined, fy: string | undefined, dx: string | undefined, dy: string | undefined): Terminal => {
      const other = id !== undefined ? byId.get(id) : undefined;
      if (!other || !other.vertex || isHidden(other)) return { perimeter: 'rect', fixed: shift(loose) };
      const rect = rectOf(other);
      const kind = kindOf(other);
      const perimeter: Perimeter = kind === 'ellipse' || kind === 'doubleEllipse' || other.style.perimeter === 'ellipsePerimeter' ? 'ellipse' : kind === 'rhombus' || other.style.perimeter === 'rhombusPerimeter' ? 'rhombus' : 'rect';
      // A fixed connection point: fractions of the frame of the shape.
      const fixed = fx !== undefined && fy !== undefined ? { x: rect.x + num(fx) * rect.w + num(dx), y: rect.y + num(fy) * rect.h + num(dy) } : undefined;
      return { rect, perimeter, fixed };
    };
    const source = terminal(cell.source, cell.sourcePoint, style.exitX, style.exitY, style.exitDx, style.exitDy);
    const target = terminal(cell.target, cell.targetPoint, style.entryX, style.entryY, style.entryDx, style.entryDy);
    const points = routeEdge(source, target, cell.points.map((p) => shift(p)!), style.edgeStyle, style.elbow === 'vertical');
    if (!points || points.length < 2) return;
    edgePaths.set(cell.id, points);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of points) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
      extend(p.x, p.y);
    }
    const stroke = drawioColor(style.strokeColor, '#000000');
    if (stroke) {
      const thick = cell.style.shape === 'flexArrow' ? Math.max(4, num(style.width, 10) / 2) : Math.max(0.5, num(style.strokeWidth, 1));
      const line: SlideShape = { x: x0, y: y0, w: x1 - x0, h: y1 - y0, shape: 'line', stroke, strokeWidth: thick, points: points.flatMap((p) => [p.x - x0, p.y - y0]) };
      if (style.dashed === '1') line.dash = true;
      if (style.curved === '1') line.curve = true;
      if (ARROWS.has(style.endArrow ?? 'classic')) line.arrowEnd = true;
      if (ARROWS.has(style.startArrow ?? 'none')) line.arrowStart = true;
      for (const end of [style.endArrow, style.startArrow]) if (end && end !== 'none' && !ARROWS.has(end)) rough = true;
      shapes.push(line);
    }
    if (cell.value) pointLabel(cell, labelPoint(cell, points));
  };

  const visible = cells.filter((c) => !isHidden(c));
  // Connectors are routed first, then everything is drawn in the order of the file: later cells lie on top.
  const edgeShapes = new Map<string, SlideShape[]>();
  for (const cell of visible) {
    if (!cell.edge) continue;
    const before = shapes.length;
    addEdge(cell);
    edgeShapes.set(cell.id, shapes.splice(before));
  }
  for (const cell of visible) {
    if (cell.edge) shapes.push(...(edgeShapes.get(cell.id) ?? []));
    else if (cell.vertex) addVertex(cell);
  }
  // Labels that belong to a connector sit at a share of its length.
  for (const cell of visible) {
    if (!cell.vertex || !cell.value) continue;
    const path = cell.parent !== undefined ? edgePaths.get(cell.parent) : undefined;
    if (!path) continue;
    pointLabel(cell, labelPoint(cell, path));
  }

  const slide: Slide = { shapes, bg: drawioColor(attr(model, 'background'), '#ffffff') ?? '#ffffff' };
  if (!shapes.length || !Number.isFinite(minX)) {
    slide.w = 480;
    slide.h = 320;
    return { slide, rough };
  }
  // The page is cut to its content, with a margin.
  const dx = PAGE_MARGIN - minX;
  const dy = PAGE_MARGIN - minY;
  for (const shape of shapes) {
    shape.x += dx;
    shape.y += dy;
  }
  slide.w = Math.ceil(maxX - minX + 2 * PAGE_MARGIN);
  slide.h = Math.ceil(maxY - minY + 2 * PAGE_MARGIN);
  return { slide, rough };
}

export function parseDrawio(xml: string): SlidesModel {
  const root = parseXml(xml);
  const diagrams = root.name === 'mxGraphModel' ? [root] : root.name === 'mxfile' ? childrenOf(root, 'diagram') : [];
  if (root.name !== 'mxGraphModel' && root.name !== 'mxfile') throw new Error('Not a draw.io diagram');
  const model: SlidesModel = { width: 0, height: 0, slides: [], images: {} };
  const imageIds = new Map<string, string | undefined>();
  for (const diagram of diagrams.slice(0, MAX_PAGES)) {
    const graph = diagram.name === 'mxGraphModel' ? diagram : pageModel(diagram);
    if (!graph) continue;
    const page = buildPage(graph, model.images, imageIds);
    const name = diagram.name === 'diagram' ? attr(diagram, 'name') : undefined;
    if (name) page.slide.title = name;
    if (page.rough) model.simplified = true;
    model.slides.push(page.slide);
    model.width = Math.max(model.width, page.slide.w ?? 0);
    model.height = Math.max(model.height, page.slide.h ?? 0);
  }
  if (!model.slides.length) throw new Error('The diagram has no pages');
  return model;
}
