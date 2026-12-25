/** The filter over the message list. */
export type Search =
  | { kind: 'off' }
  /** The folder is being read through for the first search of it. */
  | { kind: 'reading'; done: number; total: number }
  | { kind: 'found'; count: number }
  | { kind: 'failed' };
