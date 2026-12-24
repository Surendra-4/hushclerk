import { describe, expect, it } from 'vitest';
import { exportOrder, freeAllowance, scopeAfterTicking, scopeCount } from './export-plan';
import type { ExportChoice } from './export-plan';
import { FREE_EXPORT_LIMIT } from './limits';

const choice = (changes: Partial<ExportChoice> = {}): ExportChoice => ({
  scope: 'folder',
  format: 'eml',
  attachments: true,
  index: true,
  ...changes,
});

const target = { folderId: 'inbox', ticked: ['m7', 'm2', 'm9'] };
const options = { timeZone: 'Asia/Kolkata', limit: null };

describe('how many messages an export covers', () => {
  const source = { ticked: 3, folder: 1204, mailbox: 46_000 };

  it('counts the ticked messages, the folder on screen, or the whole mailbox', () => {
    expect(scopeCount('ticked', source)).toBe(3);
    expect(scopeCount('folder', source)).toBe(1204);
    expect(scopeCount('mailbox', source)).toBe(46_000);
  });
});

describe('which messages an export takes as messages are ticked', () => {
  it('turns to the ticked messages with the first tick, whatever it took before', () => {
    expect(scopeAfterTicking('folder', { before: 0, after: 1 }, 'folder')).toBe('ticked');
    expect(scopeAfterTicking('mailbox', { before: 0, after: 1 }, 'folder')).toBe('ticked');
    expect(scopeAfterTicking('mailbox', { before: 0, after: 1204 }, 'mailbox')).toBe('ticked');
  });

  it('goes back to what it takes with nothing ticked when the last tick is taken off', () => {
    expect(scopeAfterTicking('ticked', { before: 1, after: 0 }, 'folder')).toBe('folder');
    expect(scopeAfterTicking('ticked', { before: 1204, after: 0 }, 'mailbox')).toBe('mailbox');
  });

  it('leaves alone a scope picked by hand while messages are ticked', () => {
    expect(scopeAfterTicking('mailbox', { before: 3, after: 4 }, 'folder')).toBe('mailbox');
    expect(scopeAfterTicking('folder', { before: 3, after: 2 }, 'folder')).toBe('folder');
    expect(scopeAfterTicking('mailbox', { before: 3, after: 0 }, 'folder')).toBe('mailbox');
    expect(scopeAfterTicking('ticked', { before: 3, after: 2 }, 'folder')).toBe('ticked');
  });

  it('does not move when nothing was ticked before or after', () => {
    expect(scopeAfterTicking('ticked', { before: 0, after: 0 }, 'folder')).toBe('ticked');
    expect(scopeAfterTicking('folder', { before: 0, after: 0 }, 'folder')).toBe('folder');
  });
});

describe('what the free limit lets through', () => {
  it('lets an export of up to the limit through whole, licence or not', () => {
    expect(freeAllowance(0, false)).toEqual({ locked: false, free: 0 });
    expect(freeAllowance(1, false)).toEqual({ locked: false, free: 1 });
    expect(freeAllowance(FREE_EXPORT_LIMIT, false)).toEqual({ locked: false, free: FREE_EXPORT_LIMIT });
    expect(freeAllowance(FREE_EXPORT_LIMIT, true)).toEqual({ locked: false, free: FREE_EXPORT_LIMIT });
  });

  it('holds a larger export back without a licence, and offers its first messages', () => {
    expect(freeAllowance(FREE_EXPORT_LIMIT + 1, false)).toEqual({ locked: true, free: FREE_EXPORT_LIMIT });
    expect(freeAllowance(100_000, false)).toEqual({ locked: true, free: FREE_EXPORT_LIMIT });
  });

  it('holds nothing back with a licence', () => {
    expect(freeAllowance(FREE_EXPORT_LIMIT + 1, true).locked).toBe(false);
    expect(freeAllowance(100_000, true).locked).toBe(false);
  });

  it('is twenty-five messages', () => {
    expect(FREE_EXPORT_LIMIT).toBe(25);
  });
});

describe('the order for an export', () => {
  it('names the folder on screen, the ticked messages in the order they were ticked, or everything', () => {
    expect(exportOrder(choice({ scope: 'folder' }), target, options).scope).toEqual({ kind: 'folder', folderId: 'inbox' });
    expect(exportOrder(choice({ scope: 'ticked' }), target, options).scope).toEqual({ kind: 'messages', ids: ['m7', 'm2', 'm9'] });
    expect(exportOrder(choice({ scope: 'mailbox' }), target, options).scope).toEqual({ kind: 'all' });
  });

  it('exports nothing for "this folder" when no folder is on screen', () => {
    expect(exportOrder(choice({ scope: 'folder' }), { folderId: null, ticked: [] }, options).scope).toEqual({ kind: 'messages', ids: [] });
  });

  it('carries the format, the time zone and the limit', () => {
    expect(exportOrder(choice({ format: 'mbox' }), target, { timeZone: 'Europe/Paris', limit: FREE_EXPORT_LIMIT })).toMatchObject({
      format: 'mbox',
      timeZone: 'Europe/Paris',
      limit: FREE_EXPORT_LIMIT,
    });
  });

  it.each([
    ['eml', false, true],
    ['mbox', false, true],
    ['pdf', true, true],
    ['attachments', false, true],
    ['index', false, false],
  ] as const)('keeps a switch only where it means something: %s', (format, attachments, index) => {
    expect(exportOrder(choice({ format }), target, options)).toMatchObject({ attachments, index });
  });

  it('leaves the attachments and the spreadsheet out when their switches are off', () => {
    expect(exportOrder(choice({ format: 'pdf', attachments: false, index: false }), target, options)).toMatchObject({
      attachments: false,
      index: false,
    });
  });
});
