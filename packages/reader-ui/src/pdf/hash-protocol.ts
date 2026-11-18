export type HashRequest =
  { type: 'start' } | { type: 'chunk'; buffer: ArrayBuffer } | { type: 'finish' };

export type HashResponse =
  | { type: 'ready' }
  | { type: 'ack' }
  | { type: 'digest'; hex: string }
  | { type: 'error'; message: string };
