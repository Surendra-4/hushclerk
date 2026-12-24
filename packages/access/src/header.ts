import { AccessError } from './access-error';
import {
  CODE_PAGE_OFFSET,
  ENCODING_KEY_OFFSET,
  FIRST_ACCDB_VERSION,
  HEADER_MASK_START,
  PASSWORD_OFFSET,
  formatOfVersion,
  type JetFormat,
} from './jet-format';
import { rc4 } from './rc4';
import { DEFAULT_CODE_PAGE, codePageText, isKnownCodePage, jet4Text } from './text';

const ENGINE_NAME_OFFSET = 4;
const VERSION_OFFSET = 0x14;
const JET_ENGINE = 'Standard Jet DB';
const ACE_ENGINE = 'Standard ACE DB';
/** Microsoft Money files are Jet 4 databases under another name, with their own encryption. */
const MONEY_ENGINE = 'MSISAM Database';
/** Every Jet and ACE file masks its header with RC4 under this key. */
const HEADER_KEY = Uint8Array.of(0xc7, 0xda, 0x39, 0x6b);
/** An .accdb keeps its encryption settings here in page 0: a 16-bit length, then that many bytes. */
const ENCRYPTION_INFO_OFFSET = 0x299;

export interface DatabaseHeader {
  format: JetFormat;
  /** The format in words, for people. */
  label: string;
  accdb: boolean;
  /** Windows code page the header names for text; meaningful for Access 97 files only. */
  codePage: number;
  /** Keys the encoding of every page after the first. All zero when pages are stored as they are. */
  encodingKey: Uint8Array;
  /**
   * The database password of an .mdb, which is kept in the header rather than used to encrypt
   * anything: Access simply refuses to open the file without it.
   */
  password: string | undefined;
  /** The encryption settings of an encrypted .accdb. */
  encryptionInfo: Uint8Array | undefined;
}

function engineName(page: Uint8Array): string {
  return String.fromCharCode(...page.subarray(ENGINE_NAME_OFFSET, ENGINE_NAME_OFFSET + JET_ENGINE.length));
}

/**
 * Reads the header from the start of the file and removes its mask in place. `page` is the
 * first page, or as much of it as the file has. Throws AccessError 'not-access',
 * 'unsupported-version' or 'damaged'.
 */
export function readHeader(page: Uint8Array): DatabaseHeader {
  const engine = page.length < VERSION_OFFSET + 1 ? '' : engineName(page);
  if (engine === MONEY_ENGINE) {
    throw new AccessError('not-access', 'This is a Microsoft Money file, not an Access database.');
  }
  if (page[0] !== 0 || (engine !== JET_ENGINE && engine !== ACE_ENGINE)) {
    throw new AccessError('not-access', 'This file is not an Access database (.mdb or .accdb).');
  }
  const version = page[VERSION_OFFSET];
  const known = formatOfVersion(version);
  if (known === undefined) {
    throw new AccessError(
      'unsupported-version',
      `This database was saved in a newer Access format (version code ${version}) than this tool reads.`,
    );
  }
  const { format, label } = known;
  if (page.length < format.pageSize) {
    throw new AccessError('damaged', 'The database is damaged: the file ends inside its first page.');
  }

  rc4(HEADER_KEY, page, HEADER_MASK_START, HEADER_MASK_START + format.header.maskedLength);
  const view = new DataView(page.buffer, page.byteOffset, page.byteLength);
  const accdb = version >= FIRST_ACCDB_VERSION;
  const encodingKey = page.slice(ENCODING_KEY_OFFSET, ENCODING_KEY_OFFSET + 4);
  const recordedCodePage = view.getUint16(CODE_PAGE_OFFSET, true);
  const codePage = isKnownCodePage(recordedCodePage) ? recordedCodePage : DEFAULT_CODE_PAGE;

  let encryptionInfo: Uint8Array | undefined;
  if (accdb && encodingKey.some((byte) => byte !== 0)) {
    const length = view.getUint16(ENCRYPTION_INFO_OFFSET, true);
    encryptionInfo = page.slice(ENCRYPTION_INFO_OFFSET + 2, ENCRYPTION_INFO_OFFSET + 2 + length);
  }

  return {
    format,
    label,
    accdb,
    codePage,
    encodingKey,
    // In an .accdb the same bytes hold key material, not a password.
    password: accdb ? undefined : storedPassword(page, view, format, codePage),
    encryptionInfo,
  };
}

function storedPassword(page: Uint8Array, view: DataView, format: JetFormat, codePage: number): string | undefined {
  const { passwordLength, creationDate } = format.header;
  const field = page.slice(PASSWORD_OFFSET, PASSWORD_OFFSET + passwordLength);
  if (creationDate !== undefined) {
    // Access 2000 and later also mask the password with the whole days of the creation date.
    const mask = new Uint8Array(4);
    new DataView(mask.buffer).setInt32(0, Math.trunc(view.getFloat64(creationDate, true)), true);
    for (let at = 0; at < field.length; at++) field[at] ^= mask[at % 4];
  }
  if (field.every((byte) => byte === 0)) return undefined;
  const text = format.codePageText
    ? codePageText(codePage)(field, 0, field.length)
    : jet4Text(field, 0, field.length);
  const end = text.indexOf('\0');
  return end < 0 ? text : text.slice(0, end);
}
