import { errorCode } from './app-kit-error';

/** Page to worker: run `method`. `callbacks` lists the positions in `args` that held functions. */
export interface CallMessage {
  id: number;
  method: string;
  args: unknown[];
  callbacks: number[];
}

/** Worker to page, about call `id`: any number of callback invocations, then one result or error. */
export type ReplyMessage =
  | { id: number; type: 'callback'; index: number; args: unknown[] }
  | { id: number; type: 'result'; value: unknown }
  | { id: number; type: 'error'; error: WireError };

/**
 * Structured clone resets a custom error `name` to "Error" and drops `code`, the two fields a
 * caller branches on, so an error crosses the boundary as this plain object instead.
 */
export interface WireError {
  name: string;
  message: string;
  code?: string;
  stack?: string;
}

export function toWireError(thrown: unknown): WireError {
  if (!(thrown instanceof Error)) return { name: 'Error', message: String(thrown) };
  return { name: thrown.name, message: thrown.message, code: errorCode(thrown), stack: thrown.stack };
}

export function fromWireError({ name, message, code, stack }: WireError): Error {
  const error = Object.assign(new Error(message), { name });
  if (code !== undefined) Object.assign(error, { code });
  // The stack captured here shows only this module; the worker's shows where things went wrong.
  if (stack !== undefined) error.stack = stack;
  return error;
}

const transferLists = new WeakMap<object, Transferable[]>();

/**
 * Marks `value` so that the listed buffers (`[bytes.buffer]` for a typed array) are moved to the
 * other side instead of copied when the value is returned from a worker function, passed as an
 * argument, or handed to a callback. The sender's copy is left empty.
 */
export function transfer<T extends object>(value: T, buffers: readonly (Transferable | ArrayBufferLike)[]): T {
  // A typed array's `buffer` is typed as possibly shared memory. That cannot be moved, and
  // postMessage says so by throwing, which then fails the call.
  transferLists.set(value, buffers as Transferable[]);
  return value;
}

export function transferablesOf(values: readonly unknown[]): Transferable[] {
  return values.flatMap((value) =>
    typeof value === 'object' && value !== null ? (transferLists.get(value) ?? []) : [],
  );
}
