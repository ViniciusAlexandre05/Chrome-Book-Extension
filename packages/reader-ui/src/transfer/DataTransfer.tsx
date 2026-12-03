import { useRef, useState } from 'react';
import { useRepos } from '../app-context';
import { useFeedback } from '../feedback/FeedbackProvider';
import { usePlatform } from '../platform-context';
import { NotABundleError } from './bundle-file';
import {
  BUNDLE_FILE_OPTIONS,
  BUNDLE_MIME,
  exportData,
  importData,
  importMessage,
} from './data-transfer';

/**
 * Export data / Import data on the start screen (§8, T2.6.1c). Export makes the `.bookdata`
 * file, then offers Share (Android: Quick Share or Bluetooth to the PC) and Save. Import picks
 * a `.bookdata` file and merges it; `onImported` lets the screens read the data again.
 */
export function DataTransfer({ onImported }: { onImported: () => void }) {
  const platform = usePlatform();
  const repos = useRepos();
  const feedback = useFeedback();
  const [made, setMade] = useState<{ name: string; bytes: Uint8Array<ArrayBuffer> } | null>(null);
  const busyRef = useRef(false);

  async function once(work: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    const done = feedback.busy();
    try {
      await work();
    } finally {
      done();
      busyRef.current = false;
    }
  }

  const doExport = () =>
    once(async () => {
      try {
        setMade(await exportData({ platform, repos }));
      } catch (err) {
        if (import.meta.env.DEV) console.error(err);
        feedback.show('The data couldn’t be exported. Try again.', { tone: 'error' });
      }
    });

  const doImport = () =>
    once(async () => {
      const file = await platform.openFile(BUNDLE_FILE_OPTIONS);
      if (!file) return;
      try {
        const bytes = await platform.readRange(file, 0, file.size);
        const result = await importData(bytes, { platform, repos });
        feedback.show(importMessage(result), result.filesFailed > 0 ? { tone: 'error' } : {});
        onImported();
      } catch (err) {
        if (import.meta.env.DEV) console.error(err);
        feedback.show(
          err instanceof NotABundleError
            ? `“${file.name}” isn’t reader data (a .bookdata file).`
            : 'The data couldn’t be imported. Nothing was changed.',
          { tone: 'error' },
        );
      } finally {
        platform.closeFile(file);
      }
    });

  const request = made && { suggestedName: made.name, mimeType: BUNDLE_MIME, data: made.bytes };
  return (
    <div className="data-transfer">
      <button type="button" onClick={() => void doExport()}>
        Export data…
      </button>
      <button type="button" onClick={() => void doImport()}>
        Import data…
      </button>
      {made && request && (
        <div
          className="data-transfer__panel"
          role="dialog"
          aria-label="Export data"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setMade(null);
            }
          }}
        >
          <p>
            <strong>{made.name}</strong> is ready (
            {Math.max(1, Math.round(made.bytes.length / 1024))} KB): your notes, ink, markers,
            folders and notebooks. Send it to your other device and choose <em>Import data…</em>{' '}
            there. PDFs aren’t included.
          </p>
          <div className="data-transfer__actions">
            <button
              type="button"
              autoFocus
              onClick={() => {
                platform.shareFile(request).then(
                  (r) => r !== 'cancelled' && setMade(null),
                  () => feedback.show('The file couldn’t be shared.', { tone: 'error' }),
                );
              }}
            >
              Share
            </button>
            <button
              type="button"
              onClick={() => {
                platform.saveFile(request).then(
                  (r) => {
                    if (r === 'saved') {
                      feedback.show(`Saved ${made.name}.`);
                      setMade(null);
                    }
                  },
                  () => feedback.show('The file couldn’t be saved.', { tone: 'error' }),
                );
              }}
            >
              Save
            </button>
            <button type="button" onClick={() => setMade(null)}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
