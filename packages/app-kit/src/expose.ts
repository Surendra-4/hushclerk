import { toWireError, transferablesOf } from './rpc-protocol';
import type { CallMessage, ReplyMessage } from './rpc-protocol';

/** What `expose` needs from the global scope of a worker. */
export interface WorkerScope {
  postMessage(message: unknown, options?: StructuredSerializeOptions): void;
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void;
}

/**
 * Worker side of the RPC: answers the calls a page makes through `wrap`.
 *
 * Call it once, while the worker script is first evaluated (not after an `await`), so that it is
 * listening before the first call arrives. `api` is an object of functions; they may be async, and
 * what they throw rejects the page's promise. A function the page passed as an argument arrives
 * as a callback that can be called any number of times until the call settles; it returns nothing.
 * Each of those calls is a message to the page, so report progress per file or per percent, not
 * per byte.
 *
 * `scope` is the worker's own global scope unless a test supplies a stand-in.
 */
export function expose(api: object, scope: WorkerScope = self): void {
  const reply = (message: ReplyMessage, transfer: Transferable[] = []): void => {
    scope.postMessage(message, { transfer });
  };

  const run = async ({ id, method, args, callbacks }: CallMessage): Promise<void> => {
    let settled = false;
    for (const index of callbacks) {
      args[index] = (...values: unknown[]): void => {
        if (!settled) reply({ id, type: 'callback', index, args: values }, transferablesOf(values));
      };
    }
    try {
      const fn: unknown = Reflect.get(api, method);
      if (typeof fn !== 'function') throw new TypeError(`The worker exposes no function named "${method}"`);
      const value: unknown = await Reflect.apply(fn, api, args);
      settled = true;
      reply({ id, type: 'result', value }, transferablesOf([value]));
    } catch (error) {
      // Also reached when the result itself cannot be cloned: the page gets that error, not silence.
      settled = true;
      reply({ id, type: 'error', error: toWireError(error) });
    }
  };

  scope.addEventListener('message', (event: MessageEvent<CallMessage>) => {
    void run(event.data);
  });
}
