import type { Bundle } from '@reader/core';

export type BundleRequest =
  { type: 'encode'; bundle: Bundle } | { type: 'decode'; buffer: ArrayBuffer };

export type BundleResponse =
  | { type: 'encoded'; buffer: ArrayBuffer }
  | { type: 'decoded'; bundle: Bundle }
  | { type: 'error'; message: string; notBundle: boolean };
