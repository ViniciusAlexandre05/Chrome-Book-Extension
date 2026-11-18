/**
 * Budgets (`bench/budgets.json`) and the pass/fail check. Pure: the runner feeds it the metrics.
 */

export interface Limit {
  max?: number;
  min?: number;
}

export interface ScenarioBudget {
  /** Where the budget comes from, e.g. "PLAN.md §10.2 Open a book". */
  spec?: string;
  metrics: Record<string, Limit>;
}

export interface BudgetFile {
  scenarios: Record<string, ScenarioBudget>;
}

export type Metrics = Record<string, number>;

export interface Check {
  metric: string;
  value: number;
  limit: Limit;
  ok: boolean;
}

export interface ScenarioResult {
  ok: boolean;
  checks: Check[];
  /** Reported metrics that have no budget: recorded for trends, never fail. */
  info: Metrics;
  error?: string;
}

export interface RunResult {
  ok: boolean;
  scenarios: Record<string, ScenarioResult>;
  /** Budgeted scenarios that weren't run (not implemented yet, or filtered out). */
  pending: string[];
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseBudgets(raw: unknown): BudgetFile {
  if (!isObject(raw) || !isObject(raw.scenarios)) {
    throw new Error('budgets: expected an object with "scenarios"');
  }
  const scenarios: Record<string, ScenarioBudget> = {};
  for (const [name, s] of Object.entries(raw.scenarios)) {
    if (!isObject(s) || !isObject(s.metrics)) {
      throw new Error(`budgets: scenario "${name}" needs "metrics"`);
    }
    const metrics: Record<string, Limit> = {};
    for (const [metric, l] of Object.entries(s.metrics)) {
      if (!isObject(l) || (l.max === undefined && l.min === undefined)) {
        throw new Error(`budgets: ${name}.${metric} needs max or min`);
      }
      const limit: Limit = {};
      for (const key of ['max', 'min'] as const) {
        const v = l[key];
        if (v === undefined) continue;
        if (typeof v !== 'number' || !Number.isFinite(v)) {
          throw new Error(`budgets: ${name}.${metric}.${key} must be a number`);
        }
        limit[key] = v;
      }
      metrics[metric] = limit;
    }
    scenarios[name] = {
      metrics,
      ...(typeof s.spec === 'string' ? { spec: s.spec } : {}),
    };
  }
  return { scenarios };
}

function within(value: number, limit: Limit): boolean {
  if (!Number.isFinite(value)) return false;
  if (limit.max !== undefined && value > limit.max) return false;
  if (limit.min !== undefined && value < limit.min) return false;
  return true;
}

/** Compares each scenario's metrics (or the error it threw) with its budget. */
export function checkRun(budgets: BudgetFile, results: Record<string, Metrics | Error>): RunResult {
  const scenarios: Record<string, ScenarioResult> = {};
  for (const [name, result] of Object.entries(results)) {
    const budget = budgets.scenarios[name];
    if (result instanceof Error) {
      scenarios[name] = { ok: false, checks: [], info: {}, error: result.message };
      continue;
    }
    if (!budget) {
      scenarios[name] = {
        ok: false,
        checks: [],
        info: result,
        error: 'no budget in bench/budgets.json: every scenario must be checked',
      };
      continue;
    }
    const checks = Object.entries(budget.metrics).map(([metric, limit]) => {
      const value = result[metric] ?? Number.NaN;
      return { metric, value, limit, ok: within(value, limit) };
    });
    const info = Object.fromEntries(
      Object.entries(result).filter(([metric]) => !(metric in budget.metrics)),
    );
    scenarios[name] = { ok: checks.every((c) => c.ok), checks, info };
  }
  return {
    ok: Object.values(scenarios).every((s) => s.ok),
    scenarios,
    pending: Object.keys(budgets.scenarios).filter((name) => !(name in results)),
  };
}
