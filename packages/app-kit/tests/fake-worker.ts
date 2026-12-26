/**
 * Stands in for a Worker under Node. One end of a MessageChannel is the Worker object the page
 * holds; the other is the global scope the worker script sees.
 */
export function fakeWorker() {
  const { port1, port2 } = new MessageChannel();
  const errors = new EventTarget();
  const targetOf = (type: string): EventTarget => (type === 'error' ? errors : port1);
  let terminated = false;

  const worker = {
    postMessage(message: unknown, options?: StructuredSerializeOptions): void {
      port1.postMessage(message, options);
    },
    addEventListener(type: string, listener: EventListener): void {
      targetOf(type).addEventListener(type, listener);
    },
    removeEventListener(type: string, listener: EventListener): void {
      targetOf(type).removeEventListener(type, listener);
    },
    terminate(): void {
      terminated = true;
      port1.close();
      port2.close();
    },
  };

  return {
    worker: worker as unknown as Worker,
    scope: port2,
    /** What a browser reports when the worker script throws outside any call. */
    crash(message: string): void {
      errors.dispatchEvent(Object.assign(new Event('error'), { message }));
    },
    /** What a browser reports when the worker script does not arrive: an event that says nothing. */
    failToLoad(): void {
      errors.dispatchEvent(new Event('error'));
    },
    isTerminated: (): boolean => terminated,
  };
}
