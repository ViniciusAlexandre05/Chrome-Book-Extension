import { describe, expect, it } from 'vitest';
import { InkController } from './ink-controller';
import { parseInkToolMemory } from './ink-tool-memory';

const PRESETS = {
  pen: [
    { slot: 0, width: 1 },
    { slot: 1, width: 2 },
  ],
  highlighter: [
    { slot: 0, width: 10 },
    { slot: 1, width: 16 },
  ],
};
const line = new Float32Array([0, 0, 0.5, 20, 20, 0.5, 40, 0, 0.5]);

describe('InkController toolbar state (T1.5.6)', () => {
  it('starts from the first preset; color and width are chosen apart', () => {
    const ink = new InkController(PRESETS);
    expect(ink.style()).toEqual({ tool: 'pen', slot: 0, width: 1 });
    ink.setSize(1);
    expect(ink.style()).toEqual({ tool: 'pen', slot: 0, width: 2 }); // thick keeps the color
    ink.setColor(3);
    expect(ink.style()).toEqual({ tool: 'pen', slot: 3, width: 2 });
  });

  it('each writing tool keeps its own color and width; the eraser keeps the last one', () => {
    const ink = new InkController(PRESETS);
    ink.setColor(2);
    ink.setTool('highlighter');
    expect(ink.style()).toEqual({ tool: 'highlighter', slot: 0, width: 10 });
    ink.setColor(1);
    ink.setTool('eraser');
    expect(ink.toolbar()).toMatchObject({ tool: 'eraser', writing: 'highlighter', slot: 1 });
    ink.setTool('pen');
    expect(ink.style().slot).toBe(2);
  });

  it('the snapshot is stable until something changes, and tracks undo/redo', () => {
    const ink = new InkController(PRESETS);
    const a = ink.toolbar();
    expect(ink.toolbar()).toBe(a);
    expect(a.canUndo).toBe(false);
    let calls = 0;
    ink.onStateChange(() => calls++);
    ink.commit(0, line, ink.style());
    const b = ink.toolbar();
    expect(b).not.toBe(a);
    expect(b).toMatchObject({ canUndo: true, canRedo: false });
    ink.undo();
    expect(ink.toolbar()).toMatchObject({ canUndo: false, canRedo: true });
    expect(calls).toBe(2);
    ink.setColor(ink.toolbar().slot); // no change, no notification
    expect(calls).toBe(2);
  });

  it('remembers and restores tools, colors and widths', () => {
    const ink = new InkController(PRESETS);
    ink.setTool('highlighter');
    ink.setColor(3);
    ink.setSize(1);
    ink.setTool('eraser');
    const m = ink.memory();
    const other = new InkController(PRESETS);
    other.restore(m);
    expect(other.toolbar()).toMatchObject({
      tool: 'eraser',
      writing: 'highlighter',
      slot: 3,
      size: 1,
    });
    expect(parseInkToolMemory(JSON.stringify(m))).toEqual(m);
  });
});

describe('parseInkToolMemory', () => {
  it('rejects missing, damaged or out-of-range values', () => {
    const ok = {
      tool: 'pen',
      writing: 'pen',
      pen: { slot: 1, size: 0 },
      highlighter: { slot: 0, size: 1 },
    };
    expect(parseInkToolMemory(JSON.stringify(ok))).toEqual(ok);
    expect(parseInkToolMemory(null)).toBeNull();
    expect(parseInkToolMemory('{not json')).toBeNull();
    expect(parseInkToolMemory('[]')).toBeNull();
    expect(parseInkToolMemory(JSON.stringify({ ...ok, tool: 'laser' }))).toBeNull();
    expect(parseInkToolMemory(JSON.stringify({ ...ok, writing: 'eraser' }))).toBeNull();
    expect(parseInkToolMemory(JSON.stringify({ ...ok, pen: { slot: 4, size: 0 } }))).toBeNull();
    expect(parseInkToolMemory(JSON.stringify({ ...ok, pen: { slot: 1, size: 2 } }))).toBeNull();
  });
});
