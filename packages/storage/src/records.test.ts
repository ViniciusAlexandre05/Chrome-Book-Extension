import { describe, expect, it } from 'vitest';
import type { Marker } from '@reader/core';
import { defaultEnv, newRecord, revive, softDelete, touch, type RecordData } from './records.ts';
import { testEnv } from './test-utils.ts';

const markerData: RecordData<Marker> = {
  bookId: 'b',
  name: 'p. 74',
  colorSlot: 0,
  order: 0,
  page: 73,
  pageOffset: 0.25,
  zoom: 1,
};

describe('record helpers', () => {
  it('newRecord adds id, equal timestamps and deleted=false', () => {
    const env = testEnv(500);
    const r = newRecord<Marker>(markerData, env);
    expect(r).toEqual({
      ...markerData,
      id: '00000000-0000-4000-8000-000000000001',
      createdAt: 500,
      updatedAt: 500,
      deleted: false,
    });
  });

  it('the default env makes RFC 4122 v4 UUIDs', () => {
    const r = newRecord<Marker>(markerData, defaultEnv);
    expect(r.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('touch applies changes, keeps createdAt and bumps updatedAt', () => {
    const env = testEnv(500);
    const r = newRecord<Marker>(markerData, env);
    env.advance(10);
    const t = touch(r, { name: 'Jacobian' }, env);
    expect(t).toMatchObject({ name: 'Jacobian', createdAt: 500, updatedAt: 510, id: r.id });
    expect(r.name).toBe('p. 74'); // not mutated
  });

  it('touch keeps updatedAt strictly increasing when the clock stalls or goes back', () => {
    const env = testEnv(500);
    const r = newRecord<Marker>(markerData, env);
    expect(touch(r, {}, env).updatedAt).toBe(501);
    env.set(100);
    expect(touch(r, {}, env).updatedAt).toBe(501);
  });

  it('softDelete tombstones and bumps updatedAt; revive brings it back', () => {
    const env = testEnv(500);
    const r = newRecord<Marker>(markerData, env);
    env.advance(5);
    const d = softDelete(r, env);
    expect(d).toMatchObject({ deleted: true, updatedAt: 505 });
    env.advance(5);
    const v = revive(d, { page: 1 }, env);
    expect(v).toMatchObject({ deleted: false, updatedAt: 510, page: 1, createdAt: 500 });
  });
});
