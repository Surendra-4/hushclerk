import { afterEach, describe, expect, it } from 'vitest';
import { commands, userEvent } from 'vitest/browser';
import { pickFiles } from '../src/index';
import type { IntakeFile, PickOptions } from '../src/index';

const trees: string[] = [];

afterEach(async () => {
  document.body.replaceChildren();
  for (const tree of trees.splice(0)) await commands.removeTree(tree);
});

async function makeTree(files: Record<string, string>): Promise<string> {
  const tree = await commands.makeTree(files);
  trees.push(tree);
  return tree;
}

/**
 * Calls pickFiles from a real click, since browsers open the file dialog for nothing less, and
 * answers the dialog with files on disk.
 */
async function pickFromDialog(options: PickOptions, answer: string[]): Promise<IntakeFile[]> {
  const button = document.body.appendChild(document.createElement('button'));
  button.textContent = 'Browse';
  const picked = new Promise<IntakeFile[]>((resolve) => {
    button.addEventListener('click', () => resolve(pickFiles(options)));
  });
  // Together, so that a dialog that will not take the answer fails the test instead of leaving
  // it waiting for files.
  const [files] = await Promise.all([picked, commands.answerFileDialog(answer), userEvent.click(button)]);
  return files;
}

/** The hidden input that pickFiles has put in the page. */
function dialogInput(): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error('pickFiles has not asked for a file');
  return input;
}

const paths = (files: IntakeFile[]): string[] => files.map(({ path }) => path);

describe('pickFiles', () => {
  it('returns the one file chosen in the dialog', async () => {
    const tree = await makeTree({ 'schedule.xer': 'ERMHDR' });

    const files = await pickFromDialog({ accept: '.xer' }, [`${tree}/schedule.xer`]);

    expect(paths(files)).toEqual(['schedule.xer']);
    await expect(files[0].file.text()).resolves.toBe('ERMHDR');
  });

  it('returns several chosen files sorted by name, without system clutter', async () => {
    const names = ['Chapter 10.docx', 'chapter 2.docx', 'Chapter 1.docx', '~$apter 2.docx', '.DS_Store', 'Thumbs.db'];
    const tree = await makeTree(Object.fromEntries(names.map((name) => [name, ''])));

    const files = await pickFromDialog(
      { mode: 'multiple' },
      names.map((name) => `${tree}/${name}`),
    );

    expect(paths(files)).toEqual(['Chapter 1.docx', 'chapter 2.docx', 'Chapter 10.docx']);
  });

  it('returns every file under a chosen folder, each with its path from that folder down', async () => {
    const tree = await makeTree({
      'Reports/summary.docx': 'summary',
      'Reports/2024/10 October.xlsx': '',
      'Reports/2024/2 February.xlsx': '',
      'Reports/2024/~$2 February.xlsx': '',
      'Reports/2024/desktop.ini': '',
      'Reports/.DS_Store': '',
      'Reports/._summary.docx': '',
      'Reports/.git/config': '',
      'Reports/__MACOSX/2024/2 February.xlsx': '',
    });

    const files = await pickFromDialog({ mode: 'folder' }, [`${tree}/Reports`]);

    expect(paths(files)).toEqual([
      'Reports/2024/2 February.xlsx',
      'Reports/2024/10 October.xlsx',
      'Reports/summary.docx',
    ]);
    await expect(files[2].file.text()).resolves.toBe('summary');
  });

  it('asks the browser for what the mode and the accepted types say', () => {
    void pickFiles({ accept: '.accdb,.mdb' });
    expect(dialogInput()).toMatchObject({ accept: '.accdb,.mdb', multiple: false, webkitdirectory: false });
    dialogInput().remove();

    void pickFiles({ mode: 'multiple' });
    expect(dialogInput()).toMatchObject({ accept: '', multiple: true, webkitdirectory: false });
    dialogInput().remove();

    void pickFiles({ mode: 'folder' });
    expect(dialogInput()).toMatchObject({ webkitdirectory: true });
  });

  it('resolves with nothing when the dialog is cancelled, and leaves no input behind', async () => {
    const picking = pickFiles({ mode: 'multiple' });
    expect(dialogInput().checkVisibility()).toBe(false);

    dialogInput().dispatchEvent(new Event('cancel'));

    await expect(picking).resolves.toEqual([]);
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });
});
