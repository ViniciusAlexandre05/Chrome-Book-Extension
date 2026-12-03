import { useEffect, useId, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Rect } from '@reader/core';
import { usePlatform } from '../platform-context';
import { useFeedback } from '../feedback/FeedbackProvider';
import { IconButton } from '../controls/IconButton';
import { renderSnip } from './snip-image';
import { useSplitBridge } from '../split/split-bridge';

export interface Snip {
  page: number;
  rect: Rect;
  pageSize: { width: number; height: number };
}

/**
 * A snipped part of a page (T2.8.6, user request 2026-12-01: "easier to export to an agent"):
 * a preview, then Copy (as an image), Share (Android share sheet: send it to an AI app) or Save
 * as PNG. Esc or a tap outside closes it. In a folder split, *Add to notebook* (T2.5.5) puts it
 * on the notebook's page as a linked embed: `bookId + page + bbox`, rendered when shown.
 */
export function SnipPanel({
  doc,
  snip,
  bookTitle,
  onClose,
}: {
  doc: PDFDocumentProxy;
  snip: Snip;
  bookTitle: string;
  onClose: () => void;
}) {
  const platform = usePlatform();
  const feedback = useFeedback();
  const bridge = useSplitBridge();
  const id = useId();
  const [png, setPng] = useState<Uint8Array<ArrayBuffer> | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    let cancelled = false;
    let made: string | null = null;
    renderSnip(doc, snip.page, snip.rect, snip.pageSize).then(
      (bytes) => {
        if (cancelled) return;
        made = URL.createObjectURL(new Blob([bytes], { type: 'image/png' }));
        setPng(bytes);
        setUrl(made);
      },
      (err: unknown) => {
        if (import.meta.env.DEV) console.error(err);
        if (cancelled) return;
        feedback.show('The snip couldn’t be made. Try again.', { tone: 'error' });
        close.current();
      },
    );
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [doc, snip, feedback]);

  useEffect(() => {
    if (png) panel.current?.querySelector<HTMLElement>('.snip-panel__actions button')?.focus();
  }, [png]);

  const name = `${bookTitle} p${snip.page + 1} snip.png`;
  const request = png && { suggestedName: name, mimeType: 'image/png', data: png };
  const fail = (what: string) => (err: unknown) => {
    if (import.meta.env.DEV) console.error(err);
    feedback.show(what, { tone: 'error' });
  };

  return (
    <div
      className="reader-shell updates-window__backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panel}
        className="updates-window snip-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <h2 id={`${id}-title`}>Snip of page {snip.page + 1}</h2>
        <div className="snip-panel__preview">
          {url ? <img src={url} alt={`Snip of page ${snip.page + 1}`} /> : <span>Making…</span>}
        </div>
        <div className="updates-window__actions snip-panel__actions">
          {bridge && (
            <IconButton
              className="snip-panel__action"
              icon="to-notebook"
              label="Add to notebook"
              hint="Add to the notebook beside the book"
              onClick={() => {
                const book = bridge.book;
                const added =
                  !!book &&
                  bridge.dropInView({
                    kind: 'snip',
                    bookId: book.bookId,
                    page: snip.page,
                    bbox: snip.rect,
                  });
                if (added) {
                  feedback.show('Snip added to the notebook.');
                  onClose();
                } else {
                  feedback.show('The snip couldn’t be added. Try again.', { tone: 'error' });
                }
              }}
            >
              <span>Add to notebook</span>
            </IconButton>
          )}
          {platform.copyImage && (
            <IconButton
              className="snip-panel__action"
              icon="copy"
              label="Copy image"
              disabled={!png}
              onClick={() => {
                if (!png || !platform.copyImage) return;
                platform.copyImage(png).then(() => {
                  feedback.show('Snip copied.');
                  onClose();
                }, fail('This device won’t copy images. Use Share or Save instead.'));
              }}
            >
              <span>Copy</span>
            </IconButton>
          )}
          <IconButton
            className="snip-panel__action"
            icon="share"
            label="Share image"
            disabled={!request}
            onClick={() => {
              if (!request) return;
              platform.shareFile(request).then((r) => {
                if (r !== 'cancelled') onClose();
              }, fail('The snip couldn’t be shared.'));
            }}
          >
            <span>Share</span>
          </IconButton>
          <IconButton
            className="snip-panel__action"
            icon="save"
            label="Save image"
            disabled={!request}
            onClick={() => {
              if (!request) return;
              platform.saveFile(request).then((r) => {
                if (r === 'saved') onClose();
              }, fail('The snip couldn’t be saved.'));
            }}
          >
            <span>Save</span>
          </IconButton>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
