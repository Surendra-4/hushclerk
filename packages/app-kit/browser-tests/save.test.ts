import { afterEach, describe, expect, it, vi } from 'vitest';
import { commands } from 'vitest/browser';
import { AppKitError, canSaveToFolder, pickSaveFolder, saveBlob, saveToFolder } from '../src/index';
import type { OutputFile } from '../src/index';

const scratch: string[] = [];

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  const root = await navigator.storage.getDirectory();
  for (const name of scratch.splice(0)) await root.removeEntry(name, { recursive: true });
});

/**
 * A folder in the browser's private file system. It is the same kind of handle the folder picker
 * returns, without the dialog that no test can click through.
 */
async function scratchFolder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  const name = `save-${crypto.randomUUID()}`;
  scratch.push(name);
  return root.getDirectoryHandle(name, { create: true });
}

async function textAt(folder: FileSystemDirectoryHandle, path: string): Promise<string> {
  const names = path.split('/');
  let parent = folder;
  for (const name of names.slice(0, -1)) parent = await parent.getDirectoryHandle(name);
  const handle = await parent.getFileHandle(names[names.length - 1]);
  return (await handle.getFile()).text();
}

describe('saveBlob', () => {
  it('downloads the blob under the given name', async () => {
    await commands.expectDownload();

    saveBlob(new Blob(['name,net pay\nAsha Rao,52000\n'], { type: 'text/csv' }), 'March payroll.csv');

    await expect(commands.receiveDownload()).resolves.toEqual({
      fileName: 'March payroll.csv',
      text: 'name,net pay\nAsha Rao,52000\n',
    });
  });

  it('releases the object URL afterwards, not while the browser may still need it', () => {
    vi.useFakeTimers();
    const create = vi.spyOn(URL, 'createObjectURL');
    const revoke = vi.spyOn(URL, 'revokeObjectURL');

    saveBlob(new Blob(['x']), 'x.txt');

    const url: unknown = create.mock.results[0]?.value;
    expect(url).toMatch(/^blob:/);
    expect(revoke).not.toHaveBeenCalled();

    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledExactlyOnceWith(url);
  });
});

describe('saving into a folder', () => {
  it('is offered in Chromium', () => {
    expect(canSaveToFolder()).toBe(true);
  });

  it('writes each file into the folder, creating the subfolders its name calls for', async () => {
    const folder = await scratchFolder();

    const saved = await saveToFolder(folder, [
      { name: 'summary.txt', data: new Blob(['3 payslips']) },
      { name: 'March/Asha Rao.pdf', data: new TextEncoder().encode('payslip of Asha') },
      { name: 'March/Leavers/Ben Okafor.pdf', data: new Blob(['payslip of Ben']) },
      { name: 'March/Chidi Eze.pdf', data: new Blob(['payslip of Chidi']) },
    ]);

    expect(saved).toBe(4);
    await expect(textAt(folder, 'summary.txt')).resolves.toBe('3 payslips');
    await expect(textAt(folder, 'March/Asha Rao.pdf')).resolves.toBe('payslip of Asha');
    await expect(textAt(folder, 'March/Leavers/Ben Okafor.pdf')).resolves.toBe('payslip of Ben');
    await expect(textAt(folder, 'March/Chidi Eze.pdf')).resolves.toBe('payslip of Chidi');
  });

  it('asks for the next file only once the previous one is on disk', async () => {
    const folder = await scratchFolder();
    const onDisk: string[] = [];
    async function* results(): AsyncGenerator<OutputFile> {
      yield { name: 'first.txt', data: new Blob(['first']) };
      onDisk.push(await textAt(folder, 'first.txt'));
      yield { name: 'second.txt', data: new Blob(['second']) };
      onDisk.push(await textAt(folder, 'second.txt'));
    }

    await expect(saveToFolder(folder, results())).resolves.toBe(2);

    expect(onDisk).toEqual(['first', 'second']);
  });

  it('replaces a file that is already there', async () => {
    const folder = await scratchFolder();
    await saveToFolder(folder, [{ name: 'Reports/q1.txt', data: new Blob(['a first, much longer draft']) }]);

    await saveToFolder(folder, [{ name: 'Reports/q1.txt', data: new Blob(['final']) }]);

    await expect(textAt(folder, 'Reports/q1.txt')).resolves.toBe('final');
  });

  it('stops at the first file that cannot be written and says which one', async () => {
    const folder = await scratchFolder();
    let closed = false;
    async function* results(): AsyncGenerator<OutputFile> {
      try {
        yield { name: 'kept.txt', data: new Blob(['kept']) };
        yield { name: 'Out/../escaped.txt', data: new Blob(['escaped']) };
        yield { name: 'never.txt', data: new Blob(['never']) };
      } finally {
        closed = true;
      }
    }

    const error: unknown = await saveToFolder(folder, results()).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(AppKitError);
    expect(error).toMatchObject({ code: 'save-failed', message: 'Could not save "Out/../escaped.txt"' });
    expect(error).toHaveProperty('cause', expect.any(TypeError));
    await expect(textAt(folder, 'kept.txt')).resolves.toBe('kept');
    await expect(textAt(folder, 'never.txt')).rejects.toMatchObject({ name: 'NotFoundError' });
    expect(closed).toBe(true);
  });
});

describe('pickSaveFolder', () => {
  it('asks for a folder it may write to and returns the one picked', async () => {
    const folder = await scratchFolder();
    const picker = vi.fn(async () => folder);
    vi.stubGlobal('showDirectoryPicker', picker);

    await expect(pickSaveFolder()).resolves.toBe(folder);
    expect(picker).toHaveBeenCalledExactlyOnceWith({ mode: 'readwrite' });
  });

  it('returns null when the visitor closes the dialog', async () => {
    vi.stubGlobal('showDirectoryPicker', async () => {
      throw new DOMException('The user aborted a request.', 'AbortError');
    });

    await expect(pickSaveFolder()).resolves.toBeNull();
  });

  it('passes on the refusal of a browser that was not answering a click', async () => {
    await expect(pickSaveFolder()).rejects.toMatchObject({ name: 'SecurityError' });
  });
});
