/**
 * Moving the content by dragging it with the mouse, as a finger does on a touch screen.
 *
 * Touch needs nothing: a scrollable element already follows the finger. With a mouse the only way was the
 * scrollbars, which is slow on a wide diagram or sheet. Dragging starts after a few pixels of movement, so a
 * plain click still reaches what is under the pointer; the click that ends a drag is swallowed.
 */

/** Movement in pixels before a press becomes a drag. */
const THRESHOLD = 4;

/**
 * @param selectable text in the content can be selected with the mouse (copying is allowed): dragging would
 *                   take selection away, so panning is left to the middle mouse button.
 */
export function enableDragPan(scroller: HTMLElement, selectable = false): void {
  let start: { x: number; y: number; left: number; top: number; id: number } | null = null;
  let dragging = false;

  const scrollable = () => scroller.scrollWidth > scroller.clientWidth + 1 || scroller.scrollHeight > scroller.clientHeight + 1;
  // The hand cursor is shown only when there is somewhere to move.
  scroller.addEventListener('pointerenter', () => scroller.classList.toggle('fv-pan', !selectable && scrollable()));

  scroller.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || !scrollable()) return;
    if (e.button !== 1 && (e.button !== 0 || selectable)) return;
    const target = e.target as Element | null;
    if (target?.closest?.('a[href], button, input, select, textarea, [role="button"]')) return;
    // A press on a scrollbar belongs to the scrollbar.
    const box = scroller.getBoundingClientRect();
    if (e.clientX - box.left >= scroller.clientWidth || e.clientY - box.top >= scroller.clientHeight) return;
    start = { x: e.clientX, y: e.clientY, left: scroller.scrollLeft, top: scroller.scrollTop, id: e.pointerId };
    dragging = false;
    // The middle button would otherwise switch the browser's own autoscroll on.
    if (e.button === 1) e.preventDefault();
  });

  scroller.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!dragging) {
      if (Math.abs(dx) < THRESHOLD && Math.abs(dy) < THRESHOLD) return;
      dragging = true;
      scroller.classList.add('fv-panning');
      try {
        scroller.setPointerCapture(start.id);
      } catch {
        /* the pointer is already gone */
      }
    }
    scroller.scrollLeft = start.left - dx;
    scroller.scrollTop = start.top - dy;
  });

  const finish = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    start = null;
    scroller.classList.remove('fv-panning');
    if (!dragging) return;
    // The click that follows the release is part of the drag, not a click on the content.
    const swallow = (click: Event) => {
      click.stopPropagation();
      click.preventDefault();
    };
    scroller.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => scroller.removeEventListener('click', swallow, true), 0);
    dragging = false;
  };
  scroller.addEventListener('pointerup', finish);
  scroller.addEventListener('pointercancel', finish);
}
