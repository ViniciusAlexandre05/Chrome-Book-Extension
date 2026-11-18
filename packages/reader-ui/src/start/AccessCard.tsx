import type { UrlAccess } from '@reader/core';
import { usePlatform } from '../platform-context';

function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/**
 * Shown when a PDF URL couldn't be read and the host knows why (§13.1 "Local files"): explains
 * the one thing the user can do and offers a button for it.
 */
export function AccessCard({
  url,
  access,
  onRetry,
}: {
  url: string;
  access: Extract<UrlAccess, 'needs-file-access' | 'needs-site-permission'>;
  onRetry: () => void;
}) {
  const platform = usePlatform();

  if (access === 'needs-file-access') {
    return (
      <section className="access-card" aria-labelledby="access-card-title">
        <h2 id="access-card-title">Allow access to files on this computer</h2>
        <p>
          Chrome only lets the reader open PDFs from your computer after you allow it. In the
          extension&apos;s settings, turn on <strong>Allow access to file URLs</strong>, then try
          again.
        </p>
        <div className="access-card__actions">
          <button type="button" onClick={() => void platform.openFileAccessSettings()}>
            Open extension settings
          </button>
          <button type="button" onClick={onRetry}>
            Try again
          </button>
        </div>
      </section>
    );
  }

  const host = hostOf(url);
  return (
    <section className="access-card" aria-labelledby="access-card-title">
      <h2 id="access-card-title">Allow reading PDFs from {host}</h2>
      <p>
        {host} doesn&apos;t let other pages read its files. Chrome can allow the reader to read PDFs
        from this one site.
      </p>
      <div className="access-card__actions">
        <button
          type="button"
          onClick={() => {
            void platform.requestUrlAccess(url).then((granted) => {
              if (granted) onRetry();
            });
          }}
        >
          Allow access to {host}
        </button>
      </div>
    </section>
  );
}
