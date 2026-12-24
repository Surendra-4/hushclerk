import { createZip, openZip, type ZipInput } from '@odt/zip';
import type { WriteXlsx } from './api';
import { XLSX_MIME_TYPE } from './ooxml-names';
import {
  CONTENT_TYPES_PATH,
  PACKAGE_RELS_PATH,
  PACKAGE_RELS_XML,
  STYLES_PATH,
  WORKBOOK_PATH,
  WORKBOOK_RELS_PATH,
  contentTypesXml,
  sheetPath,
  workbookRelsXml,
  workbookXml,
} from './package-parts';
import { SheetError } from './sheet-error';
import { SheetNames } from './sheet-names';
import { SheetPart } from './sheet-part';
import { STYLES_XML } from './styles-xml';

const encoder = new TextEncoder();

function xmlPart(name: string, xml: string): ZipInput {
  return { name, data: encoder.encode(xml), compress: true };
}

/**
 * Writes an .xlsx workbook: one sheet per input, each with a bold, frozen header row, fitted
 * column widths, and numbers, booleans and dates as Excel values. Rows are read once, in order,
 * and each sheet is compressed before the next one is read. Sheet names are made legal and
 * unique; rows beyond Excel's 1,048,576 continue on a following sheet named "Name (2)".
 *
 * Rejects with SheetError `no-sheets` or `too-many-columns`, or with whatever a row source throws.
 */
export const writeXlsx: WriteXlsx = async (sheets) => {
  if (sheets.length === 0) throw new SheetError('no-sheets', 'A workbook needs at least one sheet');

  const names = new SheetNames();
  // Every sheet is named before any continuation is, so a continuation never takes a name that was asked for.
  const planned = sheets.map((sheet) => ({ sheet, name: names.claim(sheet.name) }));
  const written: string[] = [];
  const finished = (part: SheetPart, name: string): ZipInput => {
    written.push(name);
    return { name: sheetPath(written.length - 1), data: part.finish(), compress: true };
  };

  async function* parts(): AsyncGenerator<ZipInput> {
    // The parts that list the sheets can only be written once every row has been read, yet they
    // belong at the front: programs that tell file types apart by content (libmagic, and so
    // upload forms) take a package for a workbook only when it starts with the content types,
    // the relationships and a part under xl/. So they go in sheetless now and are replaced below.
    yield xmlPart(CONTENT_TYPES_PATH, contentTypesXml(0));
    yield xmlPart(PACKAGE_RELS_PATH, PACKAGE_RELS_XML);
    yield xmlPart(WORKBOOK_PATH, workbookXml([]));
    yield xmlPart(WORKBOOK_RELS_PATH, workbookRelsXml(0));
    yield xmlPart(STYLES_PATH, STYLES_XML);

    for (const { sheet, name } of planned) {
      let sheetName = name;
      let part = new SheetPart(sheet.columns, written.length === 0);
      for await (const row of sheet.rows) {
        if (part.isFull) {
          yield finished(part, sheetName);
          sheetName = names.claim(name);
          part = new SheetPart(sheet.columns, false);
        }
        part.add(row);
      }
      yield finished(part, sheetName);
    }
  }

  const draft = await openZip(await createZip(parts()));
  const workbook = await draft.rewrite(
    new Map([
      [CONTENT_TYPES_PATH, encoder.encode(contentTypesXml(written.length))],
      [WORKBOOK_PATH, encoder.encode(workbookXml(written))],
      [WORKBOOK_RELS_PATH, encoder.encode(workbookRelsXml(written.length))],
    ]),
  );
  return new Blob([workbook], { type: XLSX_MIME_TYPE });
};
