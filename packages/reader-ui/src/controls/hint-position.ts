/** Space between a button and its hint, in CSS px. */
export const HINT_GAP = 6;
/** The hint keeps this far from the screen edges. */
export const HINT_MARGIN = 8;

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where a button's name hint goes (T2.8.3): centered above the button, kept on screen at the
 * edges, and below the button when there's no room above (a toolbar at the top of the screen).
 */
export function placeHint(
  anchor: Box,
  hint: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number; below: boolean } {
  const centered = anchor.left + anchor.width / 2 - hint.width / 2;
  const maxLeft = view.width - HINT_MARGIN - hint.width;
  const left = Math.max(HINT_MARGIN, Math.min(centered, maxLeft));
  const above = anchor.top - HINT_GAP - hint.height;
  if (above >= HINT_MARGIN) return { left, top: above, below: false };
  return { left, top: anchor.top + anchor.height + HINT_GAP, below: true };
}
