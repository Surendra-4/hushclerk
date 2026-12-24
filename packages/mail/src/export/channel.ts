/**
 * Hands values from one producer to one consumer, one at a time: `push` resolves when the
 * consumer has taken the value, so nothing piles up between them. Once the channel is closed, or
 * the consumer stops iterating, pushed values are dropped and `push` resolves at once.
 */
export class Channel<T> implements AsyncIterable<T> {
  private offered: { value: T; taken: () => void } | null = null;
  private waiting: ((result: IteratorResult<T, undefined>) => void) | null = null;
  private closed = false;

  push(value: T): Promise<void> {
    if (this.closed) return Promise.resolve();
    if (this.waiting !== null) {
      const give = this.waiting;
      this.waiting = null;
      give({ value, done: false });
      return Promise.resolve();
    }
    return new Promise((taken) => {
      this.offered = { value, taken };
    });
  }

  close(): void {
    this.closed = true;
    this.waiting?.({ value: undefined, done: true });
    this.waiting = null;
    this.offered?.taken();
    this.offered = null;
  }

  [Symbol.asyncIterator](): AsyncIterator<T, undefined> {
    return {
      next: () => {
        if (this.offered !== null) {
          const { value, taken } = this.offered;
          this.offered = null;
          taken();
          return Promise.resolve({ value, done: false });
        }
        if (this.closed) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => {
          this.waiting = resolve;
        });
      },
      return: () => {
        this.close();
        return Promise.resolve({ value: undefined, done: true });
      },
    };
  }
}
