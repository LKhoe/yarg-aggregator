// =============================================================================
// Fixed-height rows for the virtualized mobile song list.
//
// The virtualizer must never have a reason to move the scroll position itself.
// When it measures a row whose size differs from what it assumed, it shifts
// window.scrollY by the difference; on iOS it holds that shift while a fling
// runs and writes it once the fling seems over (150 ms without a scroll event),
// from the offset of the last scroll event. Safari sends scroll events sparsely
// during a fling, so that write lands on an old offset and throws the list
// back by hundreds of pixels, and stops the fling. Natural row heights at 3x
// are 48.33 or 48.67 px depending on the row's position, measured as 48 or 49,
// so differences kept coming. Rows now get this exact height from CSS and are
// never measured: the virtualizer's layout is the real one by construction.
// =============================================================================

/** Height of a mobile row in CSS px: 32 px cover/buttons + 2 × 8 px padding + 1 px border. Integer on purpose. */
export const MOBILE_ROW_HEIGHT = 49;

interface VirtualRange {
  start: number;
  end: number;
}

/**
 * Heights of the spacer rows above and below the rendered window, so the table
 * keeps the full list height. `items` are the virtualizer's rendered items,
 * whose offsets include `scrollMargin` (the list's distance from the page top).
 */
export function virtualRowPadding(
  items: readonly VirtualRange[],
  totalSize: number,
  scrollMargin: number,
): { top: number; bottom: number } {
  if (items.length === 0) return { top: 0, bottom: 0 };
  const top = items[0].start - scrollMargin;
  const bottom = totalSize - (items[items.length - 1].end - scrollMargin);
  return { top: Math.max(0, top), bottom: Math.max(0, bottom) };
}
