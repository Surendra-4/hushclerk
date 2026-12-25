import { decodeEntities } from '@odt/xml';
import { describe, expect, it } from 'vitest';
import { apply, issueMessages, RENAME, rule, scan, summary, variant } from './helpers';

const FILE = 'excel/headers.xlsx';
const SHEET = 'xl/worksheets/sheet1.xml';

/** The header and footer strings of a sheet as Excel reads them: codes and all, entities resolved. */
function headerFooters(sheet: string | undefined): Record<string, string> {
  const found: Record<string, string> = {};
  for (const [, name, raw] of sheet?.matchAll(/<((?:odd|even|first)(?:Header|Footer))>(.*?)<\/\1>/gs) ?? []) {
    found[name] = decodeEntities(raw);
  }
  return found;
}

describe('page headers and footers', () => {
  it('reports the literal text of each header and footer', async () => {
    const report = await scan(FILE, [RENAME]);
    expect(summary(report.matches)).toEqual([
      'sheet-header | Summary: page header | Acme Pvt Ltd -> Nova Technologies | x1',
      'sheet-header | Summary: page footer | Acme Pvt Ltd -> Nova Technologies | x1',
      'sheet-header | Summary: page header (even pages) | Acme Pvt Ltd -> Nova Technologies | x1',
      'sheet-header | Summary: page footer (even pages) | Acme Pvt Ltd -> Nova Technologies | x1',
      'sheet-header | Summary: page header (first page) | Acme Pvt Ltd -> Nova Technologies | x1',
      'sheet-header | Summary: page footer (first page) | Acme Pvt Ltd -> Nova Technologies | x1',
    ]);
    // The context of a match stops at the codes around it.
    expect(report.matches.map((match) => `${match.before}|${match.after}`)).toEqual([
      '|',
      'R&D by |',
      '|',
      '|',
      '| ',
      '|',
    ]);
  });

  it('does not take a formatting code for text', async () => {
    // Fonts, colours, a font size, and the "+1" that is added to the page number in "&P+1".
    const codes = ['Arial', 'Bold', 'Italic', 'Regular', 'FF0000', '01+000', '14', 'K0', '+1'];
    const report = await scan(FILE, codes.map((code) => rule(code, 'x')));
    expect(report.matches).toEqual([]);
  });

  it('writes new text between the codes, with a literal ampersand doubled', async () => {
    const { result, changed, after } = await apply(FILE, [rule('Acme Pvt Ltd', 'Nova & Co')]);
    expect(result.applied).toBe(6);
    expect(changed).toEqual([SHEET]);
    expect(headerFooters(after.get(SHEET))).toEqual({
      oddHeader: '&L&"Arial,Bold"&12Nova && Co&C&D&RPage &P of &N',
      // "Acme &BPvt&B Ltd" has codes inside the phrase, so it is not the phrase.
      oddFooter: '&LAcme &BPvt&B Ltd&CR&&D by Nova && Co&R&K01+000&F',
      evenHeader: '&C&14Nova && Co&8 2026',
      evenFooter: '&R&KFF0000Nova && Co&K000000 internal',
      firstHeader: '&CNova && Co &A',
      firstFooter: '&L&"-,Italic"Nova && Co&"-,Regular" (first page)&RPage &P+1',
    });
    expect(after.get(SHEET)).toContain('<oddHeader>&amp;L&amp;"Arial,Bold"&amp;12Nova &amp;&amp; Co&amp;C');
  });

  it('keeps digits apart from a font size code in front of them', async () => {
    const { after } = await apply(FILE, [rule('Acme Pvt Ltd', '3M India')]);
    expect(headerFooters(after.get(SHEET))).toMatchObject({
      oddHeader: '&L&"Arial,Bold"&12 3M India&C&D&RPage &P of &N',
      evenHeader: '&C&14 3M India&8 2026',
      evenFooter: '&R&KFF00003M India&K000000 internal',
      firstHeader: '&C3M India &A',
    });
  });

  it('finds an ampersand that the header writes doubled', async () => {
    const { result, after } = await apply(FILE, [rule('R&D', 'Research')]);
    expect(summary(result.matches)).toEqual(['sheet-header | Summary: page footer | R&D -> Research | x1']);
    expect(headerFooters(after.get(SHEET)).oddFooter).toBe('&LAcme &BPvt&B Ltd&CResearch by Acme Pvt Ltd&R&K01+000&F');
  });

  it('lets a header grow to the 255 characters Excel allows, and reports a match that would take it further', async () => {
    const filler = 'x'.repeat(235);
    const workbook = await variant(FILE, {
      [SHEET]: (xml) => xml.replace(/<evenFooter>.*?<\/evenFooter>/, `<evenFooter>&amp;CAcme Pvt Ltd ${filler}</evenFooter>`),
    });
    // 250 characters before, 255 after.
    const fits = await apply(workbook, [RENAME]);
    expect(headerFooters(fits.after.get(SHEET)).evenFooter).toBe(`&CNova Technologies ${filler}`);

    // 261 characters is more than Excel takes: that footer stays, and the other five are written.
    const over = await apply(workbook, [rule('Acme Pvt Ltd', 'Nova Technologies Group')]);
    expect(over.result.applied).toBe(5);
    expect(headerFooters(over.after.get(SHEET))).toMatchObject({
      evenFooter: `&CAcme Pvt Ltd ${filler}`,
      evenHeader: '&C&14Nova Technologies Group&8 2026',
    });
    expect(issueMessages(over.result, 'left-unchanged')).toContain(
      '“Acme Pvt Ltd” in Summary: page footer (even pages) was left unchanged: it would grow past the 255 characters Excel allows in a header or footer; change it in Excel.',
    );
  });

  it('counts an ampersand twice towards that limit, as the header writes it', async () => {
    const filler = 'x'.repeat(235);
    const workbook = await variant(FILE, {
      [SHEET]: (xml) => xml.replace(/<evenFooter>.*?<\/evenFooter>/, `<evenFooter>&amp;CAcme Pvt Ltd ${filler}</evenFooter>`),
    });
    // Sixteen characters to read, seventeen in the header: 255 in all.
    const fits = await apply(workbook, [rule('Acme Pvt Ltd', 'Nova & Sons Ltd.')]);
    expect(headerFooters(fits.after.get(SHEET)).evenFooter).toBe(`&CNova && Sons Ltd. ${filler}`);
    // One more makes 256, though the text itself would only be 255 long.
    const over = await apply(workbook, [rule('Acme Pvt Ltd', 'Nova & Sons Ltd..')]);
    expect(headerFooters(over.after.get(SHEET)).evenFooter).toBe(`&CAcme Pvt Ltd ${filler}`);
  });

  it('reports a header stored as a CDATA section and leaves it as it is', async () => {
    const { result, changed } = await apply(FILE, [RENAME]);
    expect(issueMessages(result, 'left-unchanged')).toEqual([
      '“Acme Pvt Ltd” in Archive: page header was left unchanged: it is stored in an unusual form; change it in Excel.',
    ]);
    expect(changed).toEqual([SHEET]);
  });
});
