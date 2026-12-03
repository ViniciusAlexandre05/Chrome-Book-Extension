import {
  CROP_CSS_SCALE,
  EMBED_PAD,
  MAX_ZOOMED_CROP_DPR,
  PRIORITY,
  cropRequest,
  embedTag,
  removeEmbedAt,
  type Embed,
  type EquationEntry,
} from '@reader/core';
import type { SplitBridge } from '../split/split-bridge';
import type { NotebookEmbedStore } from './notebook-page-store';

export interface PageEmbedHost {
  store: NotebookEmbedStore;
  /** CSS px per notebook page point. */
  zoom(): number;
  bridge: SplitBridge | null;
  /** An embed from a book that isn't open beside the notebook was tapped. */
  onAway(embed: Embed): void;
}

interface EmbedView {
  embed: Embed;
  el: HTMLDivElement;
  canvas: HTMLCanvasElement;
  tag: HTMLSpanElement;
  /** The render request's owner in the book's scheduler (one per embed). */
  owner: string;
  stop: () => void;
}

const DELETE_ICON =
  '<svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

let nextOwner = 0;

/**
 * Equation embeds on one notebook page (§9.3, T2.5.4). Each draws its crop from the open book's
 * render cache (one budget for both panes, §9.4) through the reading theme's filter, sized to
 * the embed at the notebook's zoom; it stores only `bookId + page + bbox`. With another book (or
 * none) beside the notebook, an embed shows its tag only. Tap → the book jumps there.
 * Imperative DOM in the page slot, like the text layer.
 */
export class PageEmbedLayer {
  private readonly el: HTMLDivElement;
  private views: EmbedView[] = [];

  constructor(
    slotEl: HTMLElement,
    private readonly page: number,
    private readonly host: PageEmbedHost,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'nb-embed-layer';
    slotEl.prepend(this.el); // under the text and the ink
  }

  /** Rebuilds the page's embeds (after a load, a drop, a removal, or another book beside). */
  render(): void {
    const embeds = this.host.store.items(this.page);
    this.clear();
    if (!embeds) return;
    embeds.forEach((embed, i) => this.views.push(this.create(embed, i)));
  }

  /** The zoom changed: new sizes, and crops rendered for them. */
  layout(): void {
    for (const v of this.views) {
      this.position(v);
      this.draw(v);
    }
  }

  destroy(): void {
    this.clear();
    this.el.remove();
  }

  private clear(): void {
    for (const v of this.views) {
      v.stop();
      v.canvas.width = v.canvas.height = 0; // free the pixels now
      v.el.remove();
    }
    this.views = [];
  }

  private create(embed: Embed, index: number): EmbedView {
    const el = document.createElement('div');
    el.className = 'nb-embed';
    el.dataset.embed = String(index);
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    const canvas = document.createElement('canvas');
    canvas.className = 'nb-embed__crop';
    const tag = document.createElement('span');
    tag.className = 'nb-embed__tag';
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'nb-embed__delete';
    del.setAttribute(
      'aria-label',
      embed.kind === 'snip'
        ? 'Remove the snip from the page'
        : `Remove equation (${embed.label ?? ''}) from the page`,
    );
    del.innerHTML = DELETE_ICON;
    el.append(canvas, tag, del);
    this.el.append(el);
    const v: EmbedView = {
      embed,
      el,
      canvas,
      tag,
      owner: `nb-embed-${nextOwner++}`,
      stop: () => {},
    };
    el.addEventListener('click', (e) => {
      if (e.target instanceof Element && e.target.closest('.nb-embed__delete')) return;
      this.goTo(v);
    });
    el.addEventListener('keydown', (e) => {
      if (e.target !== el) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.goTo(v);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        this.remove(index);
      }
    });
    del.addEventListener('click', () => this.remove(index));
    this.position(v);
    this.label(v);
    this.draw(v);
    return v;
  }

  private remove(index: number): void {
    const embeds = this.host.store.items(this.page);
    if (!embeds) return;
    this.host.store.set(this.page, removeEmbedAt(embeds, index));
    this.render();
  }

  private goTo(v: EmbedView): void {
    const book = this.host.bridge?.book;
    const e = v.embed;
    if (!book || book.bookId !== e.bookId) {
      this.host.onAway(e);
      return;
    }
    const entry: EquationEntry = {
      label: e.label ?? '',
      page: e.page,
      bbox: e.bbox,
      confidence: 1,
    };
    book.goToEquation(entry);
  }

  private label(v: EmbedView): void {
    const book = this.host.bridge?.book;
    const here = book?.bookId === v.embed.bookId;
    const pageText = here && book ? book.pageText(v.embed.page) : `PDF p. ${v.embed.page + 1}`;
    const text = embedTag(v.embed, pageText);
    v.tag.textContent = text;
    const what = v.embed.kind === 'snip' ? 'Snip from' : 'Equation';
    v.el.setAttribute(
      'aria-label',
      here ? `${what} ${text}. Go to it in the book` : `${what} ${text}, from another book`,
    );
    v.el.dataset.state = here ? 'here' : 'away';
  }

  private position(v: EmbedView): void {
    const z = this.host.zoom();
    const s = v.el.style;
    s.transform = `translate(${v.embed.x * z}px, ${v.embed.y * z}px)`;
    s.width = `${v.embed.w * z}px`;
    s.height = `${v.embed.h * z}px`;
  }

  /** The crop at the embed's size on screen, from the book's cache (or asked of it). */
  private draw(v: EmbedView): void {
    v.stop();
    v.stop = () => {};
    const book = this.host.bridge?.book;
    const e = v.embed;
    const size = book?.bookId === e.bookId ? book.pageSize(e.page) : undefined;
    if (!book || !size) {
      v.canvas.width = v.canvas.height = 0;
      return;
    }
    const [x0, , x1] = e.bbox;
    // Device px per book point that fill the embed's width on screen.
    const perPt =
      (e.w * this.host.zoom() * (window.devicePixelRatio || 1)) / (x1 - x0 + 2 * EMBED_PAD);
    const crop = cropRequest(
      { label: e.label ?? '', page: e.page, bbox: e.bbox, confidence: 1 },
      size[0],
      size[1],
      perPt / CROP_CSS_SCALE,
      MAX_ZOOMED_CROP_DPR,
    );
    const { scheduler, filter } = book;
    const paint = (): boolean => {
      const bitmap = scheduler.exact(crop.page, crop.width, crop.clip);
      const ctx = v.canvas.getContext('2d');
      if (!bitmap || !ctx) return false;
      v.canvas.width = bitmap.width;
      v.canvas.height = bitmap.height;
      ctx.filter = filter; // the reading theme, as on the book's pages (§10.1)
      ctx.drawImage(bitmap, 0, 0);
      ctx.filter = 'none';
      return true;
    };
    if (paint()) return;
    const off = scheduler.onReady((page) => {
      if (page === crop.page && paint()) v.stop();
    });
    scheduler.setExtra(v.owner, [
      { page: crop.page, width: crop.width, clip: crop.clip, priority: PRIORITY.visible },
    ]);
    v.stop = () => {
      off();
      scheduler.setExtra(v.owner, []);
      v.stop = () => {};
    };
  }
}
