import type { FileChooser, Locator, Page } from '@playwright/test';
import { routes } from '../src/config/routes';
import { toolPages } from '../src/config/tools';
import { sampleOlm } from './fixtures/mail/sample-mail';
import { expectFocusKept, stopNow, tabTo, wrongWithTabbing } from './helpers/keys';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';
import { choose, chooseButton, fixture, madeUp, openSample, openTool, still, trySample, workspace } from './helpers/tool-page';

/**
 * The site without a mouse: every page from its top to its end with the Tab key, the whole job of every
 * tool on its sample, and the menus and the dialog.
 */

// Safari leaves links out of the Tab key's way unless its settings say otherwise, and so does its engine here.
test.skip(({ browserName }) => browserName === 'webkit', 'Safari’s Tab key passes links by');
test.use({ contextOptions: { reducedMotion: 'reduce' } });

const button = (page: Page, name: string | RegExp): Locator => page.getByRole('button', { name, exact: typeof name === 'string' });

for (const [device, viewport] of [
  ['a laptop', { width: 1280, height: 900 }],
  ['a phone', { width: 390, height: 844 }],
] as const) {
  test.describe(`in the window of ${device}`, () => {
    test.use({ viewport });

    test('the Tab key goes through every page in order, and shows where it is', async ({ page }) => {
      test.slow();
      for (const path of [...routes, '/no-such-page/']) {
        await page.goto(path, { waitUntil: 'networkidle' });
        await page.locator('.faq details').evaluateAll((all) => all.forEach((each) => each.setAttribute('open', '')));
        expect.soft(await wrongWithTabbing(page), path).toEqual([]);
      }
    });

    for (const { path } of toolPages) {
      test(`the Tab key goes through the workspace of ${path} in order, and shows where it is`, async ({ page }) => {
        await openSample(page, path);
        expect(await wrongWithTabbing(page)).toEqual([]);
      });
    }
  });
}

test('the first press of the Tab key offers the way past the header, and it leads there', async ({ page }) => {
  await openTool(page, '/batch-replace/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(button(page, 'Choose files')).toBeFocused();
});

/** Presses the button that has the focus, and waits for the file it downloads. */
async function pressForDownload(page: Page): Promise<string> {
  const started = page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const name = (await started).suggestedFilename();
  await expect(page.locator('.side-outcomes, .side-outcome').getByText(`${name} was downloaded`)).toBeVisible();
  return name;
}

/** Presses the button that has the focus, which asks for files, and picks them. */
async function pressForFiles(page: Page, files: Parameters<FileChooser['setFiles']>[0]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  // The browser has to be told that the dialog is wanted, and a key is pressed quicker than that.
  await page.evaluate(() => {});
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(files);
}

async function sampleByKey(page: Page, path: string): Promise<void> {
  await openTool(page, path);
  await tabTo(page, trySample(page));
  await page.keyboard.press('Enter');
  await expect(workspace(page)).toBeVisible();
  await still(page);
}

test.describe('the whole job, with the keys alone', () => {
  test('in Batch Replace', async ({ page }) => {
    await sampleByKey(page, '/batch-replace/');
    await expect(page.getByLabel('Find', { exact: true }).first()).toBeFocused();
    await tabTo(page, button(page, 'Preview changes'));
    await page.keyboard.press('Enter');
    await expect(page.getByText('23 matches in all 3 files', { exact: true })).toBeVisible();
    // The next step is where the last one was.
    await expect(button(page, 'Replace and download')).toBeFocused();

    // One match is switched off in the list, which is one stop and is walked with the arrow keys.
    const list = page.getByRole('grid', { name: 'Matches, file by file' });
    await tabTo(page, list, 'Shift+Tab');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(list.locator('[aria-selected="true"]')).toHaveAttribute('data-row', '1');
    await page.keyboard.press(' ');
    await expect(page.getByText('1 match switched off')).toBeVisible();

    await tabTo(page, button(page, 'Replace and download'));
    expect(await pressForDownload(page)).toBe('updated-files.zip');
    await expectFocusKept(page, 'after the download');
    await tabTo(page, button(page, 'Start over'), 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(button(page, 'Choose files')).toBeFocused();
  });

  test('in Access to Excel', async ({ page }) => {
    await sampleByKey(page, '/access-to-excel/');
    const tables = page.getByRole('listbox', { name: 'Tables' });
    await expect(tables).toBeFocused();
    await page.keyboard.press('End');
    await expect(tables.getByRole('option').last()).toHaveAttribute('aria-selected', 'true');
    const rows = page.getByRole('grid');
    await tabTo(page, rows);
    await page.keyboard.press('ArrowDown');
    await expect(rows.locator('[aria-selected="true"]')).toHaveCount(1);
    await tabTo(page, button(page, 'All tables'));
    await page.keyboard.press(' ');
    await expect(button(page, 'All tables')).toHaveAttribute('aria-pressed', 'true');
    await tabTo(page, page.locator('.side-actions').getByRole('button', { name: /^Download/ }));
    await pressForDownload(page);
    await expect(page.locator('.side-actions').getByRole('button', { name: /^Download/ })).toBeFocused();
  });

  test('in the Mailbox Converter', async ({ page }) => {
    await sampleByKey(page, '/olm-converter/');
    const list = page.getByRole('grid', { name: 'Messages' });
    await expect(list).toBeFocused();
    await expect(list).toHaveAccessibleDescription(/Enter opens a message, and Space ticks it/);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('.mail-article')).toBeVisible();
    await expect(list).toBeFocused();
    await page.keyboard.press(' ');
    await expect(page.locator('.mail-list-status')).toContainText('1 ticked');
    await expect(button(page, 'Ticked')).toHaveAttribute('aria-pressed', 'true');
    await tabTo(page, page.locator('.side-actions').getByRole('button', { name: /^Download/ }));
    await pressForDownload(page);

    // "Tick all" gives way to "Stop" for as long as the folder is read, and the focus is not lost with it.
    await tabTo(page, button(page, 'Tick all'), 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(page.locator('.mail-list-status')).not.toContainText(', 1 ticked');
    await expectFocusKept(page, 'after “Tick all”');
  });

  test('in the Schedule Viewer', async ({ page }) => {
    await sampleByKey(page, '/xer-viewer/');
    const table = page.getByRole('treegrid', { name: 'Activities' });
    await expect(table).toBeFocused();
    await page.keyboard.press('ArrowDown');
    const rows = Number(await table.getAttribute('aria-rowcount'));
    await page.keyboard.press('ArrowLeft');
    await expect(table).not.toHaveAttribute('aria-rowcount', String(rows));
    await page.keyboard.press('ArrowRight');
    await expect(table).toHaveAttribute('aria-rowcount', String(rows));

    // The note on the selected row's bar lies over the rows beside it, and Escape takes it away.
    const note = page.locator('.xer-tip');
    await page.keyboard.press('ArrowDown');
    await expect(note).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(note).toBeHidden();
    await expect(table).toBeFocused();

    const divider = page.getByRole('separator', { name: 'Width of the table' });
    await tabTo(page, divider);
    const width = Number(await divider.getAttribute('aria-valuenow'));
    await page.keyboard.press('ArrowLeft');
    await expect(divider).toHaveAttribute('aria-valuenow', String(width - 24));

    // Closer in, the chart can be scrolled, and with the keys.
    await tabTo(page, button(page, 'Zoom in'), 'Shift+Tab');
    for (let press = 0; press < 4; press++) await page.keyboard.press('Enter');
    const chart = page.getByRole('region', { name: 'Chart' });
    await tabTo(page, chart);
    const scrolled = (): Promise<number> => chart.evaluate((pane) => pane.scrollLeft);
    const start = await scrolled();
    await page.keyboard.press('ArrowRight');
    await expect.poll(scrolled).toBeGreaterThan(start);

    // What a plan adds is said where it was asked for, and the focus goes there.
    await tabTo(page, page.getByRole('switch', { name: 'Mark critical activities' }));
    await page.keyboard.press(' ');
    await expect(page.getByRole('group', { name: 'See the critical path' })).toBeFocused();
    await tabTo(page, button(page, 'Enter a licence key'));
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Licence key' });
    await expect(dialog.getByRole('textbox')).toBeFocused();
    await page.keyboard.insertText(await mintTestLicence(['all'], 'month'));
    await tabTo(page, button(page, 'Use this key'));
    await page.keyboard.press('Enter');
    await expect(dialog.getByText('Key accepted')).toBeVisible();
    await expect(button(page, 'Use this key')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await tabTo(page, page.locator('.side-actions').getByRole('button', { name: 'Download Excel workbook' }));
    await pressForDownload(page);
  });

  test('in PayslipSplit', async ({ page }) => {
    await sampleByKey(page, '/payslip-splitter/');
    const split = button(page, 'Split and download');
    await expect(split).toBeEnabled();
    const list = page.getByRole('grid');
    await tabTo(page, list, 'Shift+Tab');
    await page.keyboard.press('ArrowDown');
    await expect(list.locator('[aria-selected="true"]')).toHaveCount(1);
    await tabTo(page, split);
    await pressForDownload(page);
    await expect(split).toBeFocused();
  });
});

test.describe('the menu “Add more”', () => {
  test('opens, moves and closes with the keys of a menu', async ({ page }) => {
    await openSample(page, '/batch-replace/');
    const opener = button(page, /^Add more/);
    const [files, folder] = [page.getByRole('menuitem', { name: 'Files' }), page.getByRole('menuitem', { name: 'A folder' })];
    await tabTo(page, opener, 'Shift+Tab');
    for (const key of ['Enter', ' ']) {
      await page.keyboard.press(key);
      await expect(files).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(folder).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(files).toBeFocused();
      await page.keyboard.press('End');
      await expect(folder).toBeFocused();
      await page.keyboard.press('Home');
      await expect(files).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(folder).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(files).toBeHidden();
      await expect(opener).toBeFocused();
      expect((await stopNow(page))?.wrong).toEqual([]);
    }

    // The Tab key leaves the menu for what comes after its button, and the menu does not stay behind.
    await page.keyboard.press('Enter');
    await expect(files).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(files).toBeHidden();
    await expect(button(page, 'Start over')).toBeFocused();
  });
});

test.describe('the menu of the header, on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('is entered and left with the Tab key, and closes behind it', async ({ page }) => {
    await page.goto('/batch-replace/', { waitUntil: 'networkidle' });
    const opener = button(page, 'Menu');
    const menu = page.locator('#site-menu');
    await tabTo(page, opener);
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await expect(opener).toHaveAttribute('aria-label', 'Menu');
    await page.keyboard.press('Tab');
    await expect(menu.getByRole('link').first()).toBeFocused();
    await expect(menu.getByRole('link', { name: 'Batch Replace' })).toHaveAttribute('aria-current', 'page');
    for (let press = 0; press < 20 && (await menu.isVisible()); press++) await page.keyboard.press('Tab');
    await expect(menu).toBeHidden();
    await expect(page.getByRole('main').locator(':focus')).toHaveCount(1);
  });
});

test('the licence dialog keeps the focus inside it, and gives it back', async ({ page }) => {
  await page.goto('/pricing/', { waitUntil: 'networkidle' });
  const opener = page.getByRole('banner').getByRole('button', { name: 'Licence key', exact: true });
  await tabTo(page, opener);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Licence key' });
  await expect(dialog.getByRole('textbox')).toBeFocused();
  for (const key of ['Tab', 'Shift+Tab'] as const) {
    for (let press = 0; press < 8; press++) {
      await page.keyboard.press(key);
      // Past its last control the focus may go to the browser's own, and never to the page behind.
      const outside = await page.evaluate(() => {
        const at = document.activeElement;
        return at !== null && at !== document.body && at.closest('dialog') === null;
      });
      expect(outside).toBe(false);
    }
  }
  // It stands before the field the dialog opens on.
  await dialog.getByRole('textbox').focus();
  await tabTo(page, dialog.getByRole('button', { name: 'Close' }), 'Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('what the site keeps in the browser is removed with the keys alone', async ({ page }) => {
  await page.goto('/privacy/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('odt.currency', 'INR'));
  await page.reload({ waitUntil: 'networkidle' });
  const opener = button(page, 'Remove all of it');
  await tabTo(page, opener);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: 'Remove all of it from this browser?' })).toBeFocused();
  expect((await stopNow(page))?.wrong).toEqual([]);
  await tabTo(page, button(page, 'Keep'));
  await page.keyboard.press('Enter');
  await expect(opener).toBeFocused();
  await page.keyboard.press('Enter');
  await tabTo(page, button(page, 'Remove'));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: 'Nothing is saved in this browser now' })).toBeFocused();
  expect((await stopNow(page))?.wrong).toEqual([]);
});

test.describe('a button that goes away when it is pressed hands the focus on', () => {
  test('in the list of changes', async ({ page }) => {
    await openSample(page, '/batch-replace/');
    const finds = page.getByLabel('Find', { exact: true });
    await tabTo(page, button(page, 'Remove change 1'), 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(finds).toHaveCount(2);
    await expect(finds.first()).toBeFocused();
    await finds.nth(1).fill('Globex');

    // "Clear all" asks first, and the key that asked does not answer.
    await tabTo(page, button(page, 'Clear all'), 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(button(page, 'Keep')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(button(page, 'Clear all')).toBeFocused();
    await page.keyboard.press('Enter');
    await tabTo(page, button(page, 'Remove'), 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(finds).toHaveCount(1);
    await expect(finds).toBeFocused();
  });

  test('in the licence form', async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem('odt.license', key), await mintTestLicence(['all']));
    await page.goto('/', { waitUntil: 'networkidle' });
    await tabTo(page, page.getByRole('banner').getByRole('button', { name: 'Licence active' }));
    await page.keyboard.press('Enter');
    await tabTo(page, button(page, 'Remove this key'), 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(page.getByText('The key was removed from this browser.')).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Licence key' })).toBeFocused();
  });

  test('in the panel beside a schedule', async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem('odt.license', key), await mintTestLicence(['all']));
    await openTool(page, '/xer-viewer/');
    await choose(page, chooseButton(page), fixture('xer/synthetic.xer'));
    const table = page.getByRole('treegrid', { name: 'Activities' });
    const activity = table.getByText('A1090', { exact: true });
    await activity.click();

    await tabTo(page, button(page, 'Show what drives this'));
    await page.keyboard.press('Enter');
    await tabTo(page, button(page, 'Hide this list'));
    await page.keyboard.press('Enter');
    await expect(button(page, 'Show what drives this')).toBeFocused();

    const search = page.getByLabel('Activity ID or name');
    await tabTo(page, search, 'Shift+Tab');
    await page.keyboard.insertText('Remblais');
    await tabTo(page, button(page, 'Show every activity'));
    await page.keyboard.press('Enter');
    await expect(search).toBeFocused();

    const other = button(page, 'Add the other version');
    await tabTo(page, other);
    await pressForFiles(page, fixture('xer/synthetic.xer'));
    // What came of the comparison is where the button was, and is read out as the focus comes to it.
    await expect(page.getByRole('group', { name: 'What has changed' })).toBeFocused();
    await tabTo(page, button(page, 'Remove the comparison'));
    await page.keyboard.press('Enter');
    await expect(other).toBeFocused();
  });

  test('from the opening panel, while a file is read', async ({ page }) => {
    await openTool(page, '/olm-converter/');
    await tabTo(page, chooseButton(page));
    await pressForFiles(page, madeUp('backup.pst', 'not an archive'));
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(chooseButton(page)).toBeFocused();

    await pressForFiles(page, madeUp('Ada Osei.olm', new Uint8Array(await (await sampleOlm()).arrayBuffer())));
    await expect(page.getByRole('grid', { name: 'Messages' })).toBeFocused();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('what is reached with a key moves clear of the action at the foot, and what is pressed with the mouse stays put', async ({ page }) => {
    await openSample(page, '/batch-replace/');
    const chip = button(page, 'Pattern').first();
    const action = page.locator('.side-actions');
    const top = async (part: Locator): Promise<number> => (await part.boundingBox())?.y ?? 0;
    const bottom = async (part: Locator): Promise<number> => (await top(part)) + ((await part.boundingBox())?.height ?? 0);
    /** Scrolls until the chip ends right where the action begins. */
    const setAside = async (): Promise<number> => {
      const by = (await bottom(chip)) - (await top(action));
      await page.evaluate((distance) => scrollBy({ top: distance, behavior: 'instant' }), by);
      return page.evaluate(() => scrollY);
    };

    const before = await setAside();
    const box = await chip.boundingBox();
    if (box === null) throw new Error('The chip is not drawn');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => scrollY)).toBe(before);

    await button(page, 'Whole word').first().focus();
    await setAside();
    await page.keyboard.press('Tab');
    await expect(chip).toBeFocused();
    expect((await top(action)) - (await bottom(chip))).toBeGreaterThanOrEqual(8);
  });

  test('a message that takes the place of the list has the focus, and gives it back', async ({ page }) => {
    await sampleByKey(page, '/olm-converter/');
    const list = page.getByRole('grid', { name: 'Messages' });
    await expect(list).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('.mail-subject')).toBeFocused();
    await tabTo(page, button(page, 'Back to the list'), 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(list).toBeFocused();
  });

  test('the list of changes has the focus once files are in, and no field of it that would open the keyboard', async ({ page }) => {
    await sampleByKey(page, '/batch-replace/');
    await expect(page.getByRole('heading', { name: 'Changes', exact: true })).toBeFocused();
    // It stands over the files, and the Tab key goes through it before them.
    await tabTo(page, page.getByLabel('Find', { exact: true }).first());
    await tabTo(page, button(page, 'Preview changes'));
    await tabTo(page, button(page, /^Add more/));
  });
});
