/**
 * The half of zip64-check.ts that runs inside the browser page. The driver bundles this file, loads
 * it as the global `zip64Page` and calls these functions by name. The page has two file inputs:
 * #archive holds the archive Python wrote, #zeros a file of 4.5 GB of zeros.
 */
import { createZip, crc32, openZip } from '../src/index';

const PIECE = 8 * 1024 * 1024;
const outputs = new Map<string, Blob>();

export interface ReadReport {
  archiveSize: number;
  entries: { name: string; size: number; crc32: number; method: number }[];
  first: string;
  after: string;
  storedSize: number;
  storedCrc: number;
}

function picked(id: string): File {
  const input = document.getElementById(id);
  const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
  if (file === undefined) throw new Error(`No file is chosen in #${id}`);
  return file;
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function blobCrc(blob: Blob): Promise<number> {
  let crc = 0;
  for (let at = 0; at < blob.size; at += PIECE) {
    crc = crc32(new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer()), crc);
  }
  return crc;
}

/** Opens the archive and reports what the library makes of it. */
export async function read(): Promise<ReadReport> {
  const file = picked('archive');
  const archive = await openZip(file);
  const stored = await archive.blob('big-stored.bin');
  return {
    archiveSize: file.size,
    entries: archive.entries.map((entry) => ({
      name: entry.name,
      size: entry.size,
      crc32: entry.crc32,
      method: entry.method,
    })),
    first: new TextDecoder().decode(await archive.read('small-first.txt')),
    after: new TextDecoder().decode(await archive.read('after.txt')),
    storedSize: stored.size,
    storedCrc: await blobCrc(stored),
  };
}

/** Replaces the first entry and adds one, carrying the entries of more than 4 GB over. Returns the result's size. */
export async function rewrite(): Promise<number> {
  const archive = await openZip(picked('archive'));
  const result = await archive.rewrite(
    new Map([
      ['small-first.txt', utf8('replaced\n')],
      ['added.txt', utf8('added\n')],
    ]),
  );
  outputs.set('rewritten.zip', result);
  return result.size;
}

/**
 * Builds an archive of a stored entry of more than 4 GB (a slice of the first archive), a deflated
 * one (the zeros) and a small entry after them. Returns the result's size.
 */
export async function create(): Promise<number> {
  const archive = await openZip(picked('archive'));
  const result = await createZip([
    { name: 'pattern.bin', data: await archive.blob('big-stored.bin') },
    { name: 'zeros.bin', data: picked('zeros'), compress: true },
    { name: 'tail.txt', data: utf8('after the large entries\n'), compress: true },
  ]);
  outputs.set('created.zip', result);
  return result.size;
}

/** Hands a result to the browser's download manager, as the site does for a visitor. */
export function download(name: string): void {
  const blob = outputs.get(name);
  if (blob === undefined) throw new Error(`There is no result named ${name}`);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
}
