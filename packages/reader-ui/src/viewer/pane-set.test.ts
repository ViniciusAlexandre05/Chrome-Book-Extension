import { describe, expect, it } from 'vitest';
import type { ViewPosition, ZoomMode } from '@reader/core';
import { PaneSet, type PdfView } from './pane-set';

interface Fake {
  id: number;
  pos: ViewPosition;
  zoom: ZoomMode;
  destroyed: boolean;
  calls: string[];
}

function setup() {
  const made: Fake[] = [];
  const set = new PaneSet((_el, index, from) => {
    const f: Fake = {
      id: index,
      pos: from?.position ?? { page: 0, pageOffset: 0, zoom: 1 },
      zoom: from?.zoom ?? { kind: 'fit-width' },
      destroyed: false,
      calls: [],
    };
    made.push(f);
    const view = {
      position: () => f.pos,
      zoomMode: () => f.zoom,
      scrollToPosition: () => {},
      setFilter: () => f.calls.push('filter'),
      setCrop: () => f.calls.push('crop'),
      setLinks: () => f.calls.push('links'),
      setSizes: () => f.calls.push('sizes'),
      destroy: () => {
        f.destroyed = true;
      },
    };
    return view as unknown as PdfView;
  });
  const el = () => ({}) as HTMLElement;
  return { set, made, el };
}

describe('PaneSet', () => {
  it('opens new panes at the focused pane’s place and zoom', () => {
    const { set, made, el } = setup();
    const a = el();
    set.sync([a]);
    made[0]!.pos = { page: 41, pageOffset: 0.3, zoom: 1.5 };
    made[0]!.zoom = { kind: 'custom', zoom: 1.5 };
    set.sync([a, el()]);
    expect(made).toHaveLength(2);
    expect(made[1]!.pos).toEqual({ page: 41, pageOffset: 0.3, zoom: 1.5 });
    expect(made[1]!.zoom).toEqual({ kind: 'custom', zoom: 1.5 });
    expect(made[0]!.destroyed).toBe(false); // same container: kept
  });

  it('closes extra panes and keeps focus in range', () => {
    const { set, made, el } = setup();
    const a = el();
    set.sync([a, el(), el(), el()]);
    expect(set.focus(3)).toBe(true);
    expect(set.focus(3)).toBe(false);
    set.sync([a]);
    expect(made.slice(1).every((f) => f.destroyed)).toBe(true);
    expect(set.focusedIndex()).toBe(0);
    expect(set.all()).toHaveLength(1);
  });

  it('broadcasts book-wide state and replays it to panes opened later', () => {
    const { set, made, el } = setup();
    const a = el();
    set.sync([a]);
    set.setFilter('url(#x)');
    set.setCrop(() => [0, 0, 1, 1]);
    set.setLinks(() => []);
    set.setSizes([[612, 792]]);
    expect(made[0]!.calls).toEqual(['filter', 'crop', 'links', 'sizes']);
    set.sync([a, el()]);
    expect(made[1]!.calls).toEqual(['filter', 'crop', 'links', 'sizes']);
  });

  it('ignores focusing a pane that does not exist', () => {
    const { set, el } = setup();
    set.sync([el()]);
    expect(set.focus(2)).toBe(false);
    expect(set.focusedIndex()).toBe(0);
  });

  it('destroy closes every pane', () => {
    const { set, made, el } = setup();
    set.sync([el(), el()]);
    set.destroy();
    expect(made.every((f) => f.destroyed)).toBe(true);
    expect(set.focused()).toBeNull();
  });
});
