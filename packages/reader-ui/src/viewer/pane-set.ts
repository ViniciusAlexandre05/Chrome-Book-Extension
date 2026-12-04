import type { Crop, PageSize, PagingMode, SpreadMode, ViewPosition, ZoomMode } from '@reader/core';
import type { PageLink, PageScroller } from './page-scroller';

/**
 * A document shown in a split-view pane (PLAN.md §2 "Generic panes"). v1 has one kind, the PDF
 * page scroller; v2 adds notebooks, images and the annotations view behind the same interface.
 */
export interface DocumentView {
  position(): ViewPosition;
  scrollToPosition(position: Pick<ViewPosition, 'page' | 'pageOffset'>): void;
  zoomMode(): ZoomMode;
  setFilter(filter: string): void;
  destroy(): void;
}

/** The v1 document view (PdfView): a virtualized page scroller. */
export type PdfView = PageScroller;

/** Creates the view of pane `index` in `container`, starting at `from` (the focused pane's place). */
export type PaneFactory = (
  container: HTMLElement,
  index: number,
  from: { position: ViewPosition; zoom: ZoomMode } | null,
) => PdfView;

/**
 * The panes of the open book (T1.4.1): one view per pane container, all sharing the book's
 * document and render scheduler. Book-wide state (theme filter, trim, links, page sizes) is
 * broadcast and remembered for panes opened later; navigation acts on the focused pane.
 */
export class PaneSet {
  private views: PdfView[] = [];
  private containers: HTMLElement[] = [];
  private focusedAt = 0;
  private filter: string | null = null;
  private crop: ((page: number) => Crop) | null = null;
  private spread: SpreadMode = 'none';
  private paging: PagingMode = 'continuous';
  private links: ((page: number) => readonly PageLink[]) | null = null;
  private sizes: readonly PageSize[] | null = null;
  private readonly make: PaneFactory;

  constructor(make: PaneFactory) {
    this.make = make;
  }

  /**
   * Matches views to the current pane containers: kept where the container is unchanged, new
   * ones opened at the focused pane's place, extra ones closed.
   */
  sync(containers: readonly HTMLElement[]): void {
    const focused = this.focused();
    const from = focused ? { position: focused.position(), zoom: focused.zoomMode() } : null;
    const next: PdfView[] = [];
    containers.forEach((el, i) => {
      const kept = this.containers[i] === el ? this.views[i] : undefined;
      if (kept) {
        next.push(kept);
        return;
      }
      this.views[i]?.destroy();
      const view = this.make(el, i, from);
      if (this.filter !== null) view.setFilter(this.filter);
      if (this.crop) view.setCrop(this.crop);
      if (this.spread !== 'none') view.setSpread(this.spread);
      if (this.paging !== 'continuous') view.setPaging(this.paging);
      if (this.links) view.setLinks(this.links);
      if (this.sizes) view.setSizes(this.sizes);
      next.push(view);
    });
    for (const view of this.views.slice(containers.length)) view.destroy();
    this.views = next;
    this.containers = [...containers];
    this.focusedAt = Math.min(this.focusedAt, Math.max(0, next.length - 1));
  }

  focused(): PdfView | null {
    return this.views[this.focusedAt] ?? null;
  }

  focusedIndex(): number {
    return this.focusedAt;
  }

  focusedContainer(): HTMLElement | null {
    return this.containers[this.focusedAt] ?? null;
  }

  isFocused(index: number): boolean {
    return index === this.focusedAt;
  }

  /** Makes pane `index` the one navigation acts on; true if focus moved. */
  focus(index: number): boolean {
    if (index === this.focusedAt || !this.views[index]) return false;
    this.focusedAt = index;
    return true;
  }

  all(): readonly PdfView[] {
    return this.views;
  }

  setFilter(filter: string): void {
    this.filter = filter;
    for (const v of this.views) v.setFilter(filter);
  }

  setPaging(paging: PagingMode): void {
    this.paging = paging;
    for (const v of this.views) v.setPaging(paging);
  }

  setSpread(spread: SpreadMode): void {
    this.spread = spread;
    for (const v of this.views) v.setSpread(spread);
  }

  setCrop(crop: (page: number) => Crop): void {
    this.crop = crop;
    for (const v of this.views) v.setCrop(crop);
  }

  setLinks(links: (page: number) => readonly PageLink[]): void {
    this.links = links;
    for (const v of this.views) v.setLinks(links);
  }

  setSizes(sizes: readonly PageSize[]): void {
    this.sizes = sizes;
    for (const v of this.views) v.setSizes(sizes);
  }

  destroy(): void {
    for (const v of this.views) v.destroy();
    this.views = [];
    this.containers = [];
  }
}
