import type { ReadSpreadsheet } from './api';
import { readDelimited } from './read-delimited';
import { readXlsx } from './read-xlsx';
import { SheetError } from './sheet-error';

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04];
/** OLE compound file: the container of legacy .xls workbooks and of password-protected .xlsx ones. */
const COMPOUND_FILE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

const SCAN_CHUNK = 1 << 22;

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

/**
 * Whether a compound file holds an encrypted workbook: Office stores one in a stream named
 * "EncryptedPackage" ([MS-OFFCRYPTO]). Stream names are UTF-16LE and may sit in any sector, so
 * the whole file is searched, a chunk at a time.
 */
async function holdsEncryptedPackage(file: Blob): Promise<boolean> {
  const name = 'EncryptedPackage';
  const decoder = new TextDecoder('utf-16le');
  for (let at = 0; at < file.size; at += SCAN_CHUNK) {
    // Chunks overlap by the length of the name, so one that straddles a boundary is still found.
    const chunk = await file.slice(at, at + SCAN_CHUNK + name.length * 2).arrayBuffer();
    if (decoder.decode(chunk).includes(name)) return true;
  }
  return false;
}

/** The name a file's only sheet goes by: the file name without folder and extension. */
function sheetName(fileName: string): string {
  const name = fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');
  return name === '' ? 'Sheet1' : name;
}

/**
 * Reads a spreadsheet into rows of text. What the file is comes from its content, not its name:
 * a ZIP archive is read as an .xlsx or .xlsm workbook (visible worksheets, in workbook order),
 * anything else as delimited text, one sheet named after the file.
 *
 * Cells read as a person sees them: numbers without float noise, dates as YYYY-MM-DD with
 * HH:MM:SS when they have a time of day, booleans as TRUE or FALSE, formulas by their last
 * value. `rows[r][c]` is row r+1, column c+1 of the sheet; rows are ragged, ending at their last
 * value.
 *
 * Rejects with SheetError: `encrypted` for a password-protected workbook, `unsupported-format`
 * for a legacy .xls, a binary .xlsb or anything that is not a spreadsheet, `corrupt` for a
 * damaged workbook.
 */
export const readSpreadsheet: ReadSpreadsheet = async (file, fileName) => {
  const head = new Uint8Array(await file.slice(0, COMPOUND_FILE_SIGNATURE.length).arrayBuffer());
  if (startsWith(head, ZIP_SIGNATURE)) return readXlsx(file);
  if (startsWith(head, COMPOUND_FILE_SIGNATURE)) {
    throw (await holdsEncryptedPackage(file))
      ? new SheetError('encrypted', 'The workbook is protected with a password')
      : new SheetError('unsupported-format', 'Legacy .xls workbooks are not supported: save the file as .xlsx');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return [{ name: sheetName(fileName), rows: readDelimited(bytes) }];
};
