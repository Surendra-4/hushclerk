/**
 * Safari starts the download after the click handler has returned and fails if the URL is gone by
 * then. No event says when the browser has taken the data, hence a generous wait.
 */
const REVOKE_AFTER_MS = 60_000;

/** Hands `blob` to the browser as a download named `fileName`. */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}
