import { describe, expect, it } from 'vitest';
import { MailExportError, messageToPdf, type PdfOptions } from '../../src/export/index';
import { FakeMailbox, person, type FakeMessage } from './support/fake-mailbox';
import { bytesOf, font, hasFont, hasFonts, hasPdfTools, hasPython, inspectPdf, noise, type PdfFacts } from './support/oracles';

const available = hasPdfTools && hasPython && hasFonts;
const MARGIN = 56;
const A4 = { width: 595.28, height: 841.89 };

/** The fonts are read once: every test that hands the same arrays over reuses what was parsed. */
const files = new Map<string, Uint8Array<ArrayBuffer>>();
function fontFile(name: string): Uint8Array<ArrayBuffer> {
  let bytes = files.get(name);
  if (bytes === undefined) {
    bytes = font(name);
    files.set(name, bytes);
  }
  return bytes;
}

function latin(): PdfOptions {
  return { fonts: [fontFile('NotoSans-Regular.ttf')], boldFont: fontFile('NotoSans-Bold.ttf') };
}

async function pdfOf(fake: FakeMessage, options: PdfOptions = latin()): Promise<Blob> {
  const mailbox = new FakeMailbox([{ name: 'Inbox', messages: [fake] }]);
  return messageToPdf(mailbox, mailbox.ids[0], options);
}

async function facts(fake: FakeMessage, options?: PdfOptions): Promise<PdfFacts> {
  return inspectPdf(await pdfOf(fake, options));
}

/** The lines pdftotext finds, without the empty ones and without the marks it puts around right-to-left text. */
function lines(text: string): string[] {
  return text
    .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
    .split(/[\n\f]/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/**
 * The body as pdftotext reads it: the lines after the header block, without the page number.
 * pdftotext takes the header's labels and values for two columns and may list either first, so
 * the block ends with whichever comes later, the "Date:" label or the date itself.
 */
function bodyOf(pdf: PdfFacts): string[] {
  const all = lines(pdf.text);
  const headerEnd = Math.max(all.indexOf('Date:'), all.findIndex((line) => line.endsWith('(UTC)')));
  return all.slice(headerEnd + 1, -1);
}

function wordAt(pdf: PdfFacts, text: string): PdfFacts['words'][number] {
  const word = pdf.words.find((candidate) => candidate.text === text);
  if (word === undefined) throw new Error(`No word "${text}" in the PDF`);
  return word;
}

describe.skipIf(!available)('messageToPdf', () => {
  it('makes a sound PDF with the header fields and the body as text', async () => {
    const pdf = await facts({
      subject: 'Quarterly résumé — naïve café',
      from: person('Zoë O\'Brien', 'zoe@example.com'),
      to: [person('Ann Lee', 'ann@example.com'), person('', 'bob@example.com')],
      cc: [person('Legal', 'legal@example.com')],
      bcc: [person('Audit', 'audit@example.com')],
      date: new Date(Date.UTC(2024, 2, 21, 14, 5, 9)),
      text: 'Dear all,\n\nThe figures are attached.\n    Indented line stays indented.\n\nRegards,\nZoë\n',
      attachments: [
        { fileName: 'figures.xlsx', data: noise(10, 1) },
        { fileName: '', data: noise(10, 2) },
      ],
    });

    expect(pdf.sound, pdf.checkOutput).toBe(true);
    expect(pdf.pages).toBe(1);
    expect(pdf.pageSize).toBe('595.28 x 841.89 pts (A4)');
    expect(pdf.title).toBe('Quarterly résumé — naïve café');
    expect(pdf.author).toBe("Zoë O'Brien <zoe@example.com>");
    expect(pdf.fonts.map(({ name, ...font }) => ({ name: name.replace(/^[A-Z]{6}\+/, ''), ...font }))).toEqual([
      { name: 'NotoSans-Regular', type: 'CID TrueType', embedded: true, subset: true, unicode: true },
      { name: 'NotoSans-Bold', type: 'CID TrueType', embedded: true, subset: true, unicode: true },
    ]);
    // pypdf reads the page in the order it was written: title, each label with its value, then the body.
    expect(lines(pdf.pypdf.text).join('\n')).toBe(
      [
        'Quarterly résumé — naïve café',
        "From: Zoë O'Brien <zoe@example.com>",
        'To: Ann Lee <ann@example.com>; bob@example.com',
        'Cc: Legal <legal@example.com>',
        'Bcc: Audit <audit@example.com>',
        'Date: Thursday, 21 March 2024, 14:05:09 (UTC)',
        'Attachments: figures.xlsx; (unnamed)',
        'Dear all,',
        'The figures are attached.',
        'Indented line stays indented.',
        'Regards,',
        'Zoë',
        'Page 1 of 1',
      ].join('\n'),
    );
    // pdftotext works from positions and finds the same text.
    for (const line of ['Quarterly résumé — naïve café', "Zoë O'Brien <zoe@example.com>", 'The figures are attached.', 'Regards,']) {
      expect(lines(pdf.text)).toContain(line);
    }
    expect(wordAt(pdf, 'Indented').xMin).toBeGreaterThan(wordAt(pdf, 'Regards,').xMin + 8);
    expect(wordAt(pdf, 'From:').xMin).toBeCloseTo(MARGIN, 0);
    expect(wordAt(pdf, 'Dear').xMin).toBeCloseTo(MARGIN, 0);
  });

  it('gives the same bytes for the same message', async () => {
    const fake: FakeMessage = { subject: 'Twice', text: 'The same, both times.\n' };
    expect(await bytesOf(await pdfOf(fake))).toEqual(await bytesOf(await pdfOf(fake)));
  });

  it('wraps text at the margin, continues on further pages and numbers them', async () => {
    const paragraph = 'The quick brown fox jumps over the lazy dog and keeps running along the river bank. ';
    const text = Array.from({ length: 60 }, (_, index) => `${index + 1}. ${paragraph.repeat(1 + (index % 4))}`).join('\n\n');
    const pdf = await facts({ text });

    expect(pdf.sound, pdf.checkOutput).toBe(true);
    expect(pdf.pages).toBeGreaterThan(2);
    expect(pdf.pypdf.pages).toBe(pdf.pages);
    for (const word of pdf.words) {
      expect(word.xMin).toBeGreaterThanOrEqual(MARGIN - 0.5);
      expect(word.xMax).toBeLessThanOrEqual(A4.width - MARGIN + 0.5);
      expect(word.yMin).toBeGreaterThanOrEqual(MARGIN - 6);
      expect(word.yMax).toBeLessThanOrEqual(A4.height - 20);
    }
    for (let page = 1; page <= pdf.pages; page++) expect(lines(pdf.text)).toContain(`Page ${page} of ${pdf.pages}`);
    // Every word of the body is there, in order.
    const body = lines(pdf.text).filter((line) => !/^Page \d+ of \d+$/.test(line)).join(' ');
    expect(body).toContain(text.replace(/\s+/g, ' ').trim());
  });

  it('breaks a word that is wider than the page instead of running off it', async () => {
    const token = `https://example.com/${'segment-'.repeat(60)}end`;
    const pdf = await facts({ text: `Before ${token} after\n` });
    for (const word of pdf.words) expect(word.xMax).toBeLessThanOrEqual(A4.width - MARGIN + 0.5);
    expect(lines(pdf.text).join('')).toContain(token);
  });

  it('uses the page size and the time zone asked for', async () => {
    const pdf = await facts({ date: new Date(Date.UTC(2024, 2, 21, 20, 5, 9)) }, { ...latin(), pageSize: 'letter', timeZone: 'Asia/Kolkata' });
    expect(pdf.pageSize).toBe('612 x 792 pts (letter)');
    expect(lines(pdf.text)).toContain('Friday, 22 March 2024, 01:35:09 (UTC+05:30)');
    const west = await facts({ date: new Date(Date.UTC(2024, 0, 1, 3, 30, 0)) }, { ...latin(), timeZone: 'America/New_York' });
    expect(lines(west.text)).toContain('Sunday, 31 December 2023, 22:30:00 (UTC-05:00)');
  });

  it.runIf(hasFont('NotoSansDevanagari-Regular.ttf') && hasFont('NotoSansSC-Regular.otf'))(
    'draws other scripts with the further fonts and gives their text back',
    async () => {
      const hindi = 'नमस्ते दुनिया। यह एक परीक्षण है। क्षत्रिय ज्ञान श्री कृष्ण हिंदी।';
      const chinese = '你好，世界。这是一个测试。';
      const pdf = await facts(
        {
          subject: 'वेतन पर्ची — 工资单',
          from: person('राजेश कुमार', 'rajesh@example.in'),
          text: `${hindi}\n${chinese}\nПривет, мир! Γειά σου Κόσμε.\n`,
        },
        { fonts: [fontFile('NotoSans-Regular.ttf'), fontFile('NotoSansDevanagari-Regular.ttf'), fontFile('NotoSansSC-Regular.otf')] },
      );
      expect(pdf.sound, pdf.checkOutput).toBe(true);
      expect(pdf.fonts.map((entry) => entry.type).sort()).toEqual(['CID TrueType', 'CID TrueType', 'CID Type 0C']);
      expect(pdf.fonts.every((entry) => entry.embedded && entry.subset && entry.unicode)).toBe(true);
      expect(lines(pdf.text)).toEqual(expect.arrayContaining(['वेतन पर्ची — 工资单', hindi, chinese, 'Привет, мир! Γειά σου Κόσμε.']));
      expect(pdf.title).toBe('वेतन पर्ची — 工资单');
    },
  );

  it.runIf(hasFont('NotoSansArabic-Regular.ttf') && hasFont('NotoSansHebrew-Regular.ttf'))(
    'sets right-to-left text from the right and gives it back in reading order',
    async () => {
      const arabic = 'مرحبا بالعالم هذا اختبار للنص العربي';
      const hebrew = 'שלום עולם זהו מבחן (עם סוגריים) ומספר';
      const pdf = await facts(
        { text: `${arabic}\n${hebrew}\nEnglish with עברית inside.\n` },
        { fonts: [fontFile('NotoSans-Regular.ttf'), fontFile('NotoSansArabic-Regular.ttf'), fontFile('NotoSansHebrew-Regular.ttf')] },
      );
      expect(pdf.sound, pdf.checkOutput).toBe(true);
      const found = lines(pdf.text);
      expect(found).toContain(arabic);
      expect(found).toContain(hebrew);
      // A right-to-left paragraph ends at the right margin; a left-to-right one that quotes Hebrew starts at the left.
      const arabicWords = pdf.words.filter((word) => /[\u0600-\u06ff]/.test(word.text));
      expect(Math.max(...arabicWords.map((word) => word.xMax))).toBeCloseTo(A4.width - MARGIN, 0);
      expect(wordAt(pdf, 'English').xMin).toBeCloseTo(MARGIN, 0);
    },
  );

  it.runIf(hasFont('NotoSansJP-Regular.otf'))('shows a Japanese HTML body whatever charset its own tags still claim', async () => {
    // From a real Outlook for Mac archive: the text is stored as Unicode, the page says iso-2022-jp.
    const japanese = 'お世話になっております。来週の会議の件でご連絡いたします。';
    const html =
      '<html><head><meta http-equiv="Content-Type" content="text/html; charset=iso-2022-jp">' +
      `<meta charset="iso-2022-jp"><title>会議の件</title></head><body><p>${japanese}</p></body></html>`;
    const pdf = await facts(
      { subject: '会議の件', text: null, html },
      { fonts: [fontFile('NotoSans-Regular.ttf'), fontFile('NotoSansJP-Regular.otf')] },
    );
    expect(pdf.sound, pdf.checkOutput).toBe(true);
    expect(bodyOf(pdf)).toEqual([japanese]);
    expect(lines(pdf.text)[0]).toBe('会議の件');
    expect(pdf.text).not.toMatch(/charset|iso-2022/i);
  });

  it.runIf(hasFont('NotoSansDevanagari-Regular.ttf') && hasFont('NotoSansDevanagari-Bold.ttf'))(
    'draws a subject in another script in bold when a bold font for that script is given',
    async () => {
      const fake: FakeMessage = { subject: 'Payslip वेतन पर्ची', text: 'Plain body.\n' };
      const fonts = [fontFile('NotoSans-Regular.ttf'), fontFile('NotoSansDevanagari-Regular.ttf')];
      const used = (pdf: PdfFacts): string[] => pdf.fonts.map((entry) => entry.name.replace(/^[A-Z]{6}\+/, '')).sort();

      // One bold font, as before: the part of the subject it lacks falls back to the regular fonts.
      const single = await facts(fake, { fonts, boldFont: fontFile('NotoSans-Bold.ttf') });
      expect(used(single)).toEqual(['NotoSans-Bold', 'NotoSans-Regular', 'NotoSansDevanagari-Regular']);

      // A list of bold fonts: the whole subject is bold, and the regular Devanagari font is not needed at all.
      const several = await facts(fake, { fonts, boldFont: [fontFile('NotoSans-Bold.ttf'), fontFile('NotoSansDevanagari-Bold.ttf')] });
      expect(used(several)).toEqual(['NotoSans-Bold', 'NotoSans-Regular', 'NotoSansDevanagari-Bold']);
      expect(several.sound, several.checkOutput).toBe(true);
      expect(lines(several.text)[0]).toBe('Payslip वेतन पर्ची');
      expect(lines(single.text)[0]).toBe('Payslip वेतन पर्ची');
    },
  );

  it('draws a placeholder for a character that no font has', async () => {
    const pdf = await facts({ subject: 'Emoji 🎉 and 你好', text: 'Latin stays. 日本語 does not.\n' });
    expect(pdf.sound, pdf.checkOutput).toBe(true);
    expect(lines(pdf.text)).toContain('Emoji \ufffd and \ufffd\ufffd');
    expect(lines(pdf.text)).toContain('Latin stays. \ufffd\ufffd\ufffd does not.');
  });

  it('prefers the plain-text body and turns to the HTML body only when there is none', async () => {
    const both = await facts({ text: 'From the text part.\n', html: '<p>From the HTML part.</p>' });
    expect(lines(both.text)).toContain('From the text part.');
    expect(both.text).not.toContain('From the HTML part.');
    for (const text of [null, '', '  \n\n']) {
      const htmlOnly = await facts({ text, html: '<p>From the HTML part.</p>' });
      expect(lines(htmlOnly.text)).toContain('From the HTML part.');
    }
  });

  it('turns an HTML body into text that keeps its structure', async () => {
    const html = `<!DOCTYPE html><html><head><title>Not shown</title><style>p { color: red }</style>
      <script>document.write('not shown')</script></head><body>
      <!-- a comment --><!--[if mso]><p>Only for old Outlook</p><![endif]-->
      <h1>Status report</h1>
      <p>Hello   <b>team</b>,
         welcome&nbsp;back &amp; thanks &mdash; see the <a href="https://example.com/r?id=42&amp;x=1">report</a>,
         <a href="https://example.com/">https://example.com</a> or <a href="mailto:ann@example.com?subject=Hi">write to Ann</a>.</p>
      <p>Line one<br>line two<br><br>after an empty line</p>
      <ul><li>First point</li><li>Second point<ul><li>Nested point</li></ul></li></ul>
      <ol start="3"><li>Third</li><li value="7">Seventh</li><li>Eighth</li></ol>
      <table><tr><th>Item</th><th>Qty</th></tr><tr><td>Widget</td><td>2</td></tr>
        <tr><td><p>A cell with</p><p>two paragraphs</p></td><td>and its neighbour</td></tr></table>
      <blockquote>Quoted once<blockquote>Quoted twice</blockquote></blockquote>
      <pre>  kept   as
    typed</pre>
      <div style="display:none">Hidden preheader</div><span hidden>Hidden too</span>
      <a href="https://example.com/shop"><img src="cid:logo" alt="Visit our shop"></a><img src="https://example.com/pixel.gif" alt="tracking pixel">
      <p>&copy; 2024 &euro;5 &#8364;6 &#x20AC;7 &#150; AT&T &unknown; 3 &lt; 4</p>
    </body></html>`;
    const pdf = await facts({ text: null, html });

    expect(bodyOf(pdf)).toEqual([
      'Status report',
      'Hello team, welcome back & thanks — see the report (https://example.com/r?id=42&x=1),',
      'https://example.com or write to Ann (ann@example.com).',
      'Line one',
      'line two',
      'after an empty line',
      '• First point',
      '• Second point',
      '• Nested point',
      '3. Third',
      '7. Seventh',
      '8. Eighth',
      'Item | Qty',
      'Widget | 2',
      'A cell with',
      'two paragraphs',
      'and its neighbour',
      'Quoted once',
      'Quoted twice',
      'kept as',
      'typed',
      'Visit our shop (https://example.com/shop)',
      '© 2024 €5 €6 €7 – AT&T &unknown; 3 < 4',
    ]);
    // Lists and quotes step to the right, and preformatted text keeps its spaces.
    const left = wordAt(pdf, 'Status').xMin;
    expect(wordAt(pdf, 'First').xMin).toBeGreaterThan(left + 10);
    expect(wordAt(pdf, 'Nested').xMin).toBeGreaterThan(wordAt(pdf, 'First').xMin + 10);
    expect(wordAt(pdf, 'Third').xMin).toBeCloseTo(wordAt(pdf, 'First').xMin, 0);
    expect(wordAt(pdf, 'once').xMin).toBeGreaterThan(left + 10);
    expect(wordAt(pdf, 'twice').xMin).toBeGreaterThan(wordAt(pdf, 'once').xMin + 10);
    expect(wordAt(pdf, 'typed').xMin).toBeGreaterThan(wordAt(pdf, 'kept').xMin + 4);
    expect(wordAt(pdf, 'Widget').xMin).toBeCloseTo(left, 0);
  });

  it('reads Outlook and Word markup the way Outlook shows it', async () => {
    const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body>
      <p class="MsoNormal">First line<o:p></o:p></p>
      <p class="MsoNormal">Second line<o:p></o:p></p>
      <p class="MsoNormal"><o:p>&nbsp;</o:p></p>
      <p class="MsoNormal">After one empty line</p>
      <p class=MsoListParagraph style='text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span
        style='font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;
        </span></span></span><![endif]>Bulleted by Word<o:p></o:p></p>
      <p class=MsoListParagraph><![if !supportLists]><span style='mso-list:Ignore'>2.<span>&nbsp;&nbsp; </span></span><![endif]>Numbered by Word</p>
      <div style='border:none;border-top:solid #E1E1E1 1.0pt'><p class=MsoNormal><b>From:</b> Bob<br><b>Sent:</b> Monday</p></div>
    </body></html>`;
    const pdf = await facts({ text: null, html });
    expect(bodyOf(pdf)).toEqual([
      'First line',
      'Second line',
      'After one empty line',
      '• Bulleted by Word',
      '2. Numbered by Word',
      'From: Bob',
      'Sent: Monday',
    ]);
    // The paragraphs sit one line apart, and the empty one leaves exactly one line free.
    const y = (text: string): number => wordAt(pdf, text).yMin;
    const step = y('Second') - y('First');
    expect(step).toBeCloseTo(15, 0);
    expect(y('After') - y('Second')).toBeCloseTo(2 * step, 0);
  });

  it('makes sense of markup that is cut off, unclosed or misnested', async () => {
    const html =
      '<p>One<p>Two<div>Three</span></div></p></td>Four<table><td>Five<td>Six<tr><td>Seven</table>' +
      '<ul><li>Eight<li>Nine</ul><b><i>Ten</b></i> a < b <notatag <a href=swallowed.html>Eleven</a> ' +
      '<a href=unquoted.html>link</a><br/>Twelve <!-- never closed';
    const pdf = await facts({ text: null, html });
    expect(pdf.sound, pdf.checkOutput).toBe(true);
    expect(bodyOf(pdf)).toEqual([
      'One',
      'Two',
      'Three',
      'Four',
      'Five | Six',
      'Seven',
      '• Eight',
      '• Nine',
      // As in a browser, "<notatag <a href=...>" is one tag, so "Eleven" is no link.
      'Ten a < b Eleven link (unquoted.html)',
      'Twelve',
    ]);
  });

  it('makes a page for a message that has nothing in it', async () => {
    const pdf = await facts({ subject: '  ', from: null, to: [], date: null, text: null, html: null });
    expect(pdf.sound, pdf.checkOutput).toBe(true);
    expect(lines(pdf.text)).toEqual(['(no subject)', 'Page 1 of 1']);
    expect(pdf.author).toBe('');
  });

  it('keeps hundreds of recipients inside the page', async () => {
    const to = Array.from({ length: 400 }, (_, index) => person(`Recipient Number ${index}`, `recipient.${index}@lists.example.com`));
    const pdf = await facts({ to, text: 'Short body.\n' });
    expect(pdf.pages).toBeGreaterThan(1);
    for (const word of pdf.words) expect(word.xMax).toBeLessThanOrEqual(A4.width - MARGIN + 0.5);
    expect(lines(pdf.text).join(' ')).toContain('Recipient Number 399 <recipient.399@lists.example.com>');
    expect(lines(pdf.text)).toContain('Short body.');
  });

  it('rejects fonts it cannot use, before reading the message', async () => {
    const mailbox = new FakeMailbox([{ name: 'Inbox', messages: [{}] }]);
    const failure = async (options: PdfOptions): Promise<unknown> =>
      messageToPdf(mailbox, mailbox.ids[0], options).catch((error: unknown) => error);

    const none = await failure({ fonts: [] });
    expect(none).toBeInstanceOf(MailExportError);
    expect((none as MailExportError).code).toBe('bad-request');
    for (const bytes of [noise(4096, 3), new Uint8Array(0), Uint8Array.from([0x77, 0x4f, 0x46, 0x32, 0, 1, 0, 0, 0, 0, 0, 0])]) {
      const bad = await failure({ fonts: [fontFile('NotoSans-Regular.ttf'), bytes] });
      expect(bad).toBeInstanceOf(MailExportError);
      expect((bad as MailExportError).code).toBe('bad-font');
    }
    const zone = await failure({ ...latin(), timeZone: 'Nowhere/Land' });
    expect((zone as MailExportError).code).toBe('bad-time-zone');
    expect(mailbox.calls).toEqual([]);
  });
});
