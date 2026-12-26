import { describe, expect, it } from 'vitest';
import { messageToEml } from '../../src/export/index';
import type { MailAddress, MailMessage } from '../../src/model';
import { FakeMailbox, person, type FakeAttachment, type FakeMessage } from './support/fake-mailbox';
import {
  bytesOf,
  hasPython,
  leaves,
  noise,
  parseEml,
  sha256,
  shape,
  textOf,
  tracked,
  utf8,
  type ParsedAddress,
  type ParsedMessage,
  type ParsedPart,
} from './support/oracles';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

/**
 * The defects the files are meant to have, in one place only: a non-ASCII file name is also
 * written into Content-Type's `name` as encoded words inside a quoted string. RFC 2047 forbids
 * that, Outlook needs it, and Python reads it while noting these two.
 */
const OUTLOOK_NAME_DEFECTS = [
  'Content-Type: encoded word inside quoted string',
  'Content-Type: missing trailing whitespace after encoded-word',
];

interface Built {
  message: MailMessage;
  eml: Blob;
  raw: string;
  parsed: ParsedMessage;
}

async function build(fake: FakeMessage): Promise<Built> {
  const mailbox = new FakeMailbox([{ name: 'Inbox', messages: [fake] }]);
  const [id] = mailbox.ids;
  const eml = await messageToEml(mailbox, id);
  const [parsed] = await parseEml(eml);
  return { message: await mailbox.message(id), eml, raw: await textOf(eml), parsed };
}

function unixLines(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

function parts(address: MailAddress): { name: string; local: string; domain: string } {
  const at = address.address.lastIndexOf('@');
  return { name: address.name, local: address.address.slice(0, at), domain: address.address.slice(at + 1) };
}

/**
 * The addresses of a header as a standards-following reader sees them. Python's policy.default
 * parser is one, except for a display name that takes several encoded words: there it keeps the
 * white space between the words (RFC 2047 6.2 says to drop it). So the name is taken from
 * Python's older decoder, which follows the rule, and policy.default's own reading is required
 * to differ from it by nothing but spaces.
 */
function read(addresses: ParsedAddress[] | null): { name: string; local: string; domain: string }[] {
  return (addresses ?? []).map(({ name, rfc2047Name, local, domain }) => {
    if (rfc2047Name === null) return { name, local, domain };
    expect(name.replace(/ /g, '')).toBe(rfc2047Name.replace(/ /g, ''));
    return { name: rfc2047Name, local, domain };
  });
}

function bodyPart(parsed: ParsedMessage, subtype: 'plain' | 'html'): ParsedPart | undefined {
  return leaves(parsed.tree).find((part) => part.type === `text/${subtype}` && part.filename === null);
}

function fileParts(parsed: ParsedMessage): ParsedPart[] {
  return leaves(parsed.tree).filter((part) => part.filename !== null || part.disposition !== null);
}

/** Every defect Python notes anywhere in the message, each header's prefixed with the header's name. */
function allDefects(part: ParsedPart): string[] {
  const inHeaders = Object.entries(part.headerDefects).flatMap(([name, defects]) => defects.map((defect) => `${name}: ${defect}`));
  return [...part.defects, ...inHeaders, ...(part.parts ?? []).flatMap(allDefects)];
}

/** Checks everything a reader could get wrong: every header and body against the model, and the byte layout. */
function expectFaithful({ message, parsed }: Built, attachments: FakeAttachment[] = []): void {
  expect(parsed.subject).toBe(message.subject);
  expect(parsed.date === null ? null : new Date(parsed.date).getTime()).toBe(message.date?.getTime() ?? null);
  expect(read(parsed.addresses.From)).toEqual(message.from === null ? [] : [parts(message.from)]);
  expect(read(parsed.addresses.To)).toEqual(message.to.map(parts));
  expect(read(parsed.addresses.Cc)).toEqual(message.cc.map(parts));
  expect(read(parsed.addresses.Bcc)).toEqual(message.bcc.map(parts));
  expect(read(parsed.addresses['Reply-To'])).toEqual(message.replyTo.map(parts));
  expect(parsed.messageId).toBe(message.messageId);
  expect(parsed.inReplyTo).toBe(message.inReplyTo);
  expect(parsed.references?.split(/\s+/) ?? []).toEqual(message.references);
  expect(parsed.mimeVersion).toBe('1.0');

  const plain = bodyPart(parsed, 'plain');
  const html = bodyPart(parsed, 'html');
  expect(plain?.text === undefined ? null : unixLines(plain.text)).toBe(message.text === null ? null : unixLines(message.text));
  expect(html?.text === undefined ? null : unixLines(html.text)).toBe(message.html === null ? null : unixLines(message.html));
  for (const body of [plain, html]) if (body !== undefined) expect(body.params.charset.toLowerCase()).toBe('utf-8');

  const files = fileParts(parsed);
  expect(files.map((file) => file.filename)).toEqual(attachments.map((attachment) => attachment.fileName));
  files.forEach((file, index) => {
    const { data } = attachments[index];
    if (data instanceof Uint8Array) expect(file.sha256).toBe(sha256(data));
    expect(file.encoding).toBe('base64');
  });

  expect(allDefects(parsed.tree).filter((defect) => !OUTLOOK_NAME_DEFECTS.includes(defect))).toEqual([]);
  expect(parsed.bareLineBreaks).toBe(0);
  expect(parsed.headIsAscii).toBe(true);
  expect(parsed.longestHeaderLine).toBeLessThanOrEqual(78);
  expect(parsed.longestLine).toBeLessThanOrEqual(998);
}

describe.skipIf(!hasPython)('messageToEml', () => {
  it('returns the original source untouched when the mailbox keeps one', async () => {
    const source = utf8('Received: by mx\nSubject: kept\tas is\n\nLF line ends and all\n');
    const mailbox = new FakeMailbox([{ name: 'Inbox', messages: [{ source }] }], 'mbox');
    const eml = await messageToEml(mailbox, mailbox.ids[0]);
    expect(await bytesOf(eml)).toEqual(source);
    expect(eml.type).toBe('message/rfc822');
    expect(mailbox.calls).toEqual(['source m1']);
  });

  it('builds a message that Python reads back identically: headers, both bodies, inline image, attachments', async () => {
    const attachments: FakeAttachment[] = [
      { fileName: 'logo.png', contentType: 'image/png', inline: true, contentId: '<logo@acme.example>', data: PNG },
      { fileName: 'Quarterly report (final).pdf', contentType: 'application/pdf', data: noise(70_000, 7) },
      { fileName: 'वार्षिक रिपोर्ट २०२४.xlsx', contentType: 'application/vnd.ms-excel', data: noise(1234, 8) },
      { fileName: '请查收：合同（最终版）.docx', contentType: 'application/msword', data: noise(57, 9) },
      { fileName: 'empty.txt', contentType: 'text/plain', data: new Uint8Array(0) },
    ];
    const built = await build({
      subject: 'Réunion budgétaire — शुक्रवार को 10:30 बजे 🗓️ (please confirm by Thursday evening, thank you all)',
      from: person('Zoë "Zed" O\'Brien, PhD', 'zoe.obrien@acme.example'),
      to: [
        person('Müller, Jürgen', 'juergen@beispiel.example'),
        person('', 'plain@example.org'),
        person('山田 太郎', 'yamada@example.jp'),
        ...Array.from({ length: 40 }, (_, index) => person(`Member ${index}`, `member.${index}@lists.example.com`)),
      ],
      cc: [person('Legal (EMEA) <team>', 'legal+emea@acme.example')],
      bcc: [person('Аудит', 'audit@acme.example')],
      replyTo: [person('No Reply', 'no-reply@acme.example')],
      date: new Date(Date.UTC(2024, 2, 21, 14, 5, 9)),
      messageId: '<CAF=abc123+xyz@mail.acme.example>',
      inReplyTo: '<previous.1@mail.acme.example>',
      references: Array.from({ length: 12 }, (_, index) => `<thread.${index}.${'x'.repeat(30)}@mail.acme.example>`),
      text: 'Bonjour à tous,\n\nVoici le rapport. Prix : 1 250 € — रिपोर्ट संलग्न है।\n\n-- \nZoë\n',
      html: '<html><body><p>Bonjour à tous,</p><p>Voici le <b>rapport</b>. <img src="cid:logo@acme.example"></p></body></html>',
      attachments,
    });

    expectFaithful(built, attachments);
    expect(shape(built.parsed.tree)).toBe(
      'mixed(alternative(plain, related(html, png)), pdf, vnd.ms-excel, msword, plain)',
    );
    const [inline, ...files] = fileParts(built.parsed);
    expect(inline).toMatchObject({ disposition: 'inline', contentId: '<logo@acme.example>', type: 'image/png' });
    expect(files.map((file) => file.disposition)).toEqual(['attachment', 'attachment', 'attachment', 'attachment']);
    expect(files.map((file) => file.type)).toEqual(['application/pdf', 'application/vnd.ms-excel', 'application/msword', 'text/plain']);
    expect(files[3].size).toBe(0);
  });

  it('gives the same bytes every time', async () => {
    const fake: FakeMessage = { subject: 'Twice', html: '<p>é</p>', attachments: [{ fileName: 'a.bin', data: noise(500, 1) }] };
    expect((await build(fake)).raw).toBe((await build(fake)).raw);
  });

  it.each([
    ['plain ASCII', 'Just a few plain lines.\nNothing special here.\n', '7bit'],
    ['no final line break', 'ends without a line break', '7bit'],
    ['mostly ASCII', 'Café, naïve, résumé: three accents in one line of text.\n', 'quoted-printable'],
    ['other scripts', 'Здравствуйте! これは日本語のメッセージです。 नमस्ते दुनिया\n', 'base64'],
    ['empty', '', '7bit'],
    ['only line breaks', '\n\n\n', '7bit'],
    ['a line longer than mail allows', `${'word '.repeat(300)}\nshort\n`, 'quoted-printable'],
    ['white space at line ends', 'trailing space \ntrailing tab\t\n   \n', '7bit'],
    ['equals signs and tabs', 'a=b\tc=3D =\n==\n', '7bit'],
    ['a line that reads From', 'Dear all,\nFrom here on it gets odd.\n>From quoted\n', 'quoted-printable'],
    ['a line like one of our boundaries', 'see below\n--=_mixed_1\n--=_mixed_1--\n', 'quoted-printable'],
    ['control characters', 'bell\u0007 escape\u001b null\u0000 form feed\u000c end\n', 'quoted-printable'],
    ['old Mac and Windows line ends', 'one\rtwo\r\nthree\nfour', '7bit'],
    ['emoji at a soft line break', `${'x'.repeat(70)}😀😀😀 ${'and plain words '.repeat(20)}\n`, 'quoted-printable'],
  ])('carries a text body exactly: %s', async (_name, text, encoding) => {
    const built = await build({ text });
    expect(bodyPart(built.parsed, 'plain')?.encoding).toBe(encoding);
    // Mail has one line break, CRLF; whichever the source used comes back as that.
    expect(unixLines(bodyPart(built.parsed, 'plain')?.text ?? '')).toBe(text.replace(/\r\n|\r/g, '\n'));
    expect(built.parsed.bareLineBreaks).toBe(0);
    expect(built.parsed.longestLine).toBeLessThanOrEqual(78);
    expect(allDefects(built.parsed.tree)).toEqual([]);
  });

  it('keeps a quoted-printable body safe from mbox writers and splits no character over lines', async () => {
    const { raw } = await build({ text: `From the top\n${'ö'.repeat(200)} From the middle of a long line that wraps\n` });
    const body = raw.slice(raw.indexOf('\r\n\r\n') + 4);
    expect(body).not.toMatch(/^From /m);
    for (const line of body.split('\r\n')) {
      // Every "=C3" is followed by its second byte on the same line.
      expect(line.replace(/=C3=B6/g, '')).not.toMatch(/=C3|=B6/);
    }
  });

  it.each([
    ['short', 'Hello'],
    ['empty', ''],
    ['long ASCII that needs folding', 'The quick brown fox jumps over the lazy dog, again and again, until the line is far too long for one header line'],
    ['runs of spaces', 'Spaces   kept  as    they are, even at a fold somewhere in a rather long subject line of text'],
    ['accents', 'Déjà vu: café'],
    ['long in another script', 'यह एक बहुत लंबा विषय है जो कई एन्कोडेड शब्दों में विभाजित होगा क्योंकि यह एक पंक्ति में फिट नहीं होता'],
    ['emoji', '🎉 Party 🎉 tonight 👨‍👩‍👧‍👦'],
    ['Chinese', '关于下周一会议的通知，请各位同事准时参加并提前准备好相关材料，谢谢大家的配合'],
    ['text that looks encoded', 'Literal =?UTF-8?Q?not_encoded?= stays literal'],
    ['one endless word', `${'A'.repeat(1500)}`],
    ['punctuation', 'Re: [JIRA] (PROJ-123) "Fix" <urgent>; 50% off, a=b?'],
  ])('carries a subject exactly: %s', async (_name, subject) => {
    const built = await build({ subject });
    expectFaithful(built);
  });

  it('turns line breaks and control characters in a subject into spaces, so no header can be injected', async () => {
    const built = await build({ subject: '  Invoice\r\nBcc: victim@example.com\r\n\r\nbody\u0000 text\t! ' });
    expect(built.parsed.subject).toBe('Invoice Bcc: victim@example.com body  text !');
    expect(built.parsed.addresses.Bcc).toBeNull();
    expect(bodyPart(built.parsed, 'plain')?.text).toBe('Body of m1\r\n');
  });

  it.each([
    ['a plain name', person('John Smith', 'john@example.com')],
    ['no name', person('', 'john@example.com')],
    ['a name with a comma and quotes', person('Smith, John "Johnny"', 'john@example.com')],
    ['a name with a backslash and brackets', person('ACME\\Sales (EU) [x] <y>', 'sales@example.com')],
    ['a name with a dot and an at sign', person('j.smith@work', 'john@example.com')],
    ['a name in another script', person('Владимир Путин', 'vp@example.ru')],
    ['a long name in another script', person('株式会社サンプル 営業部 第一営業課 課長代理 山田 太郎（やまだ たろう）様', 'yamada@example.jp')],
    ['a long quoted name', person(`Department of ${'Very '.repeat(15)}Long Names, Inc.`, 'dept@example.com')],
    ['a name that looks encoded', person('=?UTF-8?Q?fake?=', 'x@example.com')],
    ['a local part that needs quoting', person('Odd', 'john smith@example.com')],
    ['a local part with dots and tags', person('Tags', 'first.last+tag_1-x@sub.example.co.uk')],
    ['an address literal', person('Literal', 'postmaster@[192.168.0.1]')],
  ])('carries an address exactly: %s', async (_name, address) => {
    const built = await build({ from: address, to: [address, address], cc: [address] });
    const expected = parts(address);
    expect(read(built.parsed.addresses.From)).toEqual([expected]);
    expect(read(built.parsed.addresses.To)).toEqual([expected, expected]);
    expect(read(built.parsed.addresses.Cc)).toEqual([expected]);
    expect(built.parsed.bareLineBreaks).toBe(0);
    expect(built.parsed.headIsAscii).toBe(true);
    expect(built.parsed.longestHeaderLine).toBeLessThanOrEqual(78);
  });

  it.each(['John Smith', 'Smith, John "Johnny"', 'Владимир Путин', '山田 太郎', 'Zoë O\'Brien (PhD)'])(
    "is read the same by Python's newer parser when a name fits one encoded word: %s",
    async (name) => {
      const built = await build({ from: person(name, 'someone@example.com') });
      expect(built.parsed.addresses.From?.[0].name).toBe(name);
    },
  );

  it('writes an international domain in its ASCII form and leaves a non-ASCII local part as UTF-8', async () => {
    const built = await build({ from: person('Info', 'info@bücher.example'), to: [person('Jörg', 'jörg@bücher.example')] });
    expect(read(built.parsed.addresses.From)).toEqual([{ name: 'Info', local: 'info', domain: 'xn--bcher-kva.example' }]);
    expect(built.raw).toContain('To: =?UTF-8?B?SsO2cmc=?= <jörg@xn--bcher-kva.example>\r\n');
  });

  it('invents nothing for a sender without an Internet address', async () => {
    const directoryName = '/O=EXCHANGELABS/OU=EXCHANGE ADMINISTRATIVE GROUP (FYDIBOHF23SPDLT)/CN=RECIPIENTS/CN=JSMITH';
    const built = await build({
      from: person('John Smith', directoryName),
      to: [person('Name Only', ''), person('', ''), person('', 'undisclosed')],
    });
    expect(built.raw).toContain(`From: John Smith\r\n <"${directoryName}">\r\n`);
    expect(built.raw).toContain('To: Name Only <>, <undisclosed>\r\n');
    expect(read(built.parsed.addresses.From)).toEqual([{ name: 'John Smith', local: directoryName, domain: '' }]);
    expect(read(built.parsed.addresses.To)).toEqual([
      { name: 'Name Only', local: '', domain: '' },
      { name: '', local: 'undisclosed', domain: '' },
    ]);
  });

  it('leaves out what the source does not have instead of making it up', async () => {
    const built = await build({ from: null, to: [], date: null, messageId: null, text: null, html: null });
    expect(built.parsed.headers.map(([name]) => name)).toEqual([
      'Subject',
      'MIME-Version',
      'Content-Type',
      'Content-Transfer-Encoding',
    ]);
    expect(shape(built.parsed.tree)).toBe('plain');
    expect(built.parsed.tree.text).toBe('');
  });

  it('treats an unparsed date as no date', async () => {
    const built = await build({ date: new Date(Number.NaN) });
    expect(built.parsed.date).toBeNull();
  });

  it('writes message ids in angle brackets however the source kept them', async () => {
    const built = await build({
      messageId: 'bare.id@example.com',
      inReplyTo: ' <one@example.com>\n\t<two@example.com> ',
      references: ['r1@example.com', '<r2@example.com> <r3@example.com>', ''],
    });
    expect(built.parsed.messageId).toBe('<bare.id@example.com>');
    expect(built.parsed.inReplyTo).toBe('<one@example.com> <two@example.com>');
    expect(built.parsed.references).toBe('<r1@example.com> <r2@example.com> <r3@example.com>');
  });

  const shapes: [string, FakeMessage, string][] = [
    ['text only', { text: 'hi\n' }, 'plain'],
    ['HTML only', { text: null, html: '<p>hi</p>' }, 'html'],
    ['text and HTML', { text: 'hi\n', html: '<p>hi</p>' }, 'alternative(plain, html)'],
    ['attachment only', { text: null, attachments: [{ fileName: 'a.bin', data: PNG }] }, 'mixed(octet-stream)'],
    ['empty text and an attachment', { text: '', attachments: [{ fileName: 'a.bin', data: PNG }] }, 'mixed(plain, octet-stream)'],
    [
      'HTML with an inline image and no text',
      { text: null, html: '<img src="cid:i1">', attachments: [{ fileName: 'i.png', contentType: 'image/png', inline: true, contentId: 'i1', data: PNG }] },
      'related(html, png)',
    ],
    [
      'an inline image the HTML never shows',
      { text: null, html: '<p>no image</p>', attachments: [{ fileName: 'i.png', contentType: 'image/png', inline: true, contentId: 'i1', data: PNG }] },
      'mixed(html, png)',
    ],
    [
      'an inline image without HTML',
      { text: 'hi\n', attachments: [{ fileName: 'i.png', contentType: 'image/png', inline: true, contentId: 'i1', data: PNG }] },
      'mixed(plain, png)',
    ],
  ];
  it.each(shapes)('nests the parts the way mail programs expect: %s', async (_name, fake, expected) => {
    const built = await build(fake);
    expect(shape(built.parsed.tree)).toBe(expected);
    expectFaithful(built, fake.attachments ?? []);
  });

  it('names the HTML as the root of an inline-image group and refers to the image by content id', async () => {
    const built = await build({
      text: null,
      html: '<img src="CID:Image001.PNG@01DA7B2C.3F4C2B10">',
      attachments: [{ fileName: 'image001.png', contentType: 'image/png', inline: true, contentId: 'image001.png@01DA7B2C.3F4C2B10', data: PNG }],
    });
    expect(built.parsed.tree.params).toMatchObject({ type: 'text/html' });
    expect(built.parsed.tree.parts?.[1]).toMatchObject({ contentId: '<image001.png@01DA7B2C.3F4C2B10>', disposition: 'inline' });
  });

  it.each([
    ['plain', 'report.pdf'],
    ['spaces and brackets', 'Annual report (2024) [final] v2.pdf'],
    ['quotes, backslash and semicolons', 'a "quoted"; name\\with=odd.chars;x.txt'],
    ['accents', 'Übersicht für März.pdf'],
    ['Hindi', 'वेतन पर्ची नवंबर 2026.pdf'],
    ['Chinese', '2024年度财务报告（最终版）.xlsx'],
    ['emoji', '🎉 party 🎉.png'],
    ['long ASCII', `${'long-name-'.repeat(20)}.pdf`],
    ['long in another script', `${'とても長いファイル名'.repeat(12)}.pdf`],
    ['looks encoded', '=?UTF-8?B?ZmFrZQ==?=.txt'],
    ['a path', 'folder/sub\\file.txt'],
  ])('writes a file name every mail program can read: %s', async (_name, fileName) => {
    const attachments = [{ fileName, data: PNG }];
    const built = await build({ attachments });
    expectFaithful(built, attachments);
    const [file] = fileParts(built.parsed);
    // Python takes the name from Content-Disposition; Outlook takes it from Content-Type's name.
    expect(file.params.name).toBe(fileName);
  });

  it('writes a non-ASCII file name both ways: RFC 2231 for the standard, encoded words for Outlook', async () => {
    const { raw } = await build({ attachments: [{ fileName: 'Übersicht.pdf', data: PNG }] });
    expect(raw).toContain('Content-Type: application/octet-stream;\r\n name="=?UTF-8?Q?=C3=9Cbersicht=2Epdf?="\r\n');
    expect(raw).toContain("Content-Disposition: attachment; filename*=UTF-8''%C3%9Cbersicht.pdf\r\n");
  });

  it('carries an attachment without a name', async () => {
    const built = await build({ attachments: [{ fileName: '', contentType: 'image/png', data: PNG }] });
    const file = leaves(built.parsed.tree)[1];
    expect(file).toMatchObject({ type: 'image/png', disposition: 'attachment', filename: null, sha256: sha256(PNG) });
  });

  it.each([
    ['message/rfc822', 'application/octet-stream'],
    ['multipart/mixed; boundary=x', 'application/octet-stream'],
    ['not a type', 'application/octet-stream'],
    ['', 'application/octet-stream'],
    ['Text/Calendar; method=REQUEST; charset="utf-8"', 'text/calendar'],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ])('labels an attachment of type "%s" as %s and keeps its bytes', async (contentType, expected) => {
    const data = utf8('From: a@example.com\r\nSubject: inner\r\n\r\ninner body\r\n');
    const built = await build({ attachments: [{ fileName: 'inner.eml', contentType, data }] });
    const [file] = fileParts(built.parsed);
    expect(file.type).toBe(expected);
    expect(file.sha256).toBe(sha256(data));
    expect(allDefects(built.parsed.tree)).toEqual([]);
  });

  it('declares UTF-8 in an HTML body that still names the charset of its source', async () => {
    const html =
      '<html><head><meta http-equiv="Content-Type" content="text/html; charset=windows-1252">' +
      '<META CHARSET=iso-8859-1><meta charset="utf-8"></head><body>Grüße, charset=latin1 in text stays</body></html>';
    const built = await build({ text: null, html });
    expect(built.parsed.tree.text).toBe(
      '<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8">' +
        '<META CHARSET=utf-8><meta charset="utf-8"></head><body>Grüße, charset=latin1 in text stays</body></html>',
    );
  });

  it('corrects the stale charset tag of a Japanese body, so that no mail program decodes the text twice', async () => {
    // As found in a real Outlook for Mac archive: the stored text is Unicode already, yet the page still says iso-2022-jp.
    const japanese = 'お世話になっております。来週の会議の件でご連絡いたします。';
    const html =
      '<html><head>\r\n<meta http-equiv="Content-Type" content="text/html; charset=iso-2022-jp">\r\n' +
      `<META NAME="Generator" CONTENT="MS Exchange Server"><meta charset='ISO-2022-JP'>\r\n<title>会議の件</title></head>` +
      `<body><p>${japanese}</p></body></html>`;
    const built = await build({ subject: '会議の件', text: null, html });

    // Python decodes the part by the charset of its MIME header and gets the text back.
    const part = bodyPart(built.parsed, 'html');
    expect(part?.params.charset.toLowerCase()).toBe('utf-8');
    expect(part?.text).toContain(`<p>${japanese}</p>`);
    // The page now agrees with that header, for the programs that believe the page.
    expect(part?.text).toContain('<meta http-equiv="Content-Type" content="text/html; charset=utf-8">');
    expect(part?.text).toContain("<meta charset='utf-8'>");
    expect(part?.text).not.toMatch(/iso-2022-jp/i);
    expect(built.parsed.subject).toBe('会議の件');
    expect(allDefects(built.parsed.tree)).toEqual([]);
  });

  it('reads a large attachment in small pieces and encodes it without a seam', async () => {
    const megabyte = noise(1024 * 1024, 42);
    const data = new Blob([...Array.from({ length: 24 }, () => megabyte), megabyte.subarray(0, 12_345)]);
    const reads: number[] = [];
    const mailbox = new FakeMailbox([
      { name: 'Inbox', messages: [{ attachments: [{ fileName: 'big.bin', data: tracked(data, reads) }] }] },
    ]);
    const eml = await messageToEml(mailbox, mailbox.ids[0]);

    expect(Math.max(...reads)).toBeLessThanOrEqual(1024 * 1024);
    expect(reads.reduce((sum, size) => sum + size, 0)).toBe(data.size);
    const [parsed] = await parseEml(eml);
    const [file] = fileParts(parsed);
    expect(file.size).toBe(data.size);
    expect(file.sha256).toBe(sha256(await bytesOf(data)));
    expect(parsed.longestLine).toBe(76);
  }, 120_000);

  it('fails when an attachment cannot be read', async () => {
    const mailbox = new FakeMailbox([
      { name: 'Inbox', messages: [{ attachments: [{ fileName: 'gone.pdf', data: new Error('bad CRC') }] }] },
    ]);
    await expect(messageToEml(mailbox, mailbox.ids[0])).rejects.toThrow('bad CRC');
  });
});
