/**
 * Runs tasks no more than `most` at a time, whoever hands them in, in the order in which they came.
 * @param {number} most
 */
export function limiter(most) {
  let running = 0;
  /** @type {(() => void)[]} */
  const waiting = [];
  /** @template T @param {() => Promise<T>} task @returns {Promise<T>} */
  return async function run(task) {
    if (running < most) running += 1;
    else await new Promise((resolve) => waiting.push(() => resolve(undefined)));
    try {
      return await task();
    } finally {
      // A place that comes free goes to the next in line, and is counted as free only when there is none.
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}
