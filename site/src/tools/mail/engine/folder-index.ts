import type { MailFolder, MailSummary, Mailbox } from '@odt/mail/model';
import { MailToolError } from '../errors';

/** Summaries read at a time. A reader that reads in order is asked for one stretch after another. */
const PAGE = 200;

/** What a search or a "select all" needs of every message of one folder. */
interface FolderRows {
  ids: string[];
  /** For each message, its sender and subject in lower case, on two lines. */
  texts: string[];
}

/** One reading of a folder from its first row to its last. */
interface Reading {
  folderId: string;
  rows: Promise<FolderRows>;
  /** Everyone waiting to hear how the reading is getting on. */
  listeners: Set<(done: number, total: number) => void>;
}

export interface ReadingHooks {
  /** Called as the folder is read, with the messages read so far and the folder's total. */
  onProgress?: (done: number, total: number) => void;
  /** Awaited between stretches, so that whoever runs the reading can let other work in. */
  checkpoint?: () => Promise<void>;
}

function searchText({ from, subject }: MailSummary): string {
  return `${from?.name ?? ''} ${from?.address ?? ''}\n${subject}`.toLowerCase();
}

/**
 * Finds the messages of a folder by sender or subject, and lists their ids.
 *
 * A mailbox can only be asked for a folder's rows in order, so the first question about a folder
 * reads every row of it: tens of seconds for tens of thousands of messages. What a search needs
 * of each row is kept, for the folder asked about last only, so every further question about
 * that folder is answered from memory.
 */
export class FolderIndex {
  private readonly mailbox: Mailbox;
  private reading: Reading | null = null;

  constructor(mailbox: Mailbox) {
    this.mailbox = mailbox;
  }

  /**
   * The positions, in folder order, of the messages whose sender or subject contains `query`,
   * whatever its capitals. Every message for a query that is blank.
   */
  async matches(folder: MailFolder, query: string, hooks: ReadingHooks = {}): Promise<Uint32Array> {
    const { texts } = await this.rows(folder, hooks);
    const needle = query.trim().toLowerCase();
    if (needle === '') return Uint32Array.from(texts.keys());
    const positions: number[] = [];
    texts.forEach((text, position) => {
      if (text.includes(needle)) positions.push(position);
    });
    return Uint32Array.from(positions);
  }

  /** The ids of the messages `matches` finds, in the same order. */
  async ids(folder: MailFolder, query: string, hooks: ReadingHooks = {}): Promise<string[]> {
    const positions = await this.matches(folder, query, hooks);
    const { ids } = await this.rows(folder, hooks);
    return Array.from(positions, (position) => ids[position]);
  }

  /** Ends the reading under way: whoever is waiting for it is rejected with MailToolError 'stopped'. */
  stop(): void {
    this.reading = null;
  }

  private rows(folder: MailFolder, { onProgress, checkpoint }: ReadingHooks): Promise<FolderRows> {
    let reading = this.reading;
    if (reading?.folderId !== folder.id) {
      const listeners: Reading['listeners'] = new Set();
      const started: Reading = {
        folderId: folder.id,
        listeners,
        rows: this.read(folder, listeners, () => this.reading === started, checkpoint),
      };
      // A reading that failed is not kept: the next question starts another.
      started.rows.catch(() => {
        if (this.reading === started) this.reading = null;
      });
      this.reading = started;
      reading = started;
    }
    if (onProgress !== undefined) reading.listeners.add(onProgress);
    return reading.rows;
  }

  /** Reads the folder through. `wanted` turns false when another folder is asked about or the reading is stopped. */
  private async read(
    folder: MailFolder,
    listeners: Reading['listeners'],
    wanted: () => boolean,
    checkpoint: ReadingHooks['checkpoint'],
  ): Promise<FolderRows> {
    const rows: FolderRows = { ids: [], texts: [] };
    for (let offset = 0; offset < folder.messageCount; offset += PAGE) {
      // Awaited even without a checkpoint: `wanted` can only be asked once the caller has kept this reading.
      await checkpoint?.();
      if (!wanted()) throw new MailToolError('stopped', 'The folder is no longer being read');
      const page = await this.mailbox.list(folder.id, offset, PAGE);
      for (const row of page) {
        rows.ids.push(row.id);
        rows.texts.push(searchText(row));
      }
      for (const listener of listeners) listener(rows.ids.length, folder.messageCount);
      if (page.length < PAGE) break;
    }
    return rows;
  }
}
