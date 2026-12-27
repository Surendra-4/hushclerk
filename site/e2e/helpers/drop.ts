import type { Page } from '@playwright/test';

export interface DroppedFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** Drops files where a visitor drops them: on the panel that the tool opens with, and once the workspace is there, anywhere on the page. */
export async function drop(page: Page, files: readonly DroppedFile[]): Promise<void> {
  const carried = files.map(({ name, mimeType, buffer }) => ({ name, mimeType, base64: buffer.toString('base64') }));
  // In one go, since the panel gives way to the workspace a moment after the first PDFs were chosen.
  await page.evaluate((carried) => {
    const data = new DataTransfer();
    for (const { name, mimeType, base64 } of carried) {
      data.items.add(new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], name, { type: mimeType }));
    }
    const target = document.querySelector('.dropzone[data-layout="hero"]') ?? document.body;
    target.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  }, carried);
}
