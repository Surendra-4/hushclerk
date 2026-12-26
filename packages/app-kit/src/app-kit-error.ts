export type AppKitErrorCode = 'worker-terminated' | 'worker-crashed' | 'save-failed' | 'license-unavailable';

/** A failure of the plumbing itself, as opposed to an error raised by a tool's engine. */
export class AppKitError extends Error {
  override readonly name = 'AppKitError';
  readonly code: AppKitErrorCode;

  constructor(code: AppKitErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

/**
 * The `code` of an error, whichever side of a worker it was thrown on: an engine's own code, a
 * tool's, or one of AppKitError's, such as 'worker-crashed'. Undefined for an error without one
 * and for anything that is not an error.
 */
export function errorCode(error: unknown): string | undefined {
  const code: unknown = error instanceof Error ? Reflect.get(error, 'code') : undefined;
  return typeof code === 'string' ? code : undefined;
}

/** The cause of a 'worker-crashed' whose worker never ran, because its script did not arrive. */
export const NEVER_STARTED = 'never-started';

/** Whether a call failed because the worker's script did not arrive, as against a worker that died at its work. */
export const neverStarted = (error: unknown): boolean => error instanceof AppKitError && error.cause === NEVER_STARTED;
