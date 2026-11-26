import { forwardRef, useImperativeHandle, useRef } from 'react';
import { ZOOM_100, zoomPercent, type ZoomMode } from '@reader/core';
import { ToolbarIcon } from './ToolbarIcon';

export interface ZoomControlsHandle {
  /** Reflect the scroller's zoom (set imperatively: zoom gestures never re-render React). */
  setZoom(mode: ZoomMode, zoom: number): void;
}

const PRESETS = [50, 75, 100, 125, 150, 200, 300, 400] as const;

/** −, a zoom select (fit width, fit page, presets, current custom %), +. */
export const ZoomControls = forwardRef<
  ZoomControlsHandle,
  { onMode: (mode: ZoomMode) => void; onStep: (dir: 1 | -1) => void }
>(function ZoomControls({ onMode, onStep }, ref) {
  const select = useRef<HTMLSelectElement>(null);
  const custom = useRef<HTMLOptionElement>(null);

  useImperativeHandle(ref, () => ({
    setZoom(mode, zoom) {
      const el = select.current;
      const opt = custom.current;
      if (!el || !opt) return;
      if (mode.kind !== 'custom') {
        el.value = mode.kind;
        opt.hidden = true;
        return;
      }
      const pct = zoomPercent(zoom);
      if ((PRESETS as readonly number[]).includes(pct)) {
        el.value = String(pct);
        opt.hidden = true;
      } else {
        opt.textContent = `${pct}%`;
        opt.hidden = false;
        el.value = 'custom';
      }
    },
  }));

  return (
    <div className="zoom-controls" role="group" aria-label="Zoom">
      <button type="button" aria-label="Zoom out" onClick={() => onStep(-1)}>
        −
      </button>
      <span className="zoom-controls__level">
        <select
          ref={select}
          aria-label="Zoom level"
          defaultValue="fit-width"
          onChange={(e) => {
            const v = e.currentTarget.value;
            if (v === 'fit-width' || v === 'fit-page') onMode({ kind: v });
            else if (v !== 'custom') onMode({ kind: 'custom', zoom: (Number(v) / 100) * ZOOM_100 });
          }}
        >
          <option value="fit-width">Fit width</option>
          <option value="fit-page">Fit page</option>
          {PRESETS.map((p) => (
            <option key={p} value={String(p)}>
              {p}%
            </option>
          ))}
          <option ref={custom} value="custom" hidden>
            custom
          </option>
        </select>
        <ToolbarIcon name="chevron-down" />
      </span>
      <button type="button" aria-label="Zoom in" onClick={() => onStep(1)}>
        +
      </button>
    </div>
  );
});
