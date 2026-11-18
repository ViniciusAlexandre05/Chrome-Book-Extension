import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { BudgetCache } from './budget-cache.ts';

function make(budget: number) {
  const evicted: string[] = [];
  const cache = new BudgetCache<string>({ budget, onEvict: (k) => evicted.push(k) });
  return { cache, evicted };
}

describe('BudgetCache', () => {
  it('evicts least recently used entries over budget', () => {
    const { cache, evicted } = make(10);
    cache.set('a', 'A', 4);
    cache.set('b', 'B', 4);
    cache.get('a'); // a is now most recent
    cache.set('c', 'C', 4); // 12 > 10: evict LRU = b
    expect(evicted).toEqual(['b']);
    expect(cache.keys()).toEqual(['a', 'c']);
    expect(cache.size).toBe(8);
  });

  it('peek does not change recency', () => {
    const { cache, evicted } = make(8);
    cache.set('a', 'A', 4);
    cache.set('b', 'B', 4);
    cache.peek('a');
    cache.set('c', 'C', 4);
    expect(evicted).toEqual(['a']);
  });

  it('never evicts pinned entries, even over budget', () => {
    const { cache, evicted } = make(8);
    cache.set('a', 'A', 4);
    cache.set('b', 'B', 4);
    cache.setPinned(['a', 'b']);
    cache.set('c', 'C', 4);
    expect(evicted).toEqual(['c']); // the only unpinned one goes, even though it's newest
    expect(cache.free).toBe(0);
    cache.setPinned(['b']);
    cache.set('d', 'D', 4);
    expect(evicted).toEqual(['c', 'a']);
  });

  it('counts external usage against the budget', () => {
    const { cache, evicted } = make(10);
    cache.set('a', 'A', 4);
    cache.set('b', 'B', 4);
    cache.setExternalUsage(6);
    expect(evicted).toEqual(['a']);
    expect(cache.free).toBe(0);
  });

  it('replacing a key evicts the old value and re-counts its size', () => {
    const { cache, evicted } = make(100);
    cache.set('a', 'A1', 10);
    cache.set('a', 'A2', 20);
    expect(evicted).toEqual(['a']);
    expect(cache.size).toBe(20);
    expect(cache.get('a')).toBe('A2');
  });

  it('delete, clear and setBudget evict through the callback', () => {
    const { cache, evicted } = make(100);
    cache.set('a', 'A', 10);
    cache.set('b', 'B', 10);
    cache.set('c', 'C', 10);
    expect(cache.delete('a')).toBe(true);
    expect(cache.delete('zz')).toBe(false);
    cache.setBudget(10);
    expect(evicted).toEqual(['a', 'b']);
    cache.clear();
    expect(evicted).toEqual(['a', 'b', 'c']);
    expect(cache.size).toBe(0);
  });

  it('rejects negative or NaN sizes', () => {
    const { cache } = make(10);
    expect(() => cache.set('a', 'A', -1)).toThrow(RangeError);
    expect(() => cache.set('a', 'A', Number.NaN)).toThrow(RangeError);
  });

  it('keeps its accounting exact under random operations', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.record({
              op: fc.constant('set' as const),
              k: fc.integer({ min: 0, max: 9 }),
              s: fc.integer({ min: 0, max: 30 }),
            }),
            fc.record({ op: fc.constant('get' as const), k: fc.integer({ min: 0, max: 9 }) }),
            fc.record({ op: fc.constant('del' as const), k: fc.integer({ min: 0, max: 9 }) }),
            fc.record({
              op: fc.constant('pin' as const),
              ks: fc.array(fc.integer({ min: 0, max: 9 }), { maxLength: 3 }),
            }),
          ),
          { maxLength: 80 },
        ),
        (ops) => {
          // Model: key → [value id, size]. Values are unique ids, so evicting a replaced value
          // (same key, old id) doesn't remove the new one from the model.
          const live = new Map<string, [number, number]>();
          let pinned = new Set<string>();
          let nextId = 0;
          const cache = new BudgetCache<number>({
            budget: 50,
            onEvict: (k, v) => {
              if (live.get(k)?.[0] === v) live.delete(k);
            },
          });
          for (const o of ops) {
            if (o.op === 'set') {
              const id = nextId++;
              live.set(`${o.k}`, [id, o.s]);
              cache.set(`${o.k}`, id, o.s);
            } else if (o.op === 'get') cache.get(`${o.k}`);
            else if (o.op === 'del') cache.delete(`${o.k}`);
            else {
              pinned = new Set(o.ks.map(String));
              cache.setPinned(pinned);
            }
            // Accounting matches the live set, and we're within budget unless pins prevent it.
            const total = [...live.values()].reduce((a, [, size]) => a + size, 0);
            expect(cache.size).toBe(total);
            expect(new Set(cache.keys())).toEqual(new Set(live.keys()));
            const unpinnedLive = [...live.keys()].filter((k) => !pinned.has(k));
            if (cache.free < 0) {
              // Over budget only when nothing unpinned is left to evict.
              expect(unpinnedLive).toEqual([]);
            }
          }
        },
      ),
    );
  });
});
