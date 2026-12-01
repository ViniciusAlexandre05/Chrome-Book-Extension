import { useEffect, useState } from 'react';
import { DEFAULT_PAGE_IMAGE, pageFilterSpec, themePageRecolor, type Book } from '@reader/core';
import { useSettings, useTheme } from '../app-context';
import { pageColorsFilter } from '../theme/page-colors-filter';

/** "Today", "Yesterday", "3 days ago", a date, or "Not opened yet" (Library and folders). */
export function lastOpened(ms: number): string {
  if (ms <= 0) return 'Not opened yet'; // added to a folder, never read (T2.4.3)
  const days = Math.floor((Date.now() - ms) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(ms).toLocaleDateString();
}

/** Object URLs of the books' stored thumbnails, revoked when the list changes or unmounts. */
export function useBookThumbs(books: readonly Book[] | null): Map<string, string> {
  const [thumbs, setThumbs] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const urls = new Map<string, string>();
    for (const b of books ?? []) {
      if (b.thumbnail) urls.set(b.id, URL.createObjectURL(b.thumbnail as Blob));
    }
    setThumbs(urls);
    return () => {
      for (const u of urls.values()) URL.revokeObjectURL(u);
    };
  }, [books]);
  return thumbs;
}

/**
 * Thumbnails are stored in the page's own colors; they're shown in the reading theme, like
 * pages (the theme only: page-image adjustments are per book).
 */
export function useThumbFilter(): string {
  const theme = useTheme();
  const settings = useSettings();
  return pageColorsFilter(
    pageFilterSpec(themePageRecolor(theme, settings.theme.originalColors), DEFAULT_PAGE_IMAGE),
  );
}
