import type { OpenZip, ZipEntry } from './api';
import { readDirectory, type Member } from './directory';
import { EntryReader } from './extract';
import { rewrite } from './rewrite';
import { ZipError } from './zip-error';

/**
 * Opens an archive by reading its central directory: the tail of the Blob and the directory
 * itself, nothing else. Entry data is read only when asked for.
 */
export const openZip: OpenZip = async (source) => {
  const directory = await readDirectory(source);
  const { members } = directory;
  const reader = new EntryReader(source, directory);
  const entries = members.map((member) => member.entry);
  const byEntry = new Map<ZipEntry, Member>();
  // Names can repeat, and in archives from Outlook for Mac one always does. As in other readers, the last wins.
  const byName = new Map<string, Member>();
  for (const member of members) {
    byEntry.set(member.entry, member);
    byName.set(member.entry.name, member);
  }

  const memberOf = (wanted: ZipEntry | string): Member => {
    // An entry object from `entries` means itself, whatever else shares its name. Anything else,
    // such as a copy of an entry that crossed postMessage, is matched by name.
    const member = typeof wanted === 'string' ? byName.get(wanted) : (byEntry.get(wanted) ?? byName.get(wanted.name));
    if (member === undefined) {
      const name = typeof wanted === 'string' ? wanted : wanted.name;
      throw new ZipError('missing-entry', `The archive has no entry named ${name}`);
    }
    return member;
  };

  return {
    entries,
    get: (name) => byName.get(name)?.entry,
    read: async (entry) => reader.read(memberOf(entry)),
    blob: async (entry, type) => reader.blob(memberOf(entry), type),
    rewrite: (changes) => rewrite(source, directory, reader, changes),
  };
};
