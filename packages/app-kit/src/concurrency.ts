export interface ConcurrencyOptions {
  /** The most tasks to have running at once. Anything below 1 counts as 1. */
  limit: number;
  /** Aborting it starts no further tasks and rejects the returned promise with the signal's reason. */
  signal?: AbortSignal;
}

/**
 * Runs `task` over `items` with at most `limit` running at once and resolves with one outcome per
 * item, in input order, in the shape `Promise.allSettled` uses. A task that throws is recorded as
 * rejected and the rest carry on.
 *
 * `slot` is a number from 0 to limit - 1 that no other running task holds: with one worker per
 * slot, `workers[slot]` is always free. On abort, tasks already running are not interrupted;
 * stop them through the same signal, or by terminating their workers.
 */
export function mapConcurrent<T, R>(
  items: readonly T[],
  task: (item: T, index: number, slot: number) => Promise<R>,
  { limit, signal }: ConcurrencyOptions,
): Promise<PromiseSettledResult<R>[]> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const outcomes = new Array<PromiseSettledResult<R>>(items.length);
    let next = 0;

    const runSlot = async (slot: number): Promise<void> => {
      while (next < items.length && !signal?.aborted) {
        const index = next++;
        try {
          outcomes[index] = { status: 'fulfilled', value: await task(items[index], index, slot) };
        } catch (reason) {
          outcomes[index] = { status: 'rejected', reason };
        }
      }
    };

    const onAbort = (): void => reject(signal?.reason);
    signal?.addEventListener('abort', onAbort, { once: true });
    const slots = Math.min(items.length, Math.max(1, Math.floor(limit) || 1));
    void Promise.all(Array.from({ length: slots }, (_, slot) => runSlot(slot))).then(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(outcomes);
    });
  });
}

/**
 * How many workers are worth starting on this machine: one core is left to the page, and beyond
 * four the gain is small next to the memory each engine holds.
 */
export function workerCount(): number {
  // Some browsers withhold the core count; assuming two keeps a slow machine responsive.
  const cores = navigator.hardwareConcurrency || 2;
  return Math.min(4, Math.max(1, cores - 1));
}
