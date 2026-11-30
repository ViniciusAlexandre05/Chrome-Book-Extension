import { useEffect } from 'react';
import { KeepAwakePolicy, type WakeLockHandle } from '@reader/core';
import { usePlatform } from '../platform-context';

/** Inputs that mean "still reading". Scroll is captured so the page scroller's own scroll counts. */
const INPUTS = ['pointerdown', 'keydown', 'wheel', 'scroll'] as const;

/**
 * Keeps the screen on while the book is in use (T2.2.4): held from opening, released after
 * `minutes` without input, taken again on the next input. 0 = never.
 */
export function useKeepAwake(minutes: number): void {
  const platform = usePlatform();
  useEffect(() => {
    if (minutes <= 0) return;
    const policy = new KeepAwakePolicy(minutes, performance.now());
    let lock: Promise<WakeLockHandle> | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fail = (err: unknown) => {
      // Not user-facing: the system timeout simply applies.
      if (import.meta.env.DEV) console.error('keep screen on failed', err);
    };
    const release = () => {
      const held = lock;
      lock = null;
      held?.then((h) => h.release()).catch(fail);
    };
    const check = () => {
      clearTimeout(timer);
      const left = policy.remaining(performance.now());
      if (left === null) return release();
      if (!lock) {
        lock = platform.keepAwake();
        lock.catch(fail);
      }
      timer = setTimeout(check, left + 50);
    };
    // Per-event cost is one comparison while the lock is held (scroll fires every frame: keep
    // it off the 16 ms frame budget); the timer re-checks the idle time itself.
    const onInput = () => {
      policy.input(performance.now());
      if (!lock) check();
    };
    const opts = { capture: true, passive: true };
    for (const type of INPUTS) document.addEventListener(type, onInput, opts);
    check();
    return () => {
      for (const type of INPUTS) document.removeEventListener(type, onInput, opts);
      clearTimeout(timer);
      release();
    };
  }, [platform, minutes]);
}
