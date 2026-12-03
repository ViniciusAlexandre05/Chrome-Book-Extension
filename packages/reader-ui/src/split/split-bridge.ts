import { createContext, useContext } from 'react';
import type { EquationDrop, EquationEntry, PageSize } from '@reader/core';
import type { RenderScheduler } from '../render/render-scheduler';

/** What the book pane lends the notebook pane (T2.5.4): its renders and its jumps. */
export interface SplitBook {
  bookId: string;
  /** The book's render scheduler: embeds draw from its cache (one budget, §9.4). */
  scheduler: RenderScheduler;
  /** The reading theme's GPU filter for page bitmaps, and a key that changes with it. */
  filter: string;
  filterKey: string;
  pageSize(page: number): PageSize | undefined;
  /** "p. 74", as the book prints it (T2.2.7). */
  pageText(page: number): string;
  /** Jumps the book pane to the equation (a remembered jump: ↩ Return comes back). */
  goToEquation(entry: EquationEntry): void;
}

/** Where a dragged equation can land: true if it was taken. */
export type EquationDropTarget = (drop: EquationDrop, clientX: number, clientY: number) => boolean;

/**
 * The link between a folder split's two panes (T2.5.4). The book registers itself when its
 * renderer is ready; the notebook registers where equations can be dropped. Plain mutable state
 * with listeners: nothing here re-renders React.
 */
export class SplitBridge {
  private bookNow: SplitBook | null = null;
  private target: { el: HTMLElement; drop: EquationDropTarget } | null = null;
  private readonly listeners = new Set<() => void>();

  get book(): SplitBook | null {
    return this.bookNow;
  }

  setBook(book: SplitBook | null): void {
    this.bookNow = book;
    for (const fn of this.listeners) fn();
  }

  onBook(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** The notebook pane: `el` is where drops count (highlighted while an equation is over it). */
  setDropTarget(el: HTMLElement | null, drop: EquationDropTarget | null): void {
    this.target = el && drop ? { el, drop } : null;
  }

  /** The drop area under a client point, if any. */
  targetAt(clientX: number, clientY: number): HTMLElement | null {
    const t = this.target;
    if (!t) return null;
    const r = t.el.getBoundingClientRect();
    const inside =
      clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
    return inside ? t.el : null;
  }

  drop(drop: EquationDrop, clientX: number, clientY: number): boolean {
    const t = this.target;
    if (!t || !this.targetAt(clientX, clientY)) return false;
    return t.drop(drop, clientX, clientY);
  }

  /** A tap instead of a drag: the equation goes in the middle of the notebook's view. */
  dropInView(drop: EquationDrop): boolean {
    const t = this.target;
    if (!t) return false;
    const r = t.el.getBoundingClientRect();
    return t.drop(drop, r.left + r.width / 2, r.top + r.height / 2);
  }
}

export const SplitBridgeContext = createContext<SplitBridge | null>(null);

export const useSplitBridge = (): SplitBridge | null => useContext(SplitBridgeContext);
