import { createContext, useContext } from 'react';
import { NO_NUMBERING, pageNumberText, type PageNumbering } from '@reader/core';

/** The open book's printed page numbering (T2.2.7), for every "p. N" in the book's UI. */
export const PageNumberingContext = createContext<PageNumbering>(NO_NUMBERING);

/** `(page) => "p. 74"`: a 0-based PDF page as the book prints it. */
export function usePageNumber(): (page: number) => string {
  const numbering = useContext(PageNumberingContext);
  return (page) => pageNumberText(page, numbering);
}
