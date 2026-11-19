import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { Settings, Theme } from '@reader/core';
import type { Repositories } from '@reader/storage';
import type { SettingsStore } from './settings/settings-store';

const ReposContext = createContext<Repositories | null>(null);
const ThemeContext = createContext<Theme | null>(null);
const SettingsContext = createContext<SettingsStore | null>(null);

export function AppProviders({
  repos,
  theme,
  settings,
  children,
}: {
  repos: Repositories;
  theme: Theme;
  settings: SettingsStore;
  children: ReactNode;
}) {
  return (
    <ReposContext.Provider value={repos}>
      <SettingsContext.Provider value={settings}>
        <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
      </SettingsContext.Provider>
    </ReposContext.Provider>
  );
}

export function useSettingsStore(): SettingsStore {
  const store = useContext(SettingsContext);
  if (!store) throw new Error('useSettingsStore() needs <AppProviders> above it');
  return store;
}

/** Effective settings; re-renders only when they change (never per frame). */
export function useSettings(): Settings {
  const store = useSettingsStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export function useRepos(): Repositories {
  const repos = useContext(ReposContext);
  if (!repos) throw new Error('useRepos() needs <AppProviders> above it');
  return repos;
}

/** The active reading theme (resolved settings + time of day + system dark mode). */
export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error('useTheme() needs <AppProviders> above it');
  return theme;
}
