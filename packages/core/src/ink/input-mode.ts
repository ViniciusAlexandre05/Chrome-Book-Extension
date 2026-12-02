/**
 * What a pointer does on a page (§5.3 "Input modes"), decided at pointer-down:
 * - **Pen** (Windows pen, S Pen) always writes, on PC and tablet. Its barrel button or eraser end
 *   erases. A pen tap on an equation link still opens it.
 * - **Mouse** writes only in draw mode (the `D` toggle or an ink tool chosen on the toolbar),
 *   and only with the main button.
 * - **Touch** never writes: fingers scroll and zoom (palm rejection for free).
 */
export type InkToolChoice = 'pen' | 'highlighter' | 'eraser' | SelectTool;
/** Tools that pick something on the page instead of writing (T2.8.5–T2.8.6). */
export type SelectTool = 'text' | 'snip';
export type PointerAction = 'draw' | 'erase' | 'select' | 'navigate';

export function isSelectTool(tool: InkToolChoice): tool is SelectTool {
  return tool === 'text' || tool === 'snip';
}

/** The parts of a PointerEvent that decide (plain data, testable without a DOM). */
export interface PointerFacts {
  /** `PointerEvent.pointerType`: 'mouse' | 'pen' | 'touch', or something new. */
  pointerType: string;
  /** `PointerEvent.button` of the press (0 main, 2 barrel/right, 5 eraser). */
  button: number;
  /** `PointerEvent.buttons` bitmask (2 barrel/right, 32 eraser). */
  buttons: number;
  /** The press landed on an equation link (or another control on the page). */
  onControl: boolean;
}

export interface InkInputState {
  /** Mouse draw mode (the `D` toggle). Pens ignore it. */
  drawMode: boolean;
  tool: InkToolChoice;
  /** Ink can be written at all (a book is open and its ink is loaded). */
  enabled: boolean;
}

const BARREL = 2;
const ERASER = 32;
const ERASER_BUTTON = 5;

export function resolvePointerAction(p: PointerFacts, state: InkInputState): PointerAction {
  if (!state.enabled || p.onControl) return 'navigate';
  const toolAction: PointerAction =
    state.tool === 'eraser' ? 'erase' : isSelectTool(state.tool) ? 'select' : 'draw';
  switch (p.pointerType) {
    case 'pen':
      if ((p.buttons & (BARREL | ERASER)) !== 0 || p.button === ERASER_BUTTON) return 'erase';
      return toolAction;
    case 'mouse':
      return state.drawMode && p.button === 0 ? toolAction : 'navigate';
    default:
      // Touch, and pointer types we don't know: never ink by accident.
      return 'navigate';
  }
}
