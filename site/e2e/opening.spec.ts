import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { sampleOlm } from './fixtures/mail/sample-mail';
import { expect, test } from './helpers/test';

/**
 * What the three tools that read a file in one go have in common: a panel with Cancel while they
 * read it, which gives way to the workspace.
 */

const fixture = (path: string): Promise<Buffer> => readFile(fileURLToPath(new URL(`./fixtures/${path}`, import.meta.url)));

const TOOLS = [
  { path: '/access-to-excel/', name: 'every-type.accdb', bytes: () => fixture('access/every-type.accdb') },
  { path: '/olm-converter/', name: 'Ada Osei.olm', bytes: async () => Buffer.from(await (await sampleOlm()).arrayBuffer()) },
  { path: '/xer-viewer/', name: 'synthetic.xer', bytes: () => fixture('xer/synthetic.xer') },
];

/**
 * Where the browser changes the page over with a view transition, the workspace comes a frame after
 * it was asked for, and longer after on a busy computer: until then the panel is still on screen and
 * still answers. This does something in that moment, once: presses Cancel, or drops a file.
 */
async function actBeforeTheWorkspace(page: Page, act: 'cancel' | 'drop', dropped: string): Promise<void> {
  await page.addInitScript(
    ({ act, dropped }) => {
      if (!('startViewTransition' in document)) return;
      const change = document.startViewTransition.bind(document);
      const cancel = (): void => {
        for (const button of document.querySelectorAll<HTMLElement>('.dropzone button')) if (button.textContent === 'Cancel') button.click();
      };
      const drop = (): void => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['nothing'], dropped));
        document.body.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
      };
      document.startViewTransition = (update) => {
        document.startViewTransition = change;
        if (act === 'cancel') cancel();
        else drop();
        const late = new Promise<ViewTransition>((resolve) => setTimeout(() => resolve(change(update)), 300));
        return {
          updateCallbackDone: late.then((transition) => transition.updateCallbackDone),
          ready: late.then((transition) => transition.ready),
          finished: late.then((transition) => transition.finished),
        } as ViewTransition;
      };
    },
    { act, dropped },
  );
}

/** Picks a file from the drop panel of a tool. */
async function choose(page: Page, name: string, buffer: Buffer): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose a file' }).click();
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer });
}

/**
 * Drops a file the moment the panel that reads another is drawn, and once a workspace is drawn holds
 * one over it: both before the browser has painted what was drawn.
 */
async function dragAsThePageIsDrawn(page: Page, dropped: string): Promise<void> {
  await page.addInitScript((dropped) => {
    const drag = (type: 'drop' | 'dragover'): void => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File(['nothing'], dropped));
      document.body.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
    };
    let doneOnPanel = false;
    const observer = new MutationObserver(() => {
      if (!doneOnPanel && [...document.querySelectorAll('.dropzone button')].some((button) => button.textContent === 'Cancel')) {
        doneOnPanel = true;
        drag('drop');
      } else if (document.querySelector('.workspace') !== null) {
        observer.disconnect();
        drag('dragover');
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  }, dropped);
}

for (const { path, name, bytes } of TOOLS) {
  test(`${path} takes a dropped file from the moment the panel or the workspace is drawn`, async ({ page }) => {
    const broken = `broken${name.slice(name.lastIndexOf('.'))}`;
    await dragAsThePageIsDrawn(page, broken);
    await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);

    await choose(page, name, await bytes());
    await expect(page.getByRole('alert')).toContainText(broken);
    await expect(page.locator('.workspace')).toHaveCount(0);

    await choose(page, name, await bytes());
    await expect(page.locator('.workspace')).toBeVisible();
    await expect(page.locator('.drop-veil')).toBeVisible();
  });

  for (const act of ['cancel', 'drop'] as const) {
    test(`${path} ${act === 'cancel' ? 'Cancel' : 'a file dropped'} in the last moment of reading keeps the workspace away`, async ({ page }) => {
      const broken = `broken${name.slice(name.lastIndexOf('.'))}`;
      await actBeforeTheWorkspace(page, act, broken);
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
      const transitions = await page.evaluate(() => 'startViewTransition' in document);
      test.skip(!transitions, 'This browser changes the page over at once, so there is no such moment');

      const workspace = page.locator('.workspace');
      const hero = page.locator('[data-tool-hero]');
      await choose(page, name, await bytes());

      // Longer than the workspace was late.
      await page.waitForTimeout(1000);
      await expect(workspace).toHaveCount(0);
      await expect(hero).not.toHaveAttribute('data-state', 'working');
      await expect(page.getByRole('button', { name: 'Choose a file' })).toBeFocused();
      // The dropped file took the place of the first, and is what the page speaks of.
      if (act === 'drop') await expect(page.getByRole('alert')).toContainText(broken);
      else await expect(page.getByRole('alert')).toHaveCount(0);

      // The panel takes the file again.
      await choose(page, name, await bytes());
      await expect(workspace).toBeVisible();
      await expect(hero).toHaveAttribute('data-state', 'working');
    });
  }
}
