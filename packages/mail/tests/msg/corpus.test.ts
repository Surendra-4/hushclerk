import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Mailbox } from '../../src/model';
import { MsgError, openMsgFiles } from '../../src/msg';
import { packageRoot } from '../mime/support/files';
import { expectToMatchExtractMsg, type OracleMsg } from './support/oracle';

/*
 * Real .msg files: Apache POI's test data and the test files of @kenjiuno/msgreader, checked
 * against what the Python package extract-msg reads from them. Neither the files nor the oracle's
 * output are in the repository. To have them, on a machine with the project's Python environment:
 *
 *   packages/mail/scripts/mime-msg-corpus.sh
 *   .venv/bin/python -I packages/mail/scripts/mime-msg-oracle.py
 *   npx tsx packages/mail/scripts/mime-msg-attached.ts packages/mail/corpus/msg packages/mail/corpus/msg-attached
 *   .venv/bin/python -I packages/mail/scripts/mime-msg-oracle.py packages/mail/corpus/msg-attached
 *
 * Without them these tests are skipped.
 */
const corpus = join(packageRoot, 'corpus', 'msg');
const attachedCorpus = join(packageRoot, 'corpus', 'msg-attached');

function oracleIn(folder: string): Record<string, OracleMsg> {
  const path = join(folder, 'oracle.json');
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, OracleMsg>) : {};
}

const oracle = oracleIn(corpus);
const attachedOracle = oracleIn(attachedCorpus);

async function open(name: string): Promise<Mailbox> {
  return openMsgFiles([{ name, blob: new Blob([readFileSync(join(corpus, name))]) }]);
}

/**
 * Files whose text is older than Unicode and not Western European. extract-msg reads such text as
 * Latin-1, so what they say is stated here instead; the values are the ones Apache POI's and
 * msgreader's own tests expect of these files.
 */
const LEGACY_TEXT: Record<string, { subject: string; text?: string; html?: string; fromName?: string }> = {
  'poi/ASCII_CP1251_LCID1049.msg': {
    subject: 'Subject автоматически Subject',
    text: 'Body автоматически Body',
    html: 'HTML автоматически',
  },
  'poi/chinese-traditional.msg': {
    subject: 'Alfresco MSG format testing ( MSG 格式測試 )',
    fromName: 'Tests Chang@FT (張毓倫)',
  },
  'msgreader/nonUnicodeCP932.msg': {
    subject: '日本語 Non Unicode タイトル',
    text: '日本語 Non Unicode 本文\n',
  },
  'msgreader/contactAnsi.msg': { subject: 'コム ドット イグザンプル 殿' },
};

const readable = Object.keys(oracle).filter((name) => oracle[name].error === undefined);
const unreadable = Object.keys(oracle).filter((name) => oracle[name].error !== undefined);

describe.skipIf(readable.length === 0)('real Outlook messages, against what extract-msg reads from them', () => {
  it.each(readable)('%s', async (name) => {
    const mailbox = await open(name);
    await expectToMatchExtractMsg(mailbox, '0', oracle[name], { legacyText: name in LEGACY_TEXT });

    const [row] = await mailbox.list('messages', 0, 1);
    const message = await mailbox.message('0');
    expect(row).toMatchObject({ subject: message.subject, from: message.from, to: message.to, date: message.date });
    expect(row.attachmentCount).toBe(message.attachments.length);
  });

  it.each(Object.entries(LEGACY_TEXT))('%s: reads text in the code page of its language', async (name, expected) => {
    const message = await (await open(name)).message('0');

    expect(message.subject).toBe(expected.subject);
    if (expected.text !== undefined) expect(message.text).toBe(expected.text);
    if (expected.html !== undefined) expect(message.html).toContain(expected.html);
    if (expected.fromName !== undefined) expect(message.from?.name).toBe(expected.fromName);
  });

  it('reads the same from a contact saved before Unicode as from the one saved after', async () => {
    const ansi = await (await open('msgreader/contactAnsi.msg')).message('0');
    const unicode = await (await open('msgreader/contactUnicode.msg')).message('0');

    expect(ansi.subject).toBe(unicode.subject);
    expect(ansi.text).toBe(unicode.text);
    expect(ansi.from).toEqual(unicode.from);
  });

  it('decodes HTML kept as 8-bit text in the Internet code page, not in the one of the other strings', async () => {
    const message = await (await open('poi/ASCII_UTF-8_CP1252_LCID1031_HTML.msg')).message('0');

    expect(message.subject).toBe('Subject öäü Subject');
    expect(message.html).toContain('HTML öäü');
  });

  it('recovers HTML from the RTF body of every message that has no HTML of its own', async () => {
    const recovered = readable.filter((name) => oracle[name].htmlSource === 'rtf');
    expect(recovered.length).toBeGreaterThan(20);
    for (const name of recovered) {
      const message = await (await open(name)).message('0');
      expect(message.html?.replace(/\r\n/g, '\n'), name).toBe(oracle[name].html?.replace(/\r\n/g, '\n'));
    }
  });
});

describe.skipIf(unreadable.length === 0)('damaged Outlook messages', () => {
  it.each(unreadable)('%s: is listed under its file name and reported as damaged when opened', async (name) => {
    const mailbox = await open(name);

    expect((await mailbox.list('messages', 0, 1))[0].subject).toBe(name);
    const error = await mailbox.message('0').then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(MsgError);
    expect(error).toMatchObject({ code: 'damaged', fileName: name });
  });
});

describe.skipIf(Object.keys(attachedOracle).length === 0)('attached messages written out as files', () => {
  it.each(Object.keys(attachedOracle))('%s: extract-msg reads from it what it read inside its parent', (path) => {
    const slash = path.lastIndexOf('/');
    const parent = oracle[path.slice(0, slash)];
    const inside = parent.attachments[Number.parseInt(path.slice(slash + 1), 10)].message;

    expect(attachedOracle[path]).toEqual(inside);
  });
});
