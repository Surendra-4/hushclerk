import { afterEach, describe, expect, it } from 'vitest';
import { cdp, commands } from 'vitest/browser';
import { filesFromDataTransfer } from '../src/index';
import type { DroppedFiles } from '../src/index';

const trees: string[] = [];

/** Names of the synthesised folders whose content was asked for. */
const opened: string[] = [];

afterEach(async () => {
  document.body.replaceChildren();
  opened.length = 0;
  for (const tree of trees.splice(0)) await commands.removeTree(tree);
});

/** The entry a browser hands out for a file. */
function fileEntry(name: string, content = ''): FileSystemEntry {
  const entry = {
    name,
    isFile: true,
    isDirectory: false,
    file: (resolve: FileCallback) => resolve(new File([content], name)),
  };
  return entry as unknown as FileSystemEntry;
}

/** The entry for a dropped folder. Like Chrome, it lists its content a batch at a time. */
function folderEntry(name: string, children: FileSystemEntry[], batchSize = 100): FileSystemEntry {
  const entry = {
    name,
    isFile: false,
    isDirectory: true,
    createReader() {
      opened.push(name);
      let read = 0;
      return {
        readEntries(resolve: FileSystemEntriesCallback) {
          const batch = children.slice(read, read + batchSize);
          read += batch.length;
          setTimeout(() => resolve(batch));
        },
      };
    },
  };
  return entry as unknown as FileSystemEntry;
}

function unreadableFile(name: string): FileSystemEntry {
  const entry = {
    name,
    isFile: true,
    isDirectory: false,
    file: (_resolve: FileCallback, reject: ErrorCallback) => reject(new DOMException('gone', 'NotFoundError')),
  };
  return entry as unknown as FileSystemEntry;
}

function unreadableFolder(name: string): FileSystemEntry {
  const entry = {
    name,
    isFile: false,
    isDirectory: true,
    createReader: () => ({
      readEntries: (_resolve: FileSystemEntriesCallback, reject: ErrorCallback) =>
        reject(new DOMException('denied', 'NotReadableError')),
    }),
  };
  return entry as unknown as FileSystemEntry;
}

/** The item for a file dropped by itself, which holds the file as well as an entry for it. */
function fileItem(file: File, entry = fileEntry(file.name)) {
  return { kind: 'file', webkitGetAsEntry: () => entry, getAsFile: () => file };
}

function itemsOf(...dropped: (File | FileSystemEntry)[]) {
  return dropped.map((one) =>
    one instanceof File ? fileItem(one) : { kind: 'file', webkitGetAsEntry: () => one, getAsFile: () => null },
  );
}

function dropOf(...dropped: (File | FileSystemEntry)[]): DataTransfer {
  return { items: itemsOf(...dropped) } as unknown as DataTransfer;
}

const paths = ({ files }: DroppedFiles): string[] => files.map(({ path }) => path);

/** Resolves with what `zone` collects from the next drop on it. */
function nextDrop(zone: HTMLElement): Promise<DroppedFiles> {
  return new Promise((resolve) => {
    zone.addEventListener('dragover', (event) => event.preventDefault());
    zone.addEventListener('drop', (event) => {
      event.preventDefault();
      resolve(filesFromDataTransfer(event.dataTransfer));
    });
  });
}

/** Drops files and folders that exist on disk onto `zone`, as a drag from the desktop would. */
async function dropFromDesktop(zone: HTMLElement, files: string[]): Promise<void> {
  // The tests run in a frame, which the runner may show scaled down; the drag is aimed at the page around it.
  const frame = window.frameElement?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
  const scale = frame.width / innerWidth;
  const box = zone.getBoundingClientRect();
  const point = {
    x: frame.x + (box.x + box.width / 2) * scale,
    y: frame.y + (box.y + box.height / 2) * scale,
  };
  const data = { items: [], files, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await cdp().send('Input.dispatchDragEvent', { type, ...point, data });
  }
}

describe('filesFromDataTransfer', () => {
  it('walks dropped folders and gives each file its path from the dropped item down', async () => {
    const dropped = await filesFromDataTransfer(
      dropOf(
        new File(['Dear Asha'], 'cover letter.docx'),
        folderEntry('Reports', [
          fileEntry('summary.docx'),
          folderEntry('2024', [fileEntry('Q1.xlsx', 'sales'), folderEntry('Drafts', [fileEntry('Q2.xlsx')])]),
          folderEntry('Empty', []),
        ]),
      ),
    );

    expect(paths(dropped)).toEqual([
      'cover letter.docx',
      'Reports/2024/Drafts/Q2.xlsx',
      'Reports/2024/Q1.xlsx',
      'Reports/summary.docx',
    ]);
    await expect(dropped.files[0].file.text()).resolves.toBe('Dear Asha');
    await expect(dropped.files[2].file.text()).resolves.toBe('sales');
    expect(dropped.unreadable).toEqual([]);
  });

  it('keeps reading a folder until the browser has no more entries to give', async () => {
    const slides = Array.from({ length: 250 }, (_, index) => fileEntry(`slide ${index + 1}.pptx`));

    const dropped = await filesFromDataTransfer(dropOf(folderEntry('Deck', slides, 100)));

    expect(dropped.files).toHaveLength(250);
    expect(paths(dropped).slice(0, 3)).toEqual(['Deck/slide 1.pptx', 'Deck/slide 2.pptx', 'Deck/slide 3.pptx']);
    expect(paths(dropped).at(-1)).toBe('Deck/slide 250.pptx');
  });

  it('leaves out system clutter and never opens a clutter folder', async () => {
    const dropped = await filesFromDataTransfer(
      dropOf(
        new File([], '~$budget.xlsx'),
        new File([], '.DS_Store'),
        folderEntry('__MACOSX', [fileEntry('budget.xlsx')]),
        folderEntry('Budget', [
          fileEntry('budget.xlsx'),
          fileEntry('~$budget.xlsx'),
          fileEntry('._budget.xlsx'),
          fileEntry('.DS_Store'),
          fileEntry('Thumbs.db'),
          fileEntry('THUMBS.DB'),
          fileEntry('desktop.ini'),
          folderEntry('.git', [fileEntry('config')]),
          folderEntry('__MACOSX', [fileEntry('budget.xlsx')]),
        ]),
      ),
    );

    expect(paths(dropped)).toEqual(['Budget/budget.xlsx']);
    expect(opened).toEqual(['Budget']);
  });

  it('keeps a document whose name merely starts with a dot', async () => {
    const dropped = await filesFromDataTransfer(
      dropOf(new File([], '.NET migration plan.docx'), folderEntry('Plans', [fileEntry('.NET roadmap.pptx')])),
    );

    expect(paths(dropped)).toEqual(['.NET migration plan.docx', 'Plans/.NET roadmap.pptx']);
  });

  it('sorts by path the way a file manager lists names', async () => {
    const dropped = await filesFromDataTransfer(
      dropOf(
        folderEntry('Reports 2', [fileEntry('a.docx')]),
        new File([], 'notes.docx'),
        folderEntry('Reports', [
          fileEntry('Page 10.docx'),
          fileEntry('page 2.docx'),
          fileEntry('Page 1.docx'),
          folderEntry('Appendix', [fileEntry('1.docx')]),
        ]),
        new File([], 'Notes 2.docx'),
      ),
    );

    expect(paths(dropped)).toEqual([
      'Notes 2.docx',
      'notes.docx',
      'Reports/Appendix/1.docx',
      'Reports/Page 1.docx',
      'Reports/page 2.docx',
      'Reports/Page 10.docx',
      'Reports 2/a.docx',
    ]);
  });

  it('lists what could not be read and still returns the rest', async () => {
    const dropped = await filesFromDataTransfer(
      dropOf(
        folderEntry('Shared', [
          fileEntry('readable.docx'),
          unreadableFile('broken shortcut.docx'),
          unreadableFolder('Locked'),
          folderEntry('Open', [fileEntry('also readable.docx')]),
        ]),
        unreadableFolder('Vanished'),
      ),
    );

    expect(paths(dropped)).toEqual(['Shared/Open/also readable.docx', 'Shared/readable.docx']);
    expect(dropped.unreadable).toEqual(['Shared/Locked', 'Shared/broken shortcut.docx', 'Vanished']);
  });

  it('takes every entry before the drop handler returns', async () => {
    const items = itemsOf(new File([], 'one.docx'), folderEntry('Folder', [fileEntry('two.docx')]));

    const dropped = filesFromDataTransfer({ items } as unknown as DataTransfer);
    // What the browser does to the list as soon as the handler has returned.
    items.length = 0;

    expect(paths(await dropped)).toEqual(['Folder/two.docx', 'one.docx']);
  });

  it('takes a file dropped by itself even where its entry leads nowhere', async () => {
    // What Safari hands out for a file that is not on disk, or whose name starts with a dot.
    const item = fileItem(new File(['plan'], '.NET plan.docx'), unreadableFile('.NET plan.docx'));

    const dropped = await filesFromDataTransfer({ items: [item] } as unknown as DataTransfer);

    expect(paths(dropped)).toEqual(['.NET plan.docx']);
    await expect(dropped.files[0].file.text()).resolves.toBe('plan');
    expect(dropped.unreadable).toEqual([]);
  });

  it('collects the files of a drop that has no file-system entries behind it', async () => {
    const data = new DataTransfer();
    data.items.add(new File(['ten'], 'page 10.docx'));
    data.items.add(new File(['two'], 'page 2.docx'));
    data.items.add(new File([''], '~$page 2.docx'));
    data.items.add('dragged text', 'text/plain');
    const zone = document.body.appendChild(document.createElement('div'));
    const collected = nextDrop(zone);

    zone.dispatchEvent(new DragEvent('drop', { dataTransfer: data }));
    const dropped = await collected;

    expect(paths(dropped)).toEqual(['page 2.docx', 'page 10.docx']);
    await expect(dropped.files[0].file.text()).resolves.toBe('two');
  });

  it('finds nothing in a drop event that carries no data', async () => {
    const zone = document.body.appendChild(document.createElement('div'));
    const collected = nextDrop(zone);

    zone.dispatchEvent(new DragEvent('drop'));

    await expect(collected).resolves.toEqual({ files: [], unreadable: [] });
  });

  it('walks real folders dragged in from the desktop', async () => {
    const pages = Array.from({ length: 130 }, (_, index) => [`Reports/Pages/page ${index + 1}.docx`, `${index + 1}`]);
    const tree = await commands.makeTree({
      'loose.docx': 'loose',
      'Reports/summary.docx': 'summary',
      'Reports/.DS_Store': '',
      'Reports/~$summary.docx': '',
      'Reports/__MACOSX/summary.docx': '',
      ...Object.fromEntries(pages),
    });
    trees.push(tree);
    const zone = document.body.appendChild(document.createElement('div'));
    zone.style.cssText = 'position: fixed; inset: 0';
    const collected = nextDrop(zone);

    await dropFromDesktop(zone, [`${tree}/Reports`, `${tree}/loose.docx`]);
    const dropped = await collected;

    expect(dropped.files).toHaveLength(132);
    expect(paths(dropped).slice(0, 2)).toEqual(['loose.docx', 'Reports/Pages/page 1.docx']);
    expect(paths(dropped).slice(-2)).toEqual(['Reports/Pages/page 130.docx', 'Reports/summary.docx']);
    await expect(dropped.files[130].file.text()).resolves.toBe('130');
    expect(dropped.unreadable).toEqual([]);
  });
});
