import { createContext, useContext, type ReactNode } from 'react';
import type { Theme } from '@reader/core';
import type { Repositories } from '@reader/storage';

const ReposContext = createContext<Repositories | null>(null);
const ThemeContext = createContext<Theme | null>(null);

export function AppProviders({
  repos,
  theme,
  children,
}: {
  repos: Repositories;
  theme: Theme;
  children: ReactNode;
}) {
  return (
    <ReposContext.Provider value={repos}>
      <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>
    </ReposContext.Provider>
  );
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
