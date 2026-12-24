const TURN_EVERY_MS = 50;

/**
 * A checkpoint for long loops. It throws the signal's reason once the signal is aborted, and now
 * and then lets the event loop turn: inside a Web Worker an abort arrives as a message, which is
 * only delivered between tasks, so a loop that never gives way would never see it.
 */
export function createCheckpoint(signal: AbortSignal | undefined): () => Promise<void> {
  let lastTurn = performance.now();
  return async () => {
    if (signal === undefined) return;
    signal.throwIfAborted();
    if (performance.now() - lastTurn < TURN_EVERY_MS) return;
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    lastTurn = performance.now();
    signal.throwIfAborted();
  };
}
