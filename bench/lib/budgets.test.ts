import { describe, expect, it } from 'vitest';
import { checkRun, parseBudgets, type BudgetFile } from './budgets.ts';

const budgets: BudgetFile = parseBudgets({
  scenarios: {
    a: { spec: 'x', metrics: { frameP95Ms: { max: 16.7 }, fps: { min: 45 } } },
    later: { spec: 'not built yet', metrics: { 'mark:open': { max: 1000 } } },
  },
});

describe('parseBudgets', () => {
  it('rejects a metric without max or min', () => {
    expect(() => parseBudgets({ scenarios: { a: { metrics: { m: {} } } } })).toThrow(/max or min/);
  });

  it('rejects non-numeric limits', () => {
    expect(() => parseBudgets({ scenarios: { a: { metrics: { m: { max: '5' } } } } })).toThrow(
      /number/,
    );
  });

  it('rejects a file without scenarios', () => {
    expect(() => parseBudgets({})).toThrow(/scenarios/);
    expect(() => parseBudgets(null)).toThrow(/scenarios/);
  });
});

describe('checkRun', () => {
  it('passes when every metric is within its limit', () => {
    const r = checkRun(budgets, { a: { frameP95Ms: 16.7, fps: 60 } });
    expect(r.ok).toBe(true);
    expect(r.scenarios.a?.checks.every((c) => c.ok)).toBe(true);
  });

  it('fails a max miss and a min miss', () => {
    const r = checkRun(budgets, { a: { frameP95Ms: 20, fps: 30 } });
    expect(r.ok).toBe(false);
    expect(r.scenarios.a?.checks.filter((c) => !c.ok).map((c) => c.metric)).toEqual([
      'frameP95Ms',
      'fps',
    ]);
  });

  it('fails a budgeted metric the scenario did not report (NaN or absent)', () => {
    expect(checkRun(budgets, { a: { frameP95Ms: Number.NaN, fps: 60 } }).ok).toBe(false);
    expect(checkRun(budgets, { a: { fps: 60 } }).ok).toBe(false);
  });

  it('fails a scenario that ran without any budget', () => {
    const r = checkRun(budgets, { a: { frameP95Ms: 1, fps: 60 }, rogue: { x: 1 } });
    expect(r.ok).toBe(false);
    expect(r.scenarios.rogue?.error).toMatch(/no budget/);
  });

  it('lists budgeted scenarios that have not run as pending, without failing', () => {
    const r = checkRun(budgets, { a: { frameP95Ms: 1, fps: 60 } });
    expect(r.ok).toBe(true);
    expect(r.pending).toEqual(['later']);
  });

  it('keeps unbudgeted extra metrics as info', () => {
    const r = checkRun(budgets, { a: { frameP95Ms: 1, fps: 60, heapUsedMB: 12 } });
    expect(r.ok).toBe(true);
    expect(r.scenarios.a?.info).toEqual({ heapUsedMB: 12 });
  });

  it('fails a scenario that threw', () => {
    const r = checkRun(budgets, { a: new Error('boom') });
    expect(r.ok).toBe(false);
    expect(r.scenarios.a?.error).toBe('boom');
  });
});
