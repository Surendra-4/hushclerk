import { createZip } from '@odt/zip';
import type { ZipInput } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import type { MailMessage, Mailbox } from '../../src/model';
import { openOlm } from '../../src/olm/index';
import { bytesOf, noise, onlyMessageId, sha256, sum, tracked, utf8 } from './support/helpers';
import { olmEntries } from './support/synthetic-olm';
import type { SyntheticAttachment, SyntheticMessage } from './support/synthetic-olm';

/** The entries of an archive whose only message is `message`, in the folder `folder` of the local store. */
function entriesWith(message: SyntheticMessage, folder = 'Inbox'): ZipInput[] {
  return [...olmEntries([{ root: 'Local', folders: [{ path: folder, messages: [message] }] }])];
}

/** An archive opened, with its only message. */
async function opened(archive: Blob | ZipInput[]): Promise<{ mailbox: Mailbox; id: string; message: MailMessage }> {
  const mailbox = await openOlm(archive instanceof Blob ? archive : await createZip(archive));
  const id = await onlyMessageId(mailbox);
  return { mailbox, id, message: await mailbox.message(id) };
}

describe('attachments', () => {
  const pdf = noise(37440, 1);
  const logo = noise(900, 2);

  it('are listed with the name, type and real size of each file', async () => {
    const { message } = await opened(
      entriesWith({
        messageId: '2A09A102-8AE0@contoso.com',
        text: 'Two files.',
        attachments: [
          { name: 'Angebot für März.pdf', contentType: 'application/pdf', data: pdf },
          { name: 'notes', contentType: '', data: utf8('') },
          { name: '', contentType: 'image/png', data: logo },
        ],
      }),
    );
    expect(message.attachmentCount).toBe(3);
    expect(message.attachments).toEqual([
      // The message states 5.0614E4 for this file, the size of its base64 form.
      {
        id: '0',
        fileName: 'Angebot für März.pdf',
        contentType: 'application/pdf',
        size: 37440,
        inline: false,
        contentId: null,
      },
      { id: '1', fileName: 'notes', contentType: 'application/octet-stream', size: 0, inline: false, contentId: null },
      // Named as the other mail formats name an attachment that has no name.
      { id: '2', fileName: 'attachment-3.png', contentType: 'image/png', size: 900, inline: false, contentId: null },
    ]);
  });

  it('come back byte for byte, typed, by the ids the message gave them', async () => {
    const { mailbox, id, message } = await opened(
      entriesWith({
        text: 'Two files.',
        attachments: [
          { name: 'report.pdf', contentType: 'application/pdf', data: pdf },
          { name: 'logo.png', contentType: 'image/png', data: logo },
        ],
      }),
    );
    const [first, second] = message.attachments;
    const report = await mailbox.attachment(id, first.id);
    expect(report.type).toBe('application/pdf');
    expect(await bytesOf(report)).toEqual(pdf);
    expect(await bytesOf(await mailbox.attachment(id, second.id))).toEqual(logo);
  });

  it('are inline when the HTML shows them through their Content-ID, and files otherwise', async () => {
    const { mailbox, message } = await opened(
      entriesWith({
        html: '<p>Logo: <img src="cid:image001.png@01D4088C.B6BD9B30"> and <IMG SRC="CID:photo.2@example"></p>',
        attachments: [
          { name: 'image001.png', contentType: 'image/png', contentId: 'image001.png@01D4088C.B6BD9B30', data: logo },
          { name: 'photo.jpg', contentType: 'image/jpeg', contentId: '<photo.2@example>', data: logo },
          // Mail programs give Content-IDs to ordinary attachments too.
          { name: 'contract.pdf', contentType: 'application/pdf', contentId: 'part2.0F6C8B21@example.com', data: pdf },
          { name: 'plain.txt', contentType: 'text/plain', data: utf8('x') },
        ],
      }),
    );
    expect(message.attachments.map(({ fileName, inline, contentId }) => [fileName, inline, contentId])).toEqual([
      ['image001.png', true, 'image001.png@01D4088C.B6BD9B30'],
      ['photo.jpg', true, 'photo.2@example'],
      ['contract.pdf', false, 'part2.0F6C8B21@example.com'],
      ['plain.txt', false, null],
    ]);
    // The count takes in the inline ones, as it does for the other mail formats.
    expect(message.attachmentCount).toBe(4);
    expect((await mailbox.list(message.folderId, 0, 1))[0].attachmentCount).toBe(4);
  });

  it('include the calendar file of a meeting invitation', async () => {
    const ics = utf8('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
    const path = 'Local/com.microsoft.__Messages/Inbox/com.microsoft.__Attachments/invite@example.com.ics';
    const { mailbox, id, message } = await opened([
      ...entriesWith({ subject: 'Invitation', elements: { OPFMessageCopyMeetingData: path } }),
      { name: path, data: ics },
    ]);
    expect(message.attachments).toEqual([
      {
        id: '0',
        fileName: 'meeting.ics',
        contentType: 'text/calendar',
        size: ics.length,
        inline: false,
        contentId: null,
      },
    ]);
    expect(await bytesOf(await mailbox.attachment(id, '0'))).toEqual(ics);
  });

  it('are handed out as slices of the archive, without reading them', async () => {
    const large = noise(3 * 1024 * 1024, 3);
    const archive = await createZip(
      entriesWith({ text: 'big', attachments: [{ name: 'big.bin', contentType: 'application/x-test', data: large }] }),
    );
    const reads: number[] = [];
    const { mailbox, id } = await opened(tracked(archive, reads));

    reads.length = 0;
    const blob = await mailbox.attachment(id, '0');
    expect(blob.size).toBe(large.length);
    // Finding where the entry's data starts takes its 30-byte header, nothing more.
    expect(sum(reads)).toBeLessThan(1024);
    expect(sha256(await bytesOf(blob))).toBe(sha256(large));
  }, 120_000);
});

describe('attachments whose path the message spells differently from the archive', () => {
  const data = noise(2048, 4);

  /** An archive whose only message has one attachment, changed as `attachment` says. */
  function entriesWithOne(attachment: Partial<SyntheticAttachment>, folder?: string): ZipInput[] {
    const whole = { name: 'a.bin', contentType: 'application/x-test', data, ...attachment };
    return entriesWith({ text: 'x', attachments: [whole] }, folder);
  }

  /** The size the only attachment is listed with, and the bytes it comes back as. */
  async function onlyAttachment(entries: ZipInput[]): Promise<{ size: number | null; bytes: Uint8Array }> {
    const { mailbox, id, message } = await opened(entries);
    return { size: message.attachments[0].size, bytes: await bytesOf(await mailbox.attachment(id, '0')) };
  }

  it('finds an entry stored decomposed that the message names composed', async () => {
    const folder = 'Réunions été'.normalize('NFD');
    const entries = entriesWithOne({ spellUrl: (name) => name.normalize('NFC') }, folder);
    expect(await onlyAttachment(entries)).toEqual({ size: 2048, bytes: data });
  });

  it('finds an entry whose own name is stored decomposed and named composed', async () => {
    const accented = (name: string) => name.replace('_0000', 'é_0000');
    const entries = entriesWithOne({ spellUrl: (name) => accented(name).normalize('NFC') }).map((entry) =>
      entry.name.endsWith('_0000') ? { ...entry, name: accented(entry.name).normalize('NFD') } : entry,
    );
    expect(await onlyAttachment(entries)).toEqual({ size: 2048, bytes: data });
  });

  it('finds an entry the message names percent-encoded', async () => {
    const entries = entriesWithOne({ spellUrl: (name) => encodeURI(name) }, 'Kunden & Aufträge 100%');
    expect(await onlyAttachment(entries)).toEqual({ size: 2048, bytes: data });
  });

  it('finds an entry in an archive that was unpacked and zipped again, deflated, under another folder', async () => {
    const entries = entriesWithOne({}).map((entry) => ({ ...entry, name: `My Archive/${entry.name}`, compress: true }));
    expect(await onlyAttachment(entries)).toEqual({ size: 2048, bytes: data });
  });

  it('lists an attachment whose data the archive lacks without a size, and says so when it is fetched', async () => {
    const elsewhere = 'Local/com.microsoft.__Messages/Elsewhere/com.microsoft.__Attachments/gone_0000';
    const { mailbox, id, message } = await opened(entriesWithOne({ spellUrl: () => elsewhere }));
    expect(message.attachments).toMatchObject([{ id: '0', fileName: 'a.bin', size: null }]);
    const failure = await mailbox.attachment(id, '0').catch((error: unknown) => error);
    expect(failure).toMatchObject({ name: 'OlmError', code: 'damaged' });
  });
});
