import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InkController } from './ink-controller';
import { InkInput } from './ink-input';

/** Just enough of a scroller element for InkInput: events, capture, dataset. */
class FakeContainer extends EventTarget {
  dataset: Record<string, string> = {};
  setPointerCapture(): void {}
  append(): void {}
}

const PRESETS = { pen: [{ slot: 0, width: 1 }], highlighter: [{ slot: 0, width: 10 }] };

function event(type: string, props: Record<string, unknown>): Event {
  return Object.assign(new Event(type, { cancelable: true }), props);
}

const pointer = (type: string, pointerType: string, buttons = 1) =>
  event(type, {
    pointerType,
    pointerId: pointerType === 'pen' ? 2 : 1,
    button: 0,
    buttons,
    clientX: 5,
    clientY: 5,
    pressure: 0.5,
  });

/** Chrome's TouchEvent: no `touchType` (that's Safari), so a stylus touch looks like a finger. */
const touchStart = () => event('touchstart', { changedTouches: [{}] });

describe('InkInput pen vs finger touches (T2.3.1, found on the Tab S6 Lite)', () => {
  let container: FakeContainer;
  beforeEach(() => {
    vi.stubGlobal('Element', function Element() {}); // nothing is an Element here: no controls
    container = new FakeContainer();
    const mapper = { pageAt: () => ({ page: 0, x: 10, y: 10 }), toPage: () => ({ x: 10, y: 10 }) };
    new InkInput(container as unknown as HTMLElement, mapper, new InkController(PRESETS));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("prevents the touch that follows a pen's pointerdown, so it can't turn into a scroll", () => {
    container.dispatchEvent(pointer('pointerdown', 'pen'));
    const t = touchStart();
    container.dispatchEvent(t);
    expect(t.defaultPrevented).toBe(true);
  });

  it('leaves finger touches alone (fingers scroll), also right after a pen lifted', () => {
    const finger = touchStart();
    container.dispatchEvent(pointer('pointerdown', 'touch'));
    container.dispatchEvent(finger);
    expect(finger.defaultPrevented).toBe(false);

    // A pen that sends no touch events (Windows): its flag must not swallow a later finger.
    container.dispatchEvent(pointer('pointerdown', 'pen'));
    container.dispatchEvent(pointer('pointerup', 'pen', 0));
    const later = touchStart();
    container.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });
});
