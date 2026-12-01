/**
 * Status messages and the "still working" indicator (T2.8.1). One message at a time, shown in
 * the middle of the screen by <StatusLayer>; a newer message replaces the older one. Plain TS
 * (no React) so the timing is unit-tested with fake timers.
 */

/** How long an info message stays before fading out on its own. */
export const INFO_SHOW_MS = 4000;
/** Work quicker than this shows nothing at all: no flash of "loading" for a fast open. */
export const BUSY_DELAY_MS = 400;

export type FeedbackTone = 'info' | 'error';

export interface FeedbackAction {
  label: string;
  run: () => void;
}

export interface FeedbackMessage {
  id: number;
  text: string;
  tone: FeedbackTone;
  action?: FeedbackAction;
  /** Stays until dismissed (errors, messages with an action, progress). */
  sticky: boolean;
  key?: string;
}

export interface ShowOptions {
  tone?: FeedbackTone;
  action?: FeedbackAction;
  /** Keep it on screen until dismissed or replaced (progress such as "Adding 2 of 5…"). */
  sticky?: boolean;
  /** Lets `clear(key)` remove this message later without touching newer ones. */
  key?: string;
}

export interface FeedbackSnapshot {
  message: FeedbackMessage | null;
  busy: boolean;
}

export interface FeedbackStore {
  show(text: string, options?: ShowOptions): void;
  dismiss(id: number): void;
  clear(key: string): void;
  /** Marks work in progress; call the returned function when it ends (safe to call twice). */
  busy(): () => void;
  subscribe(listener: () => void): () => void;
  getSnapshot(): FeedbackSnapshot;
  dispose(): void;
}

export function createFeedbackStore(): FeedbackStore {
  let snapshot: FeedbackSnapshot = { message: null, busy: false };
  let nextId = 1;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let busyTimer: ReturnType<typeof setTimeout> | undefined;
  let busyCount = 0;
  const listeners = new Set<() => void>();

  function set(next: Partial<FeedbackSnapshot>) {
    snapshot = { ...snapshot, ...next };
    for (const l of listeners) l();
  }

  function dismiss(id: number) {
    if (snapshot.message?.id !== id) return;
    clearTimeout(hideTimer);
    set({ message: null });
  }

  return {
    show(text, options = {}) {
      clearTimeout(hideTimer);
      const tone = options.tone ?? 'info';
      const sticky = options.sticky === true || tone === 'error' || options.action !== undefined;
      const message: FeedbackMessage = { id: nextId++, text, tone, sticky };
      if (options.action) message.action = options.action;
      if (options.key !== undefined) message.key = options.key;
      set({ message });
      if (!sticky) hideTimer = setTimeout(() => dismiss(message.id), INFO_SHOW_MS);
    },
    dismiss,
    clear(key) {
      const m = snapshot.message;
      if (m?.key === key) dismiss(m.id);
    },
    busy() {
      busyCount++;
      if (busyCount === 1) busyTimer = setTimeout(() => set({ busy: true }), BUSY_DELAY_MS);
      let ended = false;
      return () => {
        if (ended) return;
        ended = true;
        busyCount--;
        if (busyCount > 0) return;
        clearTimeout(busyTimer);
        if (snapshot.busy) set({ busy: false });
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    dispose() {
      clearTimeout(hideTimer);
      clearTimeout(busyTimer);
      listeners.clear();
    },
  };
}
