import { createHash } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MailFolder, Mailbox, MailSummary } from '../../../src/model';

const here = dirname(fileURLToPath(import.meta.url));

/** The mail package's folder. */
export const packageRoot = join(here, '..', '..', '..');

/** A fixture as a file-backed Blob, like a File in a browser: nothing is in memory until it is read. */
export function fixture(name: string): Promise<Blob> {
  return openAsBlob(join(packageRoot, 'tests', 'fixtures', 'olm', name));
}

export async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}

export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}

export function sha256(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Deterministic bytes that do not compress. */
export function noise(size: number, seed: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  let state = seed >>> 0 || 1;
  for (let at = 0; at < size; at++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    bytes[at] = state;
  }
  return bytes;
}

/**
 * Makes `blob` and every slice cut from it add the size of each read to `reads`. The slices stay
 * real Blobs, so handing one on without reading it records nothing.
 */
export function tracked(blob: Blob, reads: number[]): Blob {
  const { slice, arrayBuffer, stream, text } = Blob.prototype;
  const record =
    <T>(read: () => T) =>
    (): T => {
      reads.push(blob.size);
      return read();
    };
  return Object.assign(blob, {
    slice: (...range: Parameters<Blob['slice']>) => tracked(slice.apply(blob, range), reads),
    arrayBuffer: record(() => arrayBuffer.call(blob)),
    stream: record(() => stream.call(blob)),
    text: record(() => text.call(blob)),
  });
}

export function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** Each folder as [name, its parent's name, message count], in the mailbox's order. */
export function folderRows(mailbox: Mailbox): [string, string | null, number][] {
  const names = new Map(mailbox.folders.map(({ id, name }) => [id, name]));
  return mailbox.folders.map(({ name, parentId, messageCount }) => [
    name,
    parentId === null ? null : (names.get(parentId) ?? '(unknown parent)'),
    messageCount,
  ]);
}

/**
 * The first folder whose names, from its store down, end in `path`: `Inbox/Projects`, or
 * `On My Computer/Inbox` to tell stores apart. Fails the test when there is none.
 */
export function folderAt(mailbox: Mailbox, path: string): MailFolder {
  const byId = new Map(mailbox.folders.map((folder) => [folder.id, folder]));
  const namesOf = (folder: MailFolder): string => {
    const parent = folder.parentId === null ? undefined : byId.get(folder.parentId);
    return parent === undefined ? folder.name : `${namesOf(parent)}/${folder.name}`;
  };
  const folder = mailbox.folders.find((candidate) => `/${namesOf(candidate)}`.endsWith(`/${path}`));
  if (folder === undefined) throw new Error(`no folder at ${path}`);
  return folder;
}

/** Every summary of the folder at `path`. */
export function listAll(mailbox: Mailbox, path: string): Promise<MailSummary[]> {
  const folder = folderAt(mailbox, path);
  return mailbox.list(folder.id, 0, folder.messageCount);
}

/** The id of the mailbox's only message; fails the test when it has none or several. */
export async function onlyMessageId(mailbox: Mailbox): Promise<string> {
  const summaries: MailSummary[] = [];
  for (const { id, messageCount } of mailbox.folders) summaries.push(...(await mailbox.list(id, 0, messageCount)));
  if (summaries.length !== 1) throw new Error(`expected one message, found ${summaries.length}`);
  return summaries[0].id;
}
