import { useState } from 'react';
import { APP_NAME, PDF_FILE_OPTIONS, type OpenedFile, type Platform } from '@reader/core';
import { PlatformProvider, usePlatform } from './platform-context';

export function ReaderApp({ platform }: { platform: Platform }) {
  return (
    <PlatformProvider platform={platform}>
      <ReaderShell />
    </PlatformProvider>
  );
}

// Temporary shell until the viewer lands (T1.1.x): proves the Platform wiring end to end.
function ReaderShell() {
  const platform = usePlatform();
  const [file, setFile] = useState<OpenedFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function openFile() {
    setError(null);
    try {
      const opened = await platform.openFile(PDF_FILE_OPTIONS);
      if (opened) setFile(opened);
    } catch (e) {
      if (import.meta.env.DEV) console.error(e);
      setError("Couldn't open that file.");
    }
  }

  return (
    <main>
      <h1>{APP_NAME}</h1>
      <button type="button" onClick={() => void openFile()}>
        Open file…
      </button>
      <p role="status" data-device-class={platform.getDeviceClass()}>
        {file ? `${file.name} · ${file.size.toLocaleString()} bytes` : (error ?? '')}
      </p>
    </main>
  );
}
