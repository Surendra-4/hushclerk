/**
 * Keeps the core of pdf.js from taking over the worker it is loaded in.
 *
 * pdf.worker.mjs is written to be the whole script of a dedicated worker. When it is evaluated
 * anywhere that has no `window` but does have a `postMessage` function, it posts a "ready"
 * message to the page and starts listening to everything the page sends (the static block of
 * WorkerMessageHandler). Here it is one module among others in the site's own worker, so
 * `postMessage` is taken away while it is evaluated: import this module right before
 * pdf.worker.mjs and restore-post-message right after, and keep the three in one chunk so they
 * run in that order.
 */
const scope: { window?: unknown; postMessage?: unknown } = globalThis;

/** The scope's postMessage while it is hidden; undefined on a page and in Node, where nothing is hidden. */
export const hiddenPostMessage =
  scope.window === undefined && typeof scope.postMessage === 'function' ? scope.postMessage : undefined;

if (hiddenPostMessage !== undefined) scope.postMessage = undefined;
