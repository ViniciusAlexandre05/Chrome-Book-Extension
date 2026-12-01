import { useRef, useSyncExternalStore } from 'react';
import type { FeedbackMessage, FeedbackStore } from './feedback-store';

/**
 * Status messages centered over the screen (T2.8.1). The layer is fixed and ignores pointers, so
 * it never moves or blocks what's under it; only the message card itself takes taps. Messages
 * fade (opacity only); the last text stays in the card while it fades out, so nothing pops.
 */
export function StatusLayer({ store }: { store: FeedbackStore }) {
  const { message, busy } = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const last = useRef<FeedbackMessage | null>(null);
  if (message) last.current = message;
  const shown = last.current;

  return (
    <div className="status-layer">
      <div
        className="status-layer__msg"
        role="status"
        aria-live="polite"
        data-tone={shown?.tone ?? 'info'}
        data-shown={message ? 'true' : 'false'}
        onClick={() => {
          if (message) store.dismiss(message.id);
        }}
      >
        {shown && (
          <>
            <span className="status-layer__text" aria-hidden={message ? undefined : true}>
              {shown.text}
            </span>
            {message?.action && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  store.dismiss(message.id);
                  message.action?.run();
                }}
              >
                {message.action.label}
              </button>
            )}
            {message?.sticky && (
              <button
                type="button"
                className="status-layer__close"
                aria-label="Dismiss message"
                onClick={(e) => {
                  e.stopPropagation();
                  store.dismiss(message.id);
                }}
              >
                ×
              </button>
            )}
          </>
        )}
      </div>
      <div className="status-layer__busy" data-shown={busy ? 'true' : 'false'}>
        <span className="status-layer__spinner" aria-hidden="true" />
        {busy && <span className="visually-hidden">Working…</span>}
      </div>
    </div>
  );
}
