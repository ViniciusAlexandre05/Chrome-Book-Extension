import type { BaseRecord } from '@reader/core';

/** Where time and ids come from; injectable so tests are deterministic. */
export interface RecordEnv {
  now(): number;
  uuid(): string;
}

export const defaultEnv: RecordEnv = {
  now: () => Date.now(),
  uuid: () => crypto.randomUUID(),
};

/** The fields a caller provides; `id`, timestamps and `deleted` are managed here. */
export type RecordData<T extends BaseRecord> = Omit<T, keyof BaseRecord>;

export function newRecord<T extends BaseRecord>(data: RecordData<T>, env = defaultEnv): T {
  const now = env.now();
  return { ...data, id: env.uuid(), createdAt: now, updatedAt: now, deleted: false } as T;
}

/**
 * Applies changes and bumps `updatedAt`. Strictly increasing even when the clock hasn't moved
 * (or went backwards), so last-write-wins merging (§8) always sees the newer edit as newer.
 */
export function touch<T extends BaseRecord>(
  record: T,
  changes: Partial<RecordData<T>> = {},
  env = defaultEnv,
): T {
  return { ...record, ...changes, updatedAt: Math.max(env.now(), record.updatedAt + 1) };
}

/** Tombstone (CLAUDE.md: delete = `deleted: true`; hard deletes only in an explicit purge). */
export function softDelete<T extends BaseRecord>(record: T, env = defaultEnv): T {
  return { ...touch(record, {}, env), deleted: true };
}

/** Brings a tombstoned record back, e.g. ink written again on a page whose ink was erased. */
export function revive<T extends BaseRecord>(
  record: T,
  changes: Partial<RecordData<T>>,
  env = defaultEnv,
): T {
  return { ...touch(record, changes, env), deleted: false };
}
