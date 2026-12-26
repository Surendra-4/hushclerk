/**
 * @odt/app-kit: the browser plumbing every tool screen shares. It renders nothing, uses no
 * framework, and like the engines never touches the network.
 *
 * **Workers.** A worker script exposes plain functions:
 *
 * ```ts
 * // convert.worker.ts
 * const api = {
 *   async convert(file: File, onProgress: (done: number, total: number) => void): Promise<Uint8Array> {
 *     const bytes = await engine(file, onProgress);
 *     return transfer(bytes, [bytes.buffer]);
 *   },
 * };
 * export type ConvertApi = typeof api;
 * expose(api);
 * ```
 *
 * and the page calls them through a typed proxy whose methods return promises. The site starts
 * the worker with its own `startWorker` (site/src/ui/start-worker.ts), never with `new Worker(url)`,
 * so that the page's Content-Security-Policy binds the worker too:
 *
 * ```ts
 * const worker = wrap<ConvertApi>(startWorker(workerUrl));
 * const bytes = await worker.convert(file, (done, total) => showProgress(done / total));
 * worker.terminate();
 * ```
 *
 * An error thrown by the engine rejects the call with the same `name`, `message` and `code`.
 * `terminate()` is also how to cancel: calls still running reject with AppKitError
 * 'worker-terminated'. A worker that dies on its own rejects them with 'worker-crashed'.
 *
 * A batch runs on a few workers at once, and one file's failure does not stop the others:
 *
 * ```ts
 * const workers = Array.from({ length: workerCount() }, startWorker);
 * const outcomes = await mapConcurrent(files, ({ file }, _index, slot) => workers[slot].convert(file, report), {
 *   limit: workers.length,
 *   signal,
 * });
 * ```
 *
 * **Files in.** Both ways give `IntakeFile`s (a File and its relative path), sorted by path, with
 * system clutter such as .DS_Store and Office lock files left out:
 *
 * ```ts
 * zone.addEventListener('drop', (event) => {
 *   event.preventDefault();
 *   // In the handler itself: the browser empties the DataTransfer once the handler has returned.
 *   void filesFromDataTransfer(event.dataTransfer).then(({ files, unreadable }) => add(files, unreadable));
 * });
 * button.addEventListener('click', async () => add(await pickFiles({ mode: 'folder' })));
 * ```
 *
 * **Files out.** `saveBlob(blob, 'report.xlsx')` downloads one file. Many files go straight into a
 * folder where the browser allows it, and into a zip elsewhere:
 *
 * ```ts
 * if (canSaveToFolder()) {
 *   const folder = await pickSaveFolder(); // in the click handler, before the work starts
 *   if (folder !== null) await saveToFolder(folder, results()); // results(): AsyncIterable<{ name, data }>
 * } else {
 *   saveBlob(await createZip(results()), 'converted.zip');
 * }
 * ```
 *
 * **Paid features.** One store for the whole site keeps the visitor's key in localStorage and
 * reports a `LicenseState`: the license to gate with, and a status for the license dialog
 * ('active', 'expired' with the license still there to say when it ran out, 'none', or
 * 'unavailable' when this page cannot check keys at all):
 *
 * ```ts
 * const licenses = createLicenseStore(PUBLIC_KEY);
 * licenses.subscribe(({ license }) => setUnlocked(entitles(license, 'mail')));
 * await licenses.save(pastedKey); // rejects with LicenseError when the key is at fault
 * ```
 *
 * `formatBytes(file.size)` writes sizes for display.
 */

export { AppKitError, errorCode, neverStarted } from './app-kit-error';
export type { AppKitErrorCode } from './app-kit-error';
export { mapConcurrent, workerCount } from './concurrency';
export type { ConcurrencyOptions } from './concurrency';
export { filesFromDataTransfer } from './drop';
export type { DroppedFiles } from './drop';
export { expose } from './expose';
export type { WorkerScope } from './expose';
export { formatBytes } from './format-bytes';
export type { IntakeFile } from './intake-file';
export { createLicenseStore } from './license-store';
export type { LicenseState, LicenseStore } from './license-store';
export { pickFiles } from './pick-files';
export type { PickOptions } from './pick-files';
export { transfer } from './rpc-protocol';
export { saveBlob } from './save-blob';
export { canSaveToFolder, pickSaveFolder, saveToFolder } from './save-folder';
export type { OutputFile } from './save-folder';
export { wrap } from './wrap';
export type { Remote } from './wrap';
