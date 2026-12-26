import { beforeAll, describe, expect, it } from 'vitest';
import type { Rule } from '../../src/types';
import { apply, RENAME, rule, variant, withoutCalcPr, withoutRecalculation } from './helpers';
import { oraclesInstalled, readWithOracles, type Reading, type SheetReading } from './oracle';

/**
 * Output file name, the fixture it is made from, the rules applied to it, and for some a change
 * made to the fixture's workbook part first.
 */
const OUTPUTS: readonly [name: string, fixture: string, rules: Rule[], workbook?: (xml: string) => string][] = [
  ['strings.xlsx', 'excel/strings.xlsx', [RENAME]],
  ['inline.xlsx', 'excel/inline.xlsx', [RENAME]],
  ['headers.xlsx', 'excel/headers.xlsx', [rule('Acme Pvt Ltd', 'Nova & Co')]],
  ['headers-digits.xlsx', 'excel/headers.xlsx', [rule('Acme Pvt Ltd', '3M India')]],
  ['table.xlsx', 'excel/table.xlsx', [RENAME]],
  ['table-inline.xlsx', 'excel/table-inline.xlsx', [RENAME]],
  ['notes.xlsx', 'excel/notes.xlsx', [RENAME]],
  ['drawing.xlsx', 'excel/drawing.xlsx', [RENAME]],
  ['chartsheet.xlsx', 'excel/chartsheet.xlsx', [RENAME]],
  ['plain.xlsx', 'excel/plain.xlsx', [RENAME]],
  ['prefixed.xlsx', 'excel/prefixed.xlsx', [RENAME]],
  ['strict.xlsx', 'excel/strict.xlsx', [RENAME]],
  // The request to recalculate, added to a calcPr without it and put into a workbook without a calcPr.
  ['asked-plain.xlsx', 'excel/plain.xlsx', [RENAME], withoutRecalculation],
  ['asked-prefixed.xlsx', 'excel/prefixed.xlsx', [RENAME], withoutRecalculation],
  ['asked-strict.xlsx', 'excel/strict.xlsx', [RENAME], withoutRecalculation],
  ['given-plain.xlsx', 'excel/plain.xlsx', [RENAME], withoutCalcPr],
  ['given-prefixed.xlsx', 'excel/prefixed.xlsx', [RENAME], withoutCalcPr],
  ['given-strict.xlsx', 'excel/strict.xlsx', [RENAME], withoutCalcPr],
];

/**
 * The engine's own tests compare XML. These ask programs that share no code with it: xmllint for
 * well-formedness, openpyxl for what a spreadsheet library loads, and LibreOffice for what a
 * spreadsheet application shows (one CSV per sheet) and prints (the text of a PDF).
 */
describe.skipIf(!oraclesInstalled)('rewritten workbooks, read by other programs', () => {
  let readings: Record<string, Reading>;

  beforeAll(async () => {
    const outputs = new Map<string, Blob>();
    for (const [name, fixture, rules, workbook] of OUTPUTS) {
      const source = workbook === undefined ? fixture : await variant(fixture, { 'xl/workbook.xml': workbook });
      outputs.set(name, (await apply(source, rules)).output);
    }
    readings = await readWithOracles('excel', outputs);
  }, 300_000);

  function sheets(file: string): Record<string, SheetReading> {
    const { model } = readings[file];
    expect(model.error, file).toBeUndefined();
    return model.sheets ?? {};
  }

  function csv(file: string, sheet: string): string {
    return (readings[file].csv[sheet] ?? '').replaceAll('\r', '');
  }

  /** The text of the PDF, with every run of white space as one space: layout is not what is tested. */
  function printed(file: string): string {
    return (readings[file].pdf?.text ?? '').replace(/\s+/g, ' ');
  }

  it('every part of every workbook is well-formed', () => {
    expect(Object.keys(readings)).toEqual(OUTPUTS.map(([name]) => name));
    for (const [name, reading] of Object.entries(readings)) expect(reading.rejected, name).toEqual([]);
  });

  it('shared strings: openpyxl loads the new text', () => {
    const { Summary, Data } = sheets('strings.xlsx');
    expect(Summary.cells).toMatchObject({
      A1: 'Nova Technologies',
      A2: 'Supplier: Nova Technologies (India)',
      A3: 'Nova Technologies annual report',
      A4: 'Prepared by Nova Technologies',
      A5: '  Nova Technologies  ',
      A6: 'R&D <Nova Technologies> & Sons',
      A7: 'Nova Technologies\nHead office',
      A8: 'Tel: 022-5550-0100',
      B1: 'Client: Nova Technologies',
      B40: 'Client: Nova Technologies',
      C1: 42,
      C2: '=A1&" (parent)"',
    });
    expect(Data.cells).toEqual({
      A1: 'Nova Technologies',
      A2: 'Other Co',
      // openpyxl does not resolve _xHHHH_ codes, other than the escaped underscore.
      A3: 'Nova Technologies_x000D_\nRegistered office',
      A4: 'Code_x0041_ for Nova Technologies',
      A5: '東京支店 Nova Technologies',
      A6: 'Nova Technologies 東京支店',
      // A formatted string with phonetic guides is reported, not changed.
      A7: 'Acme Pvt Ltd 大阪',
    });
  });

  it('shared strings: LibreOffice shows the new text in every cell but the result of a formula', () => {
    expect(csv('strings.xlsx', 'Summary').split('\n').slice(0, 9)).toEqual([
      'Nova Technologies,Client: Nova Technologies,42',
      // C2 holds the result of a formula, which is left for the spreadsheet to work out again.
      'Supplier: Nova Technologies (India),Client: Nova Technologies,Acme Pvt Ltd (parent)',
      // C3 is another result, of a formula that compares A1 with the old name: the formula is reported too.
      'Nova Technologies annual report,Client: Nova Technologies,ours',
      'Prepared by Nova Technologies,Client: Nova Technologies,',
      '  Nova Technologies  ,Client: Nova Technologies,',
      'R&D <Nova Technologies> & Sons,Client: Nova Technologies,',
      '"Nova Technologies',
      'Head office",Client: Nova Technologies,',
      'Tel: 022-5550-0100,Client: Nova Technologies,',
    ]);
    expect(csv('strings.xlsx', 'Summary').match(/Acme/g)).toHaveLength(1);
    expect(csv('strings.xlsx', 'Data')).toBe(
      'Nova Technologies\nOther Co\n"Nova Technologies\nRegistered office"\n' +
        'Code_x0041_ for Nova Technologies\n東京支店 Nova Technologies\nNova Technologies 東京支店\nAcme Pvt Ltd 大阪\n',
    );
  });

  it('inline strings: both programs read the new text at the right cells', () => {
    expect(sheets('inline.xlsx').Sheet1.cells).toEqual({
      A1: 'Nova Technologies',
      B1: 'Nova Technologies invoice',
      A2: 'Paid by Nova Technologies',
      B2: 'second',
      C5: 'R&D at Nova Technologies <Pune>',
      D5: ' Nova Technologies ',
      B7: '=A1&"!"',
      C7: 7,
      D7: true,
      E7: '#N/A',
      F7: '',
    });
    expect(csv('inline.xlsx', 'Sheet1')).toBe(
      'Nova Technologies,Nova Technologies invoice,,,\n' +
        'Paid by Nova Technologies,second,,,\n,,,,\n,,,,\n' +
        ',,R&D at Nova Technologies <Pune>, Nova Technologies ,\n,,,,\n' +
        ',Acme Pvt Ltd!,7,TRUE,#N/A\n',
    );
  });

  it('page headers: LibreOffice prints the new text between the fields, with a single ampersand', () => {
    const pages = printed('headers.xlsx');
    for (const text of [
      'Nova & Co Summary',
      'Nova & Co (first page)',
      'Nova & Co 2026',
      'Nova & Co internal',
      // The phrase with formatting codes inside it, and the header stored as CDATA, stay.
      'Acme Pvt Ltd R&D by Nova & Co headers.xlsx',
      'Acme Pvt Ltd archive',
    ]) {
      expect(pages).toContain(text);
    }
    // How many pages there are is up to the fonts of the machine.
    expect(pages).toMatch(/Page 3 of \d/);
    expect(pages.match(/Acme/g)).toHaveLength(2);
  });

  it('page headers: new text that starts with a digit is not swallowed by the font size before it', () => {
    const pages = printed('headers-digits.xlsx');
    for (const text of ['3M India Summary', '3M India (first page)', '3M India 2026', '3M India internal', 'R&D by 3M India']) {
      expect(pages).toContain(text);
    }
    // The odd header: "3M India" at font size 12, then the date and the page number.
    expect(pages).toMatch(/3M India \S+ Page 3 of \d/);
  });

  it('tables: the header cells still carry the column names of the table', () => {
    for (const file of ['table.xlsx', 'table-inline.xlsx']) {
      const { Data, Costs } = sheets(file);
      expect(Data.tables.Sales, file).toEqual({ ref: 'A1:C4', columns: ['Acme Pvt Ltd revenue', 'Region', 'Acme Pvt Ltd'] });
      expect([Data.cells.A1, Data.cells.B1, Data.cells.C1], file).toEqual(Data.tables.Sales.columns);
      expect(Data.cells, file).toMatchObject({ C3: 'Nova Technologies India', E2: 'Report for Nova Technologies' });
      expect(Costs.tables.Costs, file).toEqual({ ref: 'A1:B4', columns: ['Item', 'Amount'] });
      expect(Costs.cells, file).toMatchObject({ A2: 'Nova Technologies licence', A4: 'Acme Pvt Ltd total' });
      expect(csv(file, 'Costs'), file).toBe(
        'Item,Amount,,Costs of Nova Technologies\nNova Technologies licence,5,,\nTravel,7,,\nAcme Pvt Ltd total,12,,\n',
      );
    }
    // With shared strings, the cells that share a header's text stay too (C2, E1).
    expect(csv('table.xlsx', 'Data')).toBe(
      'Acme Pvt Ltd revenue,Region,Acme Pvt Ltd,,Acme Pvt Ltd revenue\n' +
        '10,North,Acme Pvt Ltd,,Report for Nova Technologies\n20,South,Nova Technologies India,,\n30,West,Other Co,,\n',
    );
    expect(csv('table-inline.xlsx', 'Data')).toBe(
      'Acme Pvt Ltd revenue,Region,Acme Pvt Ltd,,Nova Technologies revenue\n' +
        '10,North,Nova Technologies,,Report for Nova Technologies\n20,South,Nova Technologies India,,\n30,West,Other Co,,\n',
    );
  });

  it('notes: openpyxl loads the new text', () => {
    expect(sheets('notes.xlsx').Summary.notes).toMatchObject({
      C3: 'Check with Nova Technologies',
      E5: 'Nova Technologies to confirm',
      B7: 'Asha:\nNova Technologies pays in 30 days',
    });
    expect(sheets('notes.xlsx').Summary.notes.D4).toContain('Has Nova Technologies signed?');
    expect(readings['notes.xlsx'].pdf).not.toBeNull();
  });

  it('text box and chart: LibreOffice draws the new text and nothing of the old', () => {
    expect(sheets('drawing.xlsx').Sales.cells).toMatchObject({
      B1: 'Nova Technologies revenue',
      A2: 'Nova Technologies North',
      A3: 'Nova Technologies South',
    });
    expect(csv('drawing.xlsx', 'Sales')).toBe(
      'Office,Nova Technologies revenue\nNova Technologies North,10\nNova Technologies South,20\nPartner offices,30\n',
    );
    const pages = printed('drawing.xlsx');
    for (const text of ['Prepared for Nova Technologies', 'Nova Technologies board copy', 'Nova Technologies sales']) {
      expect(pages).toContain(text);
    }
    expect(pages).not.toContain('Acme');
  });

  it('chart sheet: LibreOffice opens it and prints its new page header', () => {
    expect(printed('chartsheet.xlsx')).toContain('Nova Technologies charts');
    expect(csv('chartsheet.xlsx', 'Data')).toBe('Region,Revenue\nNova Technologies North,10\nSouth,20\n');
  });

  it('prefixed and Strict workbooks open like the plain one', () => {
    // openpyxl does not read the Strict namespaces at all, so LibreOffice speaks for all three.
    for (const file of ['plain.xlsx', 'prefixed.xlsx', 'strict.xlsx']) {
      expect(csv(file, 'Summary'), file).toBe(
        'Nova Technologies,Inline Nova Technologies,\nNova Technologies annual report,,\n' +
          'Client: Nova Technologies,Client: Nova Technologies,Client: Nova Technologies\n',
      );
      expect(csv(file, 'Data'), file).toBe('Acme Pvt Ltd revenue,Region\n10,Nova Technologies North\n20,South\n');
      const pages = printed(file);
      for (const text of ['Nova Technologies Page 1', 'R&D by Nova Technologies', 'Prepared for Nova Technologies']) {
        expect(pages, file).toContain(text);
      }
    }
    for (const file of ['plain.xlsx', 'prefixed.xlsx']) {
      const { Summary, Data } = sheets(file);
      expect(Summary.cells, file).toEqual({
        A1: 'Nova Technologies',
        B1: 'Inline Nova Technologies',
        A2: 'Nova Technologies annual report',
        A3: 'Client: Nova Technologies',
        B3: 'Client: Nova Technologies',
        C3: 'Client: Nova Technologies',
      });
      expect(Data.tables.Sales.columns, file).toEqual(['Acme Pvt Ltd revenue', 'Region']);
    }
  });

  it('recalculation on opening: a workbook opens the same once it asks for it', () => {
    for (const flavour of ['plain', 'prefixed', 'strict']) {
      // "asked": the request was added to the calcPr; "given": the workbook had no calcPr and got one.
      for (const file of [`asked-${flavour}.xlsx`, `given-${flavour}.xlsx`]) {
        expect(csv(file, 'Summary'), file).toBe(csv(`${flavour}.xlsx`, 'Summary'));
        expect(csv(file, 'Data'), file).toBe(csv(`${flavour}.xlsx`, 'Data'));
        expect(printed(file), file).toContain('Prepared for Nova Technologies');
        // openpyxl loads the plain and the prefixed workbook, and finds the cells as before.
        if (flavour !== 'strict') expect(sheets(file).Summary.cells.A1, file).toBe('Nova Technologies');
      }
    }
  });
});
