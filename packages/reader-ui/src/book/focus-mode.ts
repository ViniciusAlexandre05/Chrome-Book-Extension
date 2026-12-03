/** A press that moves less than this (CSS px) is a tap. */
const TAP_SLOP_PX = 10;

/**
 * Focus mode (§10.1, T1.7.3): the book's toolbars slide away after `delay` ms with nothing to
 * do, and come back on a mouse move, a tap or keyboard focus into them. Scrolling the pages
 * (wheel, fling, keys) leaves them hidden: that's reading. Imperative: an attribute on the book
 * view (`data-chrome-hidden`) and one timer, so a mouse move costs no React render (§4).
 */
export class FocusMode {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private down: { x: number; y: number; id: number } | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly chrome: HTMLElement,
    private readonly delay: number,
  ) {
    root.addEventListener('pointermove', this.onMove, { passive: true });
    root.addEventListener('pointerdown', this.onDown, { passive: true });
    root.addEventListener('pointerup', this.onUp, { passive: true });
    chrome.addEventListener('focusin', this.show);
    this.show();
  }

  destroy(): void {
    if (this.timer) clearTimeout(this.timer);
    this.root.removeEventListener('pointermove', this.onMove);
    this.root.removeEventListener('pointerdown', this.onDown);
    this.root.removeEventListener('pointerup', this.onUp);
    this.chrome.removeEventListener('focusin', this.show);
    delete this.root.dataset.chromeHidden;
  }

  /** Bars in, and out again after the delay (not while focus or the pointer is on them). */
  private readonly show = (): void => {
    if (this.root.dataset.chromeHidden !== undefined) delete this.root.dataset.chromeHidden;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(this.hide, this.delay);
  };

  private readonly hide = (): void => {
    this.timer = null;
    const active = document.activeElement;
    if (this.chrome.contains(active) || this.chrome.matches(':hover')) {
      this.timer = setTimeout(this.hide, this.delay); // in use: try again later
      return;
    }
    this.root.dataset.chromeHidden = '';
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse') this.show();
  };

  private readonly onDown = (e: PointerEvent): void => {
    this.down = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };

  private readonly onUp = (e: PointerEvent): void => {
    const d = this.down;
    this.down = null;
    if (!d || d.id !== e.pointerId || e.pointerType === 'mouse') return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < TAP_SLOP_PX) this.show(); // a tap, not a fling
  };
}
