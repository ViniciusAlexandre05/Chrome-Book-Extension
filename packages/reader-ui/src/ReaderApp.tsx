import { useEffect, useLayoutEffect, useState } from 'react';
import {
  APP_NAME,
  PDF_FILE_OPTIONS,
  resolveSettings,
  resolveTheme,
  warmFilterIntensity,
  type OpenedFile,
  type Platform,
} from '@reader/core';
import { PlatformProvider, usePlatform } from './platform-context';
import { applyComfortOverlays, applyTheme, applyUiSettings } from './theme/apply-theme';
import './styles/tokens.css';
import './styles/shell.css';

export interface ReaderAppProps {
  platform: Platform;
  /**
   * Global settings level, as stored (validated by resolveSettings). Until storage lands
   * (T1.1.1) hosts pass it directly; the web harness reads `?theme=` for tests and the bench.
   */
  settings?: unknown;
}

export function ReaderApp({ platform, settings }: ReaderAppProps) {
  // Layout effect: the theme must be on :root before the first paint, or dark themes flash light.
  useLayoutEffect(() => {
    const s = resolveSettings(settings);
    const now = new Date();
    const minutes = now.getHours() * 60 + now.getMinutes();
    const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const root = document.documentElement;
    applyTheme(root, resolveTheme(s.theme, { systemDark, minutesOfDay: minutes }));
    applyUiSettings(root, s.ui);
    applyComfortOverlays(root, warmFilterIntensity(s.theme, minutes), s.theme.extraDim);
  }, [settings]);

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

  // Startup budget (§10.2): bench/ reads this mark. Guarded because StrictMode runs effects twice.
  useEffect(() => {
    if (performance.getEntriesByName('app-ready', 'mark').length === 0) {
      performance.mark('app-ready');
    }
  }, []);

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
    <main className="reader-shell">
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
