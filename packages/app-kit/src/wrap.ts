import { AppKitError, NEVER_STARTED } from './app-kit-error';
import { fromWireError, transferablesOf } from './rpc-protocol';
import type { CallMessage, ReplyMessage } from './rpc-protocol';

type Callback = (...args: unknown[]) => void;

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  callbacks: Map<number, Callback>;
}

const isCallback = (value: unknown): value is Callback => typeof value === 'function';

/**
 * A worker's functions as the page calls them: same arguments, every result a promise.
 * `terminate` belongs to the proxy, so a worker function of that name cannot be reached.
 */
export type Remote<T> = {
  [K in Exclude<keyof T, 'terminate'> as T[K] extends (...args: never[]) => unknown ? K : never]: T[K] extends (
    ...args: infer A
  ) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : never;
} & {
  /**
   * Stops the worker for good. Calls still running, and any made afterwards, reject with
   * AppKitError 'worker-terminated'. This is also how a long call is cancelled.
   */
  terminate(): void;
};

/**
 * Page side of the RPC: a typed proxy for the functions a worker passed to `expose`. Wrap each
 * worker once; its message channel belongs to the proxy.
 *
 * Arguments and results are copied by structured clone (plain objects, arrays, Blob and File,
 * typed arrays, Date); wrap a value in `transfer` to move its buffers instead. A function passed
 * directly as an argument becomes a callback the worker may call until the call settles, which is
 * how progress is reported; a function nested inside an object cannot be sent.
 *
 * An error thrown in the worker rejects the call with an Error carrying the original `name`,
 * `message` and string `code`. It is not an instance of the original class, so test those fields.
 * An uncaught error in the worker, or a script that fails to load, stops it: every running and
 * later call rejects with AppKitError 'worker-crashed'.
 */
export function wrap<T extends object>(worker: Worker): Remote<T> {
  const pending = new Map<number, PendingCall>();
  const methods = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  let lastId = 0;
  let stopped: AppKitError | undefined;
  /** Whether the worker has answered anything, and so is known to have run. */
  let answered = false;

  const onMessage = ({ data: reply }: MessageEvent<ReplyMessage>): void => {
    answered = true;
    const call = pending.get(reply.id);
    if (call === undefined) return;
    if (reply.type === 'callback') {
      call.callbacks.get(reply.index)?.(...reply.args);
      return;
    }
    pending.delete(reply.id);
    if (reply.type === 'result') call.resolve(reply.value);
    else call.reject(fromWireError(reply.error));
  };

  const onError = (event: Event): void => {
    // A script that failed to load raises a plain Event, which has no message to pass on. Nor has the end of
    // a worker that ran out of memory at its work, so only one that has never answered counts as not started.
    const detail = 'message' in event && typeof event.message === 'string' ? event.message : '';
    stop(
      detail === '' && !answered
        ? new AppKitError('worker-crashed', 'The worker could not be started', { cause: NEVER_STARTED })
        : new AppKitError('worker-crashed', detail || 'The worker stopped at its work'),
    );
  };

  const stop = (reason: AppKitError): void => {
    if (stopped !== undefined) return;
    stopped = reason;
    worker.removeEventListener('message', onMessage);
    worker.removeEventListener('error', onError);
    worker.terminate();
    for (const call of pending.values()) call.reject(reason);
    pending.clear();
  };

  const call = (method: string, args: unknown[]): Promise<unknown> =>
    new Promise((resolve, reject) => {
      if (stopped !== undefined) {
        reject(stopped);
        return;
      }
      const id = ++lastId;
      const callbacks = new Map<number, Callback>();
      const cloneable = args.map((arg, index) => {
        if (!isCallback(arg)) return arg;
        callbacks.set(index, arg);
        return undefined;
      });
      const message: CallMessage = { id, method, args: cloneable, callbacks: [...callbacks.keys()] };
      pending.set(id, { resolve, reject, callbacks });
      try {
        worker.postMessage(message, { transfer: transferablesOf(args) });
      } catch (error) {
        // An argument could not be cloned, so nothing was sent and nothing will answer.
        pending.delete(id);
        reject(error);
      }
    });

  const terminate = (): void => stop(new AppKitError('worker-terminated', 'The worker was stopped'));

  worker.addEventListener('message', onMessage);
  worker.addEventListener('error', onError);

  return new Proxy({} as Remote<T>, {
    get(_target, name) {
      // Returning the proxy from an async function makes the engine look for `then`; answering
      // with a function would turn the proxy into a promise that never settles.
      if (typeof name !== 'string' || name === 'then') return undefined;
      if (name === 'terminate') return terminate;
      let method = methods.get(name);
      if (method === undefined) {
        method = (...args: unknown[]) => call(name, args);
        methods.set(name, method);
      }
      return method;
    },
  });
}
