import { describe, expect, it } from 'vitest';
import { apply, issueMessages, RENAME, rule, scan, summary, variant } from './helpers';

const FILE = 'excel/strings.xlsx';
const TABLE = 'xl/sharedStrings.xml';

/** The items of a shared string table, as written. */
function items(table: string | undefined): string[] {
  return table?.match(/<si>.*?<\/si>/gs) ?? [];
}

describe('shared strings', () => {
  it('reports each string once, with the cells that show it', async () => {
    const report = await scan(FILE, [RENAME]);
    expect(report.kind).toBe('excel');
    expect(summary(report.matches)).toEqual([
      'cell | Summary!A1, Data!A1 | Acme Pvt Ltd -> Nova Technologies | x2',
      'cell | Summary!B1 (+39 more cells) | Acme Pvt Ltd -> Nova Technologies | x40',
      'cell | Summary!A2 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Summary!A3 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Summary!A4 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Summary!A5 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Summary!A6 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Summary!A7 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Data!A3 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Data!A4 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Data!A5 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Data!A6 | Acme Pvt Ltd -> Nova Technologies | x1',
      'cell | Stored text that no cell uses | Acme Pvt Ltd -> Nova Technologies | x0',
    ]);
    expect(new Set(report.matches.map((match) => match.part))).toEqual(new Set([TABLE]));
  });

  it('finds a phrase that formatting splits across runs', async () => {
    const { matches } = await scan(FILE, [RENAME]);
    expect(matches.find((match) => match.where.label === 'Summary!A3')).toMatchObject({
      before: '',
      found: 'Acme Pvt Ltd',
      after: ' annual report',
      mixedFormatting: true,
    });
    expect(matches.find((match) => match.where.label === 'Summary!A4')).toMatchObject({
      before: 'Prepared by ',
      mixedFormatting: false,
    });
  });

  it('rewrites the string table and no other part', async () => {
    const { result, changed, after } = await apply(FILE, [RENAME]);
    expect(result.applied).toBe(13);
    expect(changed).toEqual([TABLE]);
    expect(items(after.get(TABLE))).toEqual([
      '<si><t>Nova Technologies</t></si>',
      '<si><t>Client: Nova Technologies</t></si>',
      '<si><t>Supplier: Nova Technologies (India)</t></si>',
      // The bold run held "Pvt" and nothing else, so it went with its text.
      '<si><r><t xml:space="preserve">Nova Technologies</t></r><r><t xml:space="preserve"> annual report</t></r></si>',
      '<si><r><t xml:space="preserve">Prepared by </t></r><r><rPr><i val="1"/></rPr><t>Nova Technologies</t></r></si>',
      '<si><t xml:space="preserve">  Nova Technologies  </t></si>',
      '<si><t>R&amp;D &lt;Nova Technologies&gt; &amp; Sons</t></si>',
      '<si><t>Nova Technologies\nHead office</t></si>',
      '<si><t>Tel: 022-5550-0100</t></si>',
      '<si><t>Other Co</t></si>',
      '<si><t>Nova Technologies_x000D_\nRegistered office</t></si>',
      '<si><t>Code_x005F_x0041_ for Nova Technologies</t></si>',
      '<si><t>東京支店 Nova Technologies</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh><phoneticPr fontId="0"/></si>',
      '<si><t>Nova Technologies 東京支店</t><phoneticPr fontId="0"/></si>',
      '<si><r><t xml:space="preserve">Acme Pvt Ltd </t></r><r><rPr><b val="1"/></rPr><t>大阪</t></r>' +
        '<rPh sb="13" eb="15"><t>オオサカ</t></rPh><phoneticPr fontId="0"/></si>',
      '<si><t>Nova Technologies (archived)</t></si>',
    ]);
  });

  it('leaves formulas, validation lists and the results of formulas alone, and says so once each for the sheet', async () => {
    const { result, after } = await apply(FILE, [RENAME]);
    const sheet = after.get('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<c r="C2" t="str"><f>A1&amp;" (parent)"</f><v>Acme Pvt Ltd (parent)</v></c>');
    expect(sheet).toContain('<f>IF(A1="Acme Pvt Ltd","ours","theirs")</f><v>ours</v>');
    expect(sheet).toContain('<formula1>"Acme Pvt Ltd,Other Co"</formula1>');
    expect(issueMessages(result, 'left-unchanged').slice(0, 2)).toEqual([
      '“Acme Pvt Ltd” in the formulas and rules of Summary was left unchanged: formulas, data-validation lists and formatting rules are not changed; edit them in Excel where they should use the new text.',
      '“Acme Pvt Ltd” in the formula results of Summary was left unchanged: they are worked out again from their formulas when Excel recalculates.',
    ]);
  });

  it('keeps a string whose match is excluded', async () => {
    const { result, after } = await apply(FILE, [RENAME], {}, [1]);
    expect(result.applied).toBe(12);
    expect(items(after.get(TABLE)).slice(0, 3)).toEqual([
      '<si><t>Nova Technologies</t></si>',
      '<si><t>Client: Acme Pvt Ltd</t></si>',
      '<si><t>Supplier: Nova Technologies (India)</t></si>',
    ]);
  });

  it('asks for white space to be kept where new text begins or ends with it', async () => {
    const { after } = await apply(FILE, [rule('Supplier:', ' Supplier:'), rule('Other Co', 'Other Co ')]);
    const table = items(after.get(TABLE));
    expect(table[2]).toBe('<si><t xml:space="preserve"> Supplier: Acme Pvt Ltd (India)</t></si>');
    expect(table[9]).toBe('<si><t xml:space="preserve">Other Co </t></si>');
  });

  it('writes what XML and the string format reserve in their escaped forms', async () => {
    const { after } = await apply(FILE, [rule('Other Co', 'R&D <Lab>_x0041_\rend')]);
    expect(items(after.get(TABLE))[9]).toBe('<si><t>R&amp;D &lt;Lab&gt;_x005F_x0041__x000D_end</t></si>');
  });

  it('matches the characters that _xHHHH_ codes stand for', async () => {
    const rules = [rule('Ltd\\r\\nRegistered', 'Ltd, registered', { regex: true }), rule('Code_x0041_', 'Code A')];
    const { result, after } = await apply(FILE, rules);
    expect(summary(result.matches)).toEqual([
      'cell | Data!A3 | Ltd\r\nRegistered -> Ltd, registered | x1',
      'cell | Data!A4 | Code_x0041_ -> Code A | x1',
    ]);
    const table = items(after.get(TABLE));
    expect(table[10]).toBe('<si><t>Acme Pvt Ltd, registered office</t></si>');
    expect(table[11]).toBe('<si><t>Code A for Acme Pvt Ltd</t></si>');
  });

  it('offers a match that keeps a cell within 32,767 characters, and reports one that would not', async () => {
    const long = `Acme Pvt Ltd ${'x'.repeat(32_752)}`;
    const workbook = await variant(FILE, {
      [TABLE]: (xml) => xml.replace('<t>Tel: 022-5550-0100</t>', `<t>${long}</t>`),
    });
    // The cell holds 32,765 characters. Two more fit; three do not.
    const fits = await scan(workbook, [rule('Acme Pvt Ltd', 'Nova Tech Ltd!')]);
    expect(fits.matches.some((match) => match.where.label === 'Summary!A8')).toBe(true);
    const over = await scan(workbook, [rule('Acme Pvt Ltd', 'Nova Tech Ltd!!')]);
    expect(over.matches.some((match) => match.where.label === 'Summary!A8')).toBe(false);
    expect(issueMessages(over, 'left-unchanged')).toContain(
      '“Acme Pvt Ltd” in Summary!A8 was left unchanged: the text would grow past the 32,767 characters Excel allows there; change it in Excel.',
    );
  });

  it('does not read phonetic guides', async () => {
    const report = await scan(FILE, [rule('トウキョウ', 'とうきょう')]);
    expect(report.matches).toEqual([]);
  });

  it('keeps a phonetic guide only while the text it sits on is as it was', async () => {
    const { after } = await apply(FILE, [RENAME]);
    const table = items(after.get(TABLE));
    // The guide of "東京" comes before the phrase in one string and after it in the next.
    expect(table[12]).toBe('<si><t>東京支店 Nova Technologies</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh><phoneticPr fontId="0"/></si>');
    expect(table[13]).toBe('<si><t>Nova Technologies 東京支店</t><phoneticPr fontId="0"/></si>');
  });

  it('reports a formatted string with phonetic guides instead of changing it', async () => {
    const report = await scan(FILE, [RENAME]);
    expect(issueMessages(report, 'left-unchanged')).toContain(
      '“Acme Pvt Ltd” in Data!A7 was left unchanged: it has phonetic guides (furigana) that are tied to positions in its formatted text; change it in Excel.',
    );
  });
});

describe('named ranges', () => {
  it('keep their names and what they stand for', async () => {
    const names = '<definedNames><definedName name="Acme_Pvt_Ltd">"Acme Pvt Ltd"</definedName></definedNames>';
    const file = await variant(FILE, { 'xl/workbook.xml': (xml) => xml.replace('<definedNames/>', names) });
    const { result, after } = await apply(file, [RENAME, rule('Acme_Pvt_Ltd', 'Nova')]);
    expect(result.applied).toBeGreaterThan(0);
    expect(after.get('xl/workbook.xml')).toContain(names);
  });
});

describe('sheet tabs', () => {
  it('reports a tab name a rule matches, and changes nothing', async () => {
    const report = await scan(FILE, [rule('Summary', 'Overview')]);
    expect(report.matches).toEqual([]);
    expect(issueMessages(report, 'left-unchanged')).toEqual([
      '“Summary” in the name of the sheet tab “Summary” was left unchanged: sheet tab names are used by formulas; rename the tab in Excel.',
    ]);
    const { result, changed } = await apply(FILE, [rule('Summary', 'Overview')]);
    expect(result.output).toBeNull();
    expect(changed).toEqual([]);
  });
});
