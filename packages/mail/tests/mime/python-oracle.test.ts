import { describe, expect, it } from 'vitest';
import { openEmlFiles } from '../../src/eml';
import { fixture, fixtureJson } from './support/files';
import { expectToMatchPython, type OracleMessage } from './support/oracle';

const oracle = fixtureJson<Record<string, OracleMessage>>('eml/oracle.json');

describe('MIME messages, against what Python reads from the same bytes', () => {
  it.each(Object.keys(oracle))('%s', async (name) => {
    const mailbox = await openEmlFiles([{ name: `${name}.eml`, blob: await fixture(`eml/${name}.eml`) }]);
    await expectToMatchPython(mailbox, '0', oracle[name]);
  });

  it.each(Object.keys(oracle))('%s: the list row agrees with the message', async (name) => {
    const mailbox = await openEmlFiles([{ name: `${name}.eml`, blob: await fixture(`eml/${name}.eml`) }]);
    const [row] = await mailbox.list(mailbox.folders[0].id, 0, 1);
    const message = await mailbox.message(row.id);

    expect(row.subject).toBe(message.subject);
    expect(row.from).toEqual(message.from);
    expect(row.to).toEqual(message.to);
    expect(row.date).toEqual(message.date);
    expect(row.attachmentCount).toBe(message.attachments.length);
  });
});
