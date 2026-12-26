/**
 * The samples for the mail pages: one made-up mailbox as an Outlook for Mac archive and as the .mbox
 * file of a Google Takeout download, and three of its messages as loose files.
 */
import { createZip } from '@odt/zip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { olmEntries } from '../../../packages/mail/tests/olm/support/synthetic-olm';
import { emlOf, sampleMbox } from '../../e2e/fixtures/mail/sample-mail';
import type { Person, SampleMessage } from '../../e2e/fixtures/mail/sample-mail';
import { WRITTEN } from './dated';
import { msgOf } from './msg';
import { priceList } from './office';

const asha: Person = { name: 'Asha Kurian', address: 'asha@acme.example' };
const meera: Person = { name: 'Meera Bhat', address: 'meera@acme.example' };
const tom: Person = { name: 'Tom Halvor', address: 'tom@acme.example' };
const sofia: Person = { name: 'Sofia Marsh', address: 'sofia@acme.example' };
const ravi: Person = { name: 'Ravi Dutta', address: 'ravi@nova.example' };
const nina: Person = { name: 'Nina Okoro', address: 'nina@trade.example' };

/** Lines of a plain message, ended as mail ends them. */
const lines = (...text: string[]): string => `${text.join('\r\n')}\r\n`;

/** The order as a page that can be opened from the message. */
async function orderPdf(): Promise<Uint8Array<ArrayBuffer>> {
  const document = await PDFDocument.create();
  const day = new Date('2026-11-24T09:00:00Z');
  document.setTitle('Order 1042');
  document.setCreationDate(day);
  document.setModificationDate(day);
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const page = document.addPage([595, 842]);
  page.drawText('Order 1042', { x: 56, y: 760, size: 20, font: bold });
  ['From: Nova Technologies', 'To: Acme Pvt Ltd', '', '10 office chairs (CH-101)', '4 desk lamps (LT-401)', '', 'A made-up order, for trying the tool.'].forEach(
    (text, index) => page.drawText(text, { x: 56, y: 724 - index * 20, size: 12, font: regular }),
  );
  return new Uint8Array(await document.save());
}

const cell = (text: string, head = false): string =>
  `<${head ? 'th' : 'td'} align="left" style="padding: 6px 16px 6px 0; border-bottom: 1px solid #cdd3dd">${text}</${head ? 'th' : 'td'}>`;

const ORDER_HTML = [
  '<html><head><meta charset="utf-8"></head><body style="font-family: Arial, sans-serif; font-size: 15px; color: #121826">',
  '<p>Hello Asha,</p>',
  '<p>Please send us the following, to the same place as last time:</p>',
  `<table cellspacing="0"><tr>${cell('Item', true)}${cell('Code', true)}${cell('Quantity', true)}</tr>`,
  `<tr>${cell('Office chair')}${cell('CH-101')}${cell('10')}</tr><tr>${cell('Desk lamp')}${cell('LT-401')}${cell('4')}</tr></table>`,
  '<p>The order is attached as a PDF. <b>We need the chairs by 4 December.</b></p>',
  '<p>Thank you,<br>Ravi Dutta<br>Nova Technologies</p>',
  '</body></html>',
].join('\r\n');

/** The messages of the mailbox, by folder. */
interface Mail {
  inbox: SampleMessage[];
  project: SampleMessage[];
  sent: SampleMessage[];
  archive: SampleMessage[];
}

/** Fifteen messages, fewer than a free export takes, newest first in each folder. */
async function mail(): Promise<Mail> {
  const folders = await written();
  let serial = 0;
  const numbered = (messages: readonly SampleMessage[]): SampleMessage[] =>
    messages.map((message) => ({ ...message, id: `sample-${(serial += 1)}@acme.example` }));
  return {
    inbox: numbered(folders.inbox),
    project: numbered(folders.project),
    sent: numbered(folders.sent),
    archive: numbered(folders.archive),
  };
}

async function written(): Promise<Mail> {
  const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const list = new Uint8Array(await (await priceList()).arrayBuffer());
  const [inbox, project, sent, archive] = ['Inbox', 'Archived,Depot', 'Sent', 'Archived'];
  return {
    inbox: [
      {
        subject: 'Order 1042',
        from: ravi,
        to: [asha],
        sent: '2026-11-24T09:12:00',
        html: ORDER_HTML,
        text: lines('Hello Asha,', '', 'Please send us 10 office chairs (CH-101) and 4 desk lamps (LT-401).', 'We need the chairs by 4 December.', '', 'Ravi'),
        attachments: [{ name: 'Order 1042.pdf', contentType: 'application/pdf', data: await orderPdf() }],
        labels: inbox,
      },
      {
        subject: 'Price list',
        from: meera,
        to: [asha],
        cc: [sofia],
        sent: '2026-11-23T14:40:00',
        text: lines('Hello Asha,', '', 'Here is the price list as it stands. Could you check the chairs before Friday?', '', 'Meera'),
        attachments: [{ name: 'Price list.xlsx', contentType: xlsx, data: list }],
        labels: inbox,
      },
      {
        subject: 'New delivery',
        from: nina,
        to: [asha],
        sent: '2026-11-20T08:05:00',
        text: lines('Hello,', '', 'Twelve filing cabinets will reach your depot on Thursday morning.', 'Someone has to be there to sign for them.', '', 'Nina Okoro', 'Example Traders'),
        labels: inbox,
      },
      {
        subject: 'Stock count',
        from: tom,
        to: [asha],
        cc: [meera],
        sent: '2026-11-19T16:20:00',
        text: lines('The count is done. We have 46 office chairs, 18 standing desks and 7 bookcases.', 'Two of the desks have a scratched top.', '', 'Tom'),
        labels: inbox,
      },
      {
        subject: 'Monday notes',
        from: sofia,
        to: [asha, meera, tom],
        sent: '2026-11-16T11:30:00',
        text: lines('What we agreed:', '', '- Tom orders more desk lamps', '- Meera sends the price list round by the 23rd', '- We meet again on the 30th', '', 'Sofia'),
        labels: inbox,
      },
      {
        subject: 'Invoice 2031',
        from: ravi,
        to: [asha],
        sent: '2026-11-12T10:15:00',
        text: lines('Hello Asha,', '', 'Invoice 2031 shows five visitor chairs, and we were sent four. Could you look into it?', '', 'Ravi'),
        labels: inbox,
      },
      {
        subject: 'October account',
        from: nina,
        to: [asha],
        sent: '2026-11-04T07:50:00',
        text: lines('Hello,', '', 'Nothing is open on your account for October. Thank you.', '', 'Nina Okoro', 'Example Traders'),
        labels: inbox,
      },
    ],
    project: [
      {
        subject: 'Site visit',
        from: tom,
        to: [asha],
        cc: [meera],
        sent: '2026-11-18T17:45:00',
        text: lines(
          'Notes from today’s visit to the depot extension:',
          '',
          '1. The ground slab is finished on the north side.',
          '2. The drains still have to be tested.',
          '3. The steel frame arrives next week, so the yard has to be clear by Monday.',
          '',
          'Tom',
        ),
        labels: project,
      },
      {
        subject: 'Steel frame',
        from: tom,
        to: [asha],
        sent: '2026-11-10T09:00:00',
        text: lines('The frame is ready, and the maker offers the 24th or the 26th. I would take the 24th.', '', 'Tom'),
        labels: project,
      },
      {
        subject: 'Costs so far',
        from: meera,
        to: [asha, tom],
        sent: '2026-11-06T15:10:00',
        text: lines('We have spent 62 per cent of what was set aside, and about half of the work is done.', '', 'Meera'),
        labels: project,
      },
    ],
    sent: [
      {
        subject: 'Re: Order 1042',
        from: asha,
        to: [ravi],
        sent: '2026-11-24T10:05:00',
        text: lines('Hello Ravi,', '', 'Thank you. Both items are in stock and leave the depot tomorrow.', '', 'Asha'),
        labels: sent,
      },
      {
        subject: 'Re: New delivery',
        from: asha,
        to: [nina],
        cc: [tom],
        sent: '2026-11-20T08:30:00',
        text: lines('Thank you. Tom will be at the depot from eight.', '', 'Asha'),
        labels: sent,
      },
      {
        subject: 'Re: Invoice 2031',
        from: asha,
        to: [ravi],
        sent: '2026-11-12T12:40:00',
        text: lines('Hello Ravi,', '', 'You are right, and I am sorry. The fifth chair comes with your next order.', '', 'Asha'),
        labels: sent,
      },
    ],
    archive: [
      {
        subject: 'Second depot',
        from: sofia,
        to: [asha, meera, tom],
        sent: '2026-06-01T09:00:00',
        text: lines('The second depot opened this morning. Thank you all for the work that went into it.', '', 'Sofia'),
        labels: archive,
      },
      {
        subject: 'Summer holidays',
        from: meera,
        to: [asha, sofia, tom],
        sent: '2026-05-12T13:25:00',
        text: lines('Please send me your dates by the end of the week, so that the depot is never empty.', '', 'Meera'),
        labels: archive,
      },
    ],
  };
}

/** What the archive builder of the tests adds to the mail as Outlook does: contacts, a calendar and so on, with contents of its own. */
const NOT_MAIL = /^Categories\.xml$|\/(?:Address Book|Calendar|Tasks|Notes)\//;

/** The mailbox as Outlook for Mac exports it when only mail is ticked. */
export async function outlookArchive(): Promise<Blob> {
  const { inbox, project, sent, archive } = await mail();
  const received = (messages: readonly SampleMessage[]) =>
    messages.map((message) => ({
      ...message,
      received: message.sent,
      messageId: message.id,
      elements: { OPFMessageCopyModDate: message.sent },
    }));
  const entries = olmEntries([
    {
      root: `Accounts/${asha.address}`,
      folders: [
        { path: 'Inbox', messages: received(inbox) },
        { path: 'Inbox/Depot', messages: received(project) },
        { path: 'Sent Items', messages: received(sent) },
      ],
    },
    { root: 'Local', folders: [{ path: 'Archive', messages: received(archive) }] },
  ]);
  return createZip([...entries].filter(({ name }) => !NOT_MAIL.test(name)).map((entry) => ({ ...entry, modified: new Date(WRITTEN) })));
}

/** The mailbox as Google Takeout hands it over: one file, with a label on each message. */
export async function takeoutMbox(): Promise<string> {
  const { inbox, project, sent, archive } = await mail();
  return sampleMbox([...inbox, ...project, ...sent, ...archive]);
}

/** Three messages saved one by one, by name. */
export async function looseMessages(): Promise<Record<string, Uint8Array | string>> {
  const { inbox, project } = await mail();
  return {
    'Sample order.msg': msgOf(inbox[0]),
    'Sample delivery.msg': msgOf(inbox[2]),
    'Sample site visit.eml': emlOf(project[0], 0),
  };
}
