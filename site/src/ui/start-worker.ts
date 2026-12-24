/**
 * Starts a tool's Web Worker so that the page's Content-Security-Policy binds it too.
 *
 * A worker loaded straight from its script address takes its policy from that script's response
 * headers, which a static host may not let the site set; the policy written into the page would
 * then govern the page but not the tool code running in the worker. A worker started from a blob
 * inherits the policy of the page that created it. So the blob holds a single line, an import of
 * the real worker script, and the browser refuses any request the worker makes to another origin.
 *
 * `url` is what the bundler gives for `import url from './x.worker?worker&url'`.
 *
 * Inside a worker started this way a relative address has no base to resolve against. Hand the
 * worker absolute addresses (`new URL(asset, location.href).href`) for anything it must load.
 */
export function startWorker(url: string): Worker {
  const source = `import ${JSON.stringify(new URL(url, location.href).href)};`;
  // The blob is a hundred bytes and is left in place: revoking its address before the browser has
  // fetched it would stop the worker from starting.
  const address = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  return new Worker(address, { type: 'module' });
}
