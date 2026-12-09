import type { FileFormat, Labels, ViewerLimits, ViewerOptions } from '../types';

export interface RenderContext {
  /** The element the renderer puts content into. */
  host: HTMLElement;
  /** File content. null if the file is opened directly by URL (PDF with ranged loading). */
  blob: Blob | null;
  url: string | null;
  name: string;
  format: FileFormat;
  labels: Labels;
  limits: ViewerLimits;
  options: ViewerOptions;
  /** Password entered by the user or passed to open(). */
  password?: string;
  /** Fires when the file is closed or another one is opened. */
  signal: AbortSignal;
  setNotice(text: string | null): void;
  setPageInfo(text: string | null): void;
  setZoomLabel(text: string | null): void;
  /** Open a nested file (from an archive) in the same viewer; the "back" button returns. */
  openEntry?(blob: Blob, name: string): void;
  /** The searchable content was replaced (another sheet was selected): a search in progress is run again. */
  searchChanged?(): void;
}

export interface SearchResult {
  /** Number of matches found. */
  total: number;
  /** The match to show first: the nearest one at or below what is on screen; -1 when there are none. */
  start: number;
  /** The limit on matches was reached: there may be more. */
  capped?: boolean;
}

/** Search inside the opened file. A renderer without it shows content that has no text to search. */
export interface RendererSearch {
  /** Finds and highlights every match; an empty query removes the highlighting. */
  find(query: string): Promise<SearchResult>;
  /** Makes a match the current one and scrolls to it. */
  select(index: number): void;
}

export interface RendererHandle {
  destroy(): void;
  zoomIn?(): void;
  zoomOut?(): void;
  zoomReset?(): void;
  /** Change the zoom by the given factor (pinch). */
  zoomBy?(factor: number): void;
  /** Change the zoom by the given factor, keeping the content under a point of the screen in place (wheel). */
  zoomAt?(factor: number, clientX: number, clientY: number): void;
  /** The wheel zooms this content without Ctrl: it is moved by dragging (a diagram). */
  wheelZoom?: boolean;
  /**
   * Content for printing, when the view on screen cannot be printed as it is (a virtualised table shows only
   * the visible rows). Without it the rendered content is printed.
   */
  printContent?(): Promise<HTMLElement>;
  search?: RendererSearch;
  /** The content cannot be handed to the printer (a page in a sandboxed frame). */
  noPrint?: boolean;
}

export type RendererFactory = (ctx: RenderContext) => Promise<RendererHandle>;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
