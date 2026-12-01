import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUSY_DELAY_MS, INFO_SHOW_MS, createFeedbackStore } from './feedback-store';

describe('feedback store (T2.8.1)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('starts quiet', () => {
    const s = createFeedbackStore();
    expect(s.getSnapshot()).toEqual({ message: null, busy: false });
  });

  it('shows an info message and fades it out on its own', () => {
    const s = createFeedbackStore();
    s.show('Moved to Documents.');
    expect(s.getSnapshot().message).toMatchObject({ text: 'Moved to Documents.', tone: 'info' });
    vi.advanceTimersByTime(INFO_SHOW_MS - 1);
    expect(s.getSnapshot().message).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(s.getSnapshot().message).toBeNull();
  });

  it('keeps errors until dismissed', () => {
    const s = createFeedbackStore();
    s.show('Couldn’t open it.', { tone: 'error' });
    vi.advanceTimersByTime(INFO_SHOW_MS * 10);
    const m = s.getSnapshot().message;
    expect(m?.tone).toBe('error');
    s.dismiss(m?.id ?? -1);
    expect(s.getSnapshot().message).toBeNull();
  });

  it('keeps messages with an action, and sticky ones', () => {
    const s = createFeedbackStore();
    s.show('Choose it again.', { action: { label: 'Choose…', run: () => {} } });
    vi.advanceTimersByTime(INFO_SHOW_MS * 2);
    expect(s.getSnapshot().message?.text).toBe('Choose it again.');
    s.show('Adding 1 of 3…', { sticky: true });
    vi.advanceTimersByTime(INFO_SHOW_MS * 2);
    expect(s.getSnapshot().message?.text).toBe('Adding 1 of 3…');
  });

  it('a newer message replaces the older one, and the old timer cannot hide it', () => {
    const s = createFeedbackStore();
    s.show('first');
    vi.advanceTimersByTime(INFO_SHOW_MS - 10);
    s.show('second');
    vi.advanceTimersByTime(20);
    expect(s.getSnapshot().message?.text).toBe('second');
  });

  it('dismissing an old id leaves the current message alone', () => {
    const s = createFeedbackStore();
    s.show('old', { tone: 'error' });
    const oldId = s.getSnapshot().message?.id ?? -1;
    s.show('new', { tone: 'error' });
    s.dismiss(oldId);
    expect(s.getSnapshot().message?.text).toBe('new');
  });

  it('clear(key) removes only the message with that key', () => {
    const s = createFeedbackStore();
    s.show('Adding…', { key: 'adding', sticky: true });
    s.clear('other');
    expect(s.getSnapshot().message?.text).toBe('Adding…');
    s.clear('adding');
    expect(s.getSnapshot().message).toBeNull();
  });

  it('shows the busy indicator only when work outlasts the delay', () => {
    const s = createFeedbackStore();
    const quick = s.busy();
    vi.advanceTimersByTime(BUSY_DELAY_MS - 1);
    quick();
    vi.advanceTimersByTime(BUSY_DELAY_MS);
    expect(s.getSnapshot().busy).toBe(false);

    const slow = s.busy();
    vi.advanceTimersByTime(BUSY_DELAY_MS);
    expect(s.getSnapshot().busy).toBe(true);
    slow();
    expect(s.getSnapshot().busy).toBe(false);
  });

  it('stays busy until every overlapping task ends; ending twice is harmless', () => {
    const s = createFeedbackStore();
    const a = s.busy();
    const b = s.busy();
    vi.advanceTimersByTime(BUSY_DELAY_MS);
    a();
    a();
    expect(s.getSnapshot().busy).toBe(true);
    b();
    expect(s.getSnapshot().busy).toBe(false);
  });

  it('notifies subscribers on change and returns a stable snapshot otherwise', () => {
    const s = createFeedbackStore();
    const fn = vi.fn();
    const off = s.subscribe(fn);
    const before = s.getSnapshot();
    expect(s.getSnapshot()).toBe(before);
    s.show('hi');
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    s.show('again');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('dispose cancels pending timers', () => {
    const s = createFeedbackStore();
    s.show('hi');
    s.busy();
    s.dispose();
    vi.advanceTimersByTime(INFO_SHOW_MS * 2);
    expect(s.getSnapshot()).toMatchObject({ busy: false });
  });
});
