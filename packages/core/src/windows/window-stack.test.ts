import { describe, expect, it } from 'vitest';
import {
  EMPTY_STACK,
  MIN_WINDOW,
  clampAll,
  clampWindow,
  close,
  closeTopmost,
  moveTo,
  pin,
  raise,
  resizeTo,
  restore,
  windowId,
} from './window-stack.ts';

const vp = { width: 1200, height: 800 };
const win = (label: string, page = 1, x = 100, y = 100) => ({
  label,
  page,
  x,
  y,
  width: 400,
  height: 200,
});

describe('window stack', () => {
  it('pins windows on top of each other', () => {
    let s = pin(EMPTY_STACK, win('1.1'), vp, 6);
    s = pin(s, win('1.2'), vp, 6);
    expect(s.windows.map((w) => [w.label, w.z])).toEqual([
      ['1.1', 1],
      ['1.2', 2],
    ]);
  });

  it('pinning an open equation raises it instead of opening a second window', () => {
    let s = pin(EMPTY_STACK, win('1.1'), vp, 6);
    s = pin(s, win('1.2'), vp, 6);
    s = pin(s, win('1.1', 1, 500, 500), vp, 6);
    expect(s.windows).toHaveLength(2);
    expect(s.windows.find((w) => w.label === '1.1')).toMatchObject({ z: 3, x: 100 });
  });

  it('the same label from another page is another window (duplicates, §3.4)', () => {
    let s = pin(EMPTY_STACK, win('3.1', 10), vp, 6);
    s = pin(s, win('3.1', 40), vp, 6);
    expect(s.windows).toHaveLength(2);
    expect(windowId(s.windows[0]!)).toBe('3.1@10');
  });

  it('closes the oldest beyond the maximum', () => {
    let s = EMPTY_STACK;
    for (const l of ['1', '2', '3', '4']) s = pin(s, win(`1.${l}`), vp, 3);
    expect(s.windows.map((w) => w.label)).toEqual(['1.2', '1.3', '1.4']);
  });

  it('Esc closes the topmost; raise and close by id', () => {
    let s = pin(pin(pin(EMPTY_STACK, win('a.1'), vp, 6), win('a.2'), vp, 6), win('a.3'), vp, 6);
    s = raise(s, 'a.1@1');
    s = closeTopmost(s);
    expect(s.windows.map((w) => w.label)).toEqual(['a.2', 'a.3']);
    s = close(s, 'a.3@1');
    expect(s.windows.map((w) => w.label)).toEqual(['a.2']);
    expect(closeTopmost(EMPTY_STACK)).toBe(EMPTY_STACK);
  });

  it('keeps windows reachable when dragged and limits their size', () => {
    let s = pin(EMPTY_STACK, win('1.1'), vp, 6);
    s = moveTo(s, '1.1@1', 5000, -300, vp);
    expect(s.windows[0]).toMatchObject({ x: 1200 - 48, y: 0 });
    s = moveTo(s, '1.1@1', -1000, 900, vp);
    expect(s.windows[0]).toMatchObject({ x: 48 - 400, y: 800 - 48 });
    s = resizeTo(s, '1.1@1', 10, 10, vp);
    expect(s.windows[0]).toMatchObject({ width: MIN_WINDOW.width, height: MIN_WINDOW.height });
    s = resizeTo(s, '1.1@1', 9999, 9999, vp);
    expect(s.windows[0]).toMatchObject({ width: 1200, height: 800 });
  });

  it('clampAll pulls windows back after the browser window shrinks', () => {
    const s = pin(EMPTY_STACK, win('1.1', 1, 1100, 700), vp, 6);
    const small = clampAll(s, { width: 600, height: 400 });
    expect(small.windows[0]).toMatchObject({ x: 600 - 48, y: 400 - 48 });
  });

  it('clampWindow is idempotent', () => {
    const w = clampWindow({ ...win('1.1'), z: 1 }, vp);
    expect(clampWindow(w, vp)).toEqual(w);
  });
});

describe('restore', () => {
  it('drops junk and duplicates, keeps the newest up to max, renumbers z', () => {
    const s = restore(
      [
        { ...win('1.1'), z: 5 },
        { ...win('1.2'), z: 2 },
        { ...win('1.1'), z: 9 }, // duplicate of the first
        { label: 'x', x: 'nope' },
        null,
        { ...win('1.3'), z: 7 },
      ],
      vp,
      2,
    );
    expect(s.windows.map((w) => [w.label, w.z])).toEqual([
      ['1.1', 1],
      ['1.3', 2],
    ]);
  });
});
