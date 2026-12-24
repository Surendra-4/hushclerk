import { XmlSyntaxError, createNsScanner, decodeXml } from '@odt/xml';
import { ZipError, openZip, type ZipArchive, type ZipEntry } from '@odt/zip';
import type { SheetData } from './api';
import { readDateStyles } from './date-styles';
import {
  DOCUMENT_RELS_NS,
  PACKAGE_RELS_NS,
  STRICT_DOCUMENT_RELS_NS,
  isMainNs,
} from './ooxml-names';
import { SheetError } from './sheet-error';
import { readSheetRows } from './sheet-rows';
import { readSharedStrings } from './string-items';

interface Relationship {
  readonly id: string;
  /** A URI that ends with what the target is: /officeDocument, /worksheet, /sharedStrings, /styles. */
  readonly type: string;
  /** Path of the target part in the archive. */
  readonly target: string;
}

interface Workbook {
  readonly date1904: boolean;
  /** The visible sheets in workbook order. */
  readonly sheets: readonly { name: string; relationshipId: string }[];
}

/** The parts of a package by name. ECMA-376 Part 2 has part names compared without regard to case. */
class Package {
  private readonly archive: ZipArchive;
  private readonly parts = new Map<string, ZipEntry>();

  constructor(archive: ZipArchive) {
    this.archive = archive;
    for (const entry of archive.entries) this.parts.set(entry.name.toLowerCase(), entry);
  }

  async text(path: string): Promise<string | undefined> {
    const entry = this.parts.get(path.toLowerCase());
    return entry === undefined ? undefined : decodeXml(await this.archive.read(entry)).text;
  }

  /** The relationships of a part, or of the package itself for ''. */
  async relationships(source: string): Promise<Relationship[]> {
    const slash = source.lastIndexOf('/') + 1;
    const xml = await this.text(`${source.slice(0, slash)}_rels/${source.slice(slash)}.rels`);
    if (xml === undefined) return [];
    const relationships: Relationship[] = [];
    const scanner = createNsScanner(xml);
    while (scanner.next()) {
      if (scanner.kind !== 'open' && scanner.kind !== 'empty') continue;
      if (scanner.local !== 'Relationship' || scanner.ns !== PACKAGE_RELS_NS) continue;
      if (scanner.attr('TargetMode') === 'External') continue;
      relationships.push({
        id: scanner.attr('Id') ?? '',
        type: scanner.attr('Type') ?? '',
        target: resolveTarget(source, scanner.attr('Target') ?? ''),
      });
    }
    return relationships;
  }
}

/** A relationship target is relative to the part that owns the relationship unless it starts with "/". */
function resolveTarget(source: string, target: string): string {
  const segments = target.startsWith('/') ? [] : source.split('/').slice(0, -1);
  for (const segment of target.split('/')) {
    if (segment === '..') segments.pop();
    else if (segment !== '' && segment !== '.') segments.push(segment);
  }
  return segments.join('/');
}

function notAWorkbook(): SheetError {
  return new SheetError('unsupported-format', 'The file is not an Excel workbook (.xlsx or .xlsm)');
}

function readWorkbookPart(xml: string): Workbook {
  const sheets: { name: string; relationshipId: string }[] = [];
  let date1904 = false;
  const scanner = createNsScanner(xml);
  while (scanner.next()) {
    if (scanner.kind !== 'open' && scanner.kind !== 'empty') continue;
    const main = isMainNs(scanner.ns);
    if (scanner.depth === 1 && !(main && scanner.local === 'workbook')) throw notAWorkbook();
    if (!main) continue;
    if (scanner.local === 'workbookPr') {
      const flag = scanner.attr('date1904');
      date1904 = flag === '1' || flag === 'true';
    } else if (scanner.local === 'sheet' && (scanner.attr('state') ?? 'visible') === 'visible') {
      sheets.push({
        name: scanner.attr('name') ?? '',
        relationshipId:
          scanner.attrNs(DOCUMENT_RELS_NS, 'id') ?? scanner.attrNs(STRICT_DOCUMENT_RELS_NS, 'id') ?? '',
      });
    }
  }
  return { date1904, sheets };
}

async function readWorkbook(archive: ZipArchive): Promise<SheetData[]> {
  const parts = new Package(archive);
  const workbookPath = (await parts.relationships('')).find((relationship) =>
    relationship.type.endsWith('/officeDocument'),
  )?.target;
  // A binary workbook (.xlsb) is a package too, with parts that are not XML.
  if (workbookPath === undefined || workbookPath.toLowerCase().endsWith('.bin')) throw notAWorkbook();
  const workbookXml = await parts.text(workbookPath);
  if (workbookXml === undefined) throw notAWorkbook();
  const workbook = readWorkbookPart(workbookXml);

  const relationships = await parts.relationships(workbookPath);
  const partOfType = async (type: string): Promise<string | undefined> => {
    const relationship = relationships.find((candidate) => candidate.type.endsWith(type));
    return relationship === undefined ? undefined : parts.text(relationship.target);
  };
  const stringsXml = await partOfType('/sharedStrings');
  const stylesXml = await partOfType('/styles');
  const context = {
    sharedStrings: stringsXml === undefined ? [] : readSharedStrings(stringsXml),
    dateStyles: stylesXml === undefined ? [] : readDateStyles(stylesXml),
    date1904: workbook.date1904,
  };

  const sheets: SheetData[] = [];
  for (const sheet of workbook.sheets) {
    const relationship = relationships.find((candidate) => candidate.id === sheet.relationshipId);
    // Chart sheets and macro sheets have no grid of cells to read.
    if (relationship !== undefined && !relationship.type.endsWith('/worksheet')) continue;
    const xml = relationship === undefined ? undefined : await parts.text(relationship.target);
    if (xml === undefined) throw new SheetError('corrupt', `The workbook has no data for sheet "${sheet.name}"`);
    sheets.push({ name: sheet.name, rows: readSheetRows(xml, context) });
  }
  return sheets;
}

/**
 * Reads the visible worksheets of an .xlsx or .xlsm workbook, in workbook order. Throws SheetError
 * `unsupported-format` for an archive that is not a workbook, `corrupt` for a damaged one.
 */
export async function readXlsx(file: Blob): Promise<SheetData[]> {
  try {
    return await readWorkbook(await openZip(file));
  } catch (error) {
    if (error instanceof ZipError || error instanceof XmlSyntaxError) {
      throw new SheetError('corrupt', `The workbook is damaged: ${error.message}`, { cause: error });
    }
    throw error;
  }
}
