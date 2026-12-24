import { describe, expect, it } from 'vitest';
import { openOlm } from '../../src/olm/index';
import { folderAt, noise, sum, tracked, utf8 } from './support/helpers';
import { buildOlm, messageXml } from './support/synthetic-olm';
import type { SyntheticMessage } from './support/synthetic-olm';

const kilobyte = 1024;
const megabyte = 1024 * kilobyte;

describe('how much of an archive is read', () => {
  const attachment = noise(256 * kilobyte, 7);
  const paragraph = '<p>Lorem ipsum dolor sit amet, consectetur adipiscing elit.</p>';
  const body = `<html><body>${paragraph.repeat(40)}</body></html>`;
  const messages = Array.from({ length: 600 }, (_, index): SyntheticMessage => ({
    subject: `Message ${index}`,
    from: { name: 'Ada', address: 'ada@example.com' },
    sent: '2024-03-09T17:55:40',
    html: body,
    attachments: index % 10 === 0 ? [{ name: 'scan.bin', contentType: 'application/x-test', data: attachment }] : [],
  }));
  const messageSize = utf8(messageXml(messages[1])).length;

  it('is the directory to open, the messages of a page to list it, and an attachment only on request', async () => {
    const reads: number[] = [];
    const archive = tracked(await buildOlm([{ root: 'Local', folders: [{ path: 'Inbox', messages }] }]), reads);
    expect(archive.size).toBeGreaterThan(18 * megabyte);

    const mailbox = await openOlm(archive);
    const inbox = folderAt(mailbox, 'Inbox');
    expect(inbox.messageCount).toBe(600);
    // The end of the archive and its directory: no message and no attachment.
    expect(sum(reads)).toBeLessThan(250 * kilobyte);

    reads.length = 0;
    const page = await mailbox.list(inbox.id, 200, 20);
    expect(page.map(({ subject }) => subject)).toEqual(messages.slice(200, 220).map(({ subject }) => subject));
    expect(page.map(({ attachmentCount }) => attachmentCount)).toEqual(
      messages.slice(200, 220).map((_, index) => (index % 10 === 0 ? 1 : 0)),
    );
    // The twenty message files and what the zip reader takes in around them: a fraction of the
    // folder's 3.7 MB of messages, in no more reads than there are messages.
    expect(sum(reads)).toBeGreaterThan(20 * messageSize);
    expect(sum(reads)).toBeLessThan(megabyte);
    expect(reads.length).toBeLessThanOrEqual(20);

    reads.length = 0;
    await mailbox.list(inbox.id, 200, 20);
    await mailbox.list(inbox.id, 205, 10);
    expect(sum(reads)).toBe(0);

    const opened = await mailbox.message(page[0].id);
    expect(opened.attachments).toEqual([
      {
        id: '0',
        fileName: 'scan.bin',
        contentType: 'application/x-test',
        size: attachment.length,
        inline: false,
        contentId: null,
      },
    ]);
    // Its size comes from the directory: the attachment itself is still unread.
    expect(sum(reads)).toBeLessThan(megabyte / 2);
  }, 120_000);

  it('summarizes a message with a body of several megabytes, and still opens it whole', async () => {
    const lines = '<p>Line with an &amp; in it and a <b>tag</b>.</p>\r\n'.repeat(50_000);
    const huge = `<html><body>${lines}<img src="cid:big@example"></body></html>`;
    const archive = await buildOlm([
      {
        root: 'Local',
        folders: [
          {
            path: 'Inbox',
            messages: [
              {
                subject: 'A very long newsletter',
                sent: '2024-03-09T17:55:40',
                html: huge,
                attachments: [
                  { name: 'big.png', contentType: 'image/png', contentId: 'big@example', data: utf8('png') },
                ],
              },
            ],
          },
        ],
      },
    ]);
    expect(archive.size).toBeGreaterThan(7 * megabyte);
    const mailbox = await openOlm(archive);
    const inbox = folderAt(mailbox, 'Inbox');

    const [summary] = await mailbox.list(inbox.id, 0, 1);
    expect(summary).toMatchObject({ subject: 'A very long newsletter', attachmentCount: 1 });

    const message = await mailbox.message(summary.id);
    expect(message.html).toBe(huge.replaceAll('\r\n', '\n'));
    expect(message.text).toBeNull();
    expect(message.attachments[0]).toMatchObject({ inline: true, contentId: 'big@example' });
  }, 120_000);
});
