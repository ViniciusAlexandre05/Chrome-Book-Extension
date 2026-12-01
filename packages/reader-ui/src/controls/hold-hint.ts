import { placeHint } from './hint-position';

/** Touch or S Pen press without moving this long shows the button's name (and won't act). */
export const HOLD_MS = 450;
/** Mouse hover this long shows it. */
export const HOVER_MS = 600;
/** Moving farther than this (CSS px) during a press is a scroll or drag, not a hold. */
const MOVE_SLOP = 8;
/** The click that follows a hold's release is swallowed within this window. */
const SWALLOW_MS = 600;

/**
 * One hint element for the whole app (T2.8.3), outside React: showing a hint is a text change, a
 * measure and a move, with no re-render. Colors come from the theme's CSS variables.
 */
let hintEl: HTMLDivElement | null = null;
let owner: HTMLElement | null = null;

function hintNode(): HTMLDivElement {
  if (hintEl?.isConnected) return hintEl;
  hintEl = document.createElement('div');
  hintEl.className = 'hold-hint';
  hintEl.setAttribute('aria-hidden', 'true'); // the button's aria-label already carries the name
  hintEl.dataset.shown = 'false';
  document.body.append(hintEl);
  return hintEl;
}

function showHint(anchor: HTMLElement, text: string) {
  const el = hintNode();
  el.textContent = text;
  const r = anchor.getBoundingClientRect();
  const p = placeHint(
    { left: r.left, top: r.top, width: r.width, height: r.height },
    { width: el.offsetWidth, height: el.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
  );
  el.style.transform = `translate(${Math.round(p.left)}px, ${Math.round(p.top)}px)`;
  el.dataset.shown = 'true';
  owner = anchor;
}

function hideHint(anchor: HTMLElement) {
  if (owner !== anchor || !hintEl) return;
  hintEl.dataset.shown = 'false';
  owner = null;
}

/**
 * Hold-to-label on a button: touch/pen hold (and the release doesn't press it), mouse hover, and
 * keyboard focus show its name above it. A quick tap acts at once. Returns the cleanup.
 */
export function attachHoldHint(button: HTMLElement, text: () => string): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let press: { x: number; y: number; id: number } | null = null;
  let held = false;
  let swallowUntil = 0;

  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  const onPointerDown = (e: PointerEvent) => {
    stop();
    hideHint(button);
    held = false;
    if (e.pointerType === 'mouse') return;
    press = { x: e.clientX, y: e.clientY, id: e.pointerId };
    timer = setTimeout(() => {
      held = true;
      showHint(button, text());
    }, HOLD_MS);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!press || e.pointerId !== press.id || held) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_SLOP) {
      stop();
      press = null;
    }
  };
  const onPointerEnd = () => {
    stop();
    press = null;
    if (!held) return;
    held = false;
    hideHint(button);
    swallowUntil = performance.now() + SWALLOW_MS;
  };
  const onClick = (e: MouseEvent) => {
    if (performance.now() > swallowUntil) return;
    swallowUntil = 0;
    // On the button itself, before React's root listener: the hold never presses it.
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onContextMenu = (e: Event) => {
    // Android's long-press menu would cut the hold short (and isn't wanted on a button).
    if (timer !== undefined || held) e.preventDefault();
  };
  const onEnter = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    stop();
    timer = setTimeout(() => showHint(button, text()), HOVER_MS);
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    stop();
    hideHint(button);
  };
  const onFocus = () => {
    if (button.matches(':focus-visible')) showHint(button, text());
  };
  const onBlur = () => hideHint(button);

  button.addEventListener('pointerdown', onPointerDown);
  button.addEventListener('pointermove', onPointerMove);
  button.addEventListener('pointerup', onPointerEnd);
  button.addEventListener('pointercancel', onPointerEnd);
  button.addEventListener('click', onClick);
  button.addEventListener('contextmenu', onContextMenu);
  button.addEventListener('pointerenter', onEnter);
  button.addEventListener('pointerleave', onLeave);
  button.addEventListener('focus', onFocus);
  button.addEventListener('blur', onBlur);
  return () => {
    stop();
    hideHint(button);
    button.removeEventListener('pointerdown', onPointerDown);
    button.removeEventListener('pointermove', onPointerMove);
    button.removeEventListener('pointerup', onPointerEnd);
    button.removeEventListener('pointercancel', onPointerEnd);
    button.removeEventListener('click', onClick);
    button.removeEventListener('contextmenu', onContextMenu);
    button.removeEventListener('pointerenter', onEnter);
    button.removeEventListener('pointerleave', onLeave);
    button.removeEventListener('focus', onFocus);
    button.removeEventListener('blur', onBlur);
  };
}
