import { describe, expect, it } from 'vitest';
import { resolvePointerAction, type InkInputState, type PointerFacts } from './input-mode.ts';

const state = (s: Partial<InkInputState> = {}): InkInputState => ({
  drawMode: false,
  tool: 'pen',
  enabled: true,
  ...s,
});
const press = (p: Partial<PointerFacts>): PointerFacts => ({
  pointerType: 'mouse',
  button: 0,
  buttons: 1,
  onControl: false,
  ...p,
});

describe('resolvePointerAction', () => {
  it('a pen always writes, with or without draw mode', () => {
    expect(resolvePointerAction(press({ pointerType: 'pen' }), state())).toBe('draw');
    expect(resolvePointerAction(press({ pointerType: 'pen' }), state({ drawMode: true }))).toBe(
      'draw',
    );
  });

  it("the pen's barrel button and eraser end erase", () => {
    const pen = { pointerType: 'pen' };
    expect(resolvePointerAction(press({ ...pen, button: 2, buttons: 2 }), state())).toBe('erase');
    expect(resolvePointerAction(press({ ...pen, button: 0, buttons: 3 }), state())).toBe('erase');
    expect(resolvePointerAction(press({ ...pen, button: 5, buttons: 32 }), state())).toBe('erase');
    expect(resolvePointerAction(press({ ...pen, button: 5, buttons: 0 }), state())).toBe('erase');
  });

  it('the eraser tool makes the pen (and a drawing mouse) erase', () => {
    const s = state({ tool: 'eraser', drawMode: true });
    expect(resolvePointerAction(press({ pointerType: 'pen' }), s)).toBe('erase');
    expect(resolvePointerAction(press({}), s)).toBe('erase');
  });

  it('copy text and snip tools select with the pen and a drawing mouse, never with fingers', () => {
    for (const tool of ['text', 'snip'] as const) {
      const s = state({ tool, drawMode: true });
      expect(resolvePointerAction(press({ pointerType: 'pen' }), s)).toBe('select');
      expect(resolvePointerAction(press({}), s)).toBe('select');
      expect(resolvePointerAction(press({ pointerType: 'touch' }), s)).toBe('navigate');
      // The barrel button still erases.
      expect(resolvePointerAction(press({ pointerType: 'pen', buttons: 2 }), s)).toBe('erase');
    }
  });

  it('a mouse writes only in draw mode, and only with the main button', () => {
    expect(resolvePointerAction(press({}), state())).toBe('navigate');
    expect(resolvePointerAction(press({}), state({ drawMode: true }))).toBe('draw');
    expect(resolvePointerAction(press({}), state({ drawMode: true, tool: 'highlighter' }))).toBe(
      'draw',
    );
    expect(resolvePointerAction(press({ button: 2, buttons: 2 }), state({ drawMode: true }))).toBe(
      'navigate',
    );
    expect(resolvePointerAction(press({ button: 1, buttons: 4 }), state({ drawMode: true }))).toBe(
      'navigate',
    );
  });

  it('fingers never write (they scroll and zoom), whatever the mode or tool', () => {
    for (const tool of ['pen', 'highlighter', 'eraser'] as const) {
      expect(
        resolvePointerAction(press({ pointerType: 'touch' }), state({ drawMode: true, tool })),
      ).toBe('navigate');
    }
  });

  it('unknown pointer types never write', () => {
    expect(resolvePointerAction(press({ pointerType: '' }), state({ drawMode: true }))).toBe(
      'navigate',
    );
  });

  it('a press on a link or control navigates (a pen tap still opens an equation)', () => {
    expect(resolvePointerAction(press({ pointerType: 'pen', onControl: true }), state())).toBe(
      'navigate',
    );
    expect(resolvePointerAction(press({ onControl: true }), state({ drawMode: true }))).toBe(
      'navigate',
    );
  });

  it('nothing writes while ink is unavailable', () => {
    expect(resolvePointerAction(press({ pointerType: 'pen' }), state({ enabled: false }))).toBe(
      'navigate',
    );
  });
});
