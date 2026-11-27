import type { EquationEntry } from '@reader/core';
import type { RenderScheduler } from '../render/render-scheduler';
import { CropCanvas, cropCssSize } from './CropCanvas';
import { usePageNumber } from './page-number-context';

/**
 * Hover preview of an equation (§13.2, T1.3.1): its crop below the link (above if there's no
 * room), kept inside the window. A click on the link pins it as a window (T1.3.2).
 */
export function EquationPopup({
  entry,
  pageSize,
  scheduler,
  filter,
  filterKey,
  anchor,
  onPointerEnter,
  onPointerLeave,
  onPin,
}: {
  entry: EquationEntry;
  pageSize: readonly [number, number];
  scheduler: RenderScheduler;
  /** Canvas filter of the reading theme (page colors). */
  filter: string;
  filterKey: string;
  /** The hovered link, client coordinates. */
  anchor: { left: number; top: number; bottom: number };
  onPointerEnter: () => void;
  onPointerLeave: () => void;
  onPin: () => void;
}) {
  const pageNo = usePageNumber();
  const natural = cropCssSize(entry);
  const maxW = window.innerWidth - 32;
  const shownW = Math.min(natural.width, maxW);
  const shownH = natural.height * (shownW / natural.width);
  const left = Math.min(Math.max(8, anchor.left), window.innerWidth - shownW - 24);
  const below = anchor.bottom + 6;
  const top =
    below + shownH + 40 < window.innerHeight ? below : Math.max(8, anchor.top - shownH - 46);
  return (
    <div
      className="eq-popup"
      role="tooltip"
      style={{ left, top }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onClick={onPin}
    >
      <CropCanvas
        entry={entry}
        pageSize={pageSize}
        scheduler={scheduler}
        filter={filter}
        filterKey={filterKey}
        maxWidth={maxW}
        // bench/: from the end of the hover delay to the equation on screen (§10.2: ≤ 100 ms).
        onVisible={() => performance.mark('eq-popup-visible')}
      />
      <div className="eq-popup__caption">
        ({entry.label}) · {pageNo(entry.page)}
      </div>
    </div>
  );
}
