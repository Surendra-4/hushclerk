import { escapeAttr } from '@odt/xml';
import {
  CONTENT_TYPES_NS,
  DOCUMENT_RELS_NS,
  MAIN_NS,
  PACKAGE_RELS_NS,
  XML_DECLARATION,
} from './ooxml-names';

export const CONTENT_TYPES_PATH = '[Content_Types].xml';
export const PACKAGE_RELS_PATH = '_rels/.rels';
export const WORKBOOK_PATH = 'xl/workbook.xml';
export const WORKBOOK_RELS_PATH = 'xl/_rels/workbook.xml.rels';
export const STYLES_PATH = 'xl/styles.xml';

const SPREADSHEET_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

export const PACKAGE_RELS_XML =
  `${XML_DECLARATION}<Relationships xmlns="${PACKAGE_RELS_NS}">` +
  `<Relationship Id="rId1" Type="${DOCUMENT_RELS_NS}/officeDocument" Target="${WORKBOOK_PATH}"/>` +
  '</Relationships>';

/** The part for the sheet at a zero-based position in the workbook, as the workbook part refers to it. */
function sheetTarget(index: number): string {
  return `worksheets/sheet${index + 1}.xml`;
}

/** Path in the package of the part for the sheet at a zero-based position in the workbook. */
export function sheetPath(index: number): string {
  return `xl/${sheetTarget(index)}`;
}

export function contentTypesXml(sheetCount: number): string {
  let sheets = '';
  for (let index = 0; index < sheetCount; index++) {
    sheets += `<Override PartName="/${sheetPath(index)}" ContentType="${SPREADSHEET_TYPE}.worksheet+xml"/>`;
  }
  return (
    `${XML_DECLARATION}<Types xmlns="${CONTENT_TYPES_NS}">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    `<Override PartName="/${WORKBOOK_PATH}" ContentType="${SPREADSHEET_TYPE}.sheet.main+xml"/>` +
    `<Override PartName="/${STYLES_PATH}" ContentType="${SPREADSHEET_TYPE}.styles+xml"/>` +
    `${sheets}</Types>`
  );
}

/** The workbook part: sheet names in order, each tied to its part by the relationship of the same number. */
export function workbookXml(sheetNames: readonly string[]): string {
  let sheets = '';
  sheetNames.forEach((name, index) => {
    sheets += `<sheet name="${escapeAttr(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`;
  });
  return (
    `${XML_DECLARATION}<workbook xmlns="${MAIN_NS}" xmlns:r="${DOCUMENT_RELS_NS}">` +
    `<bookViews><workbookView/></bookViews><sheets>${sheets}</sheets></workbook>`
  );
}

export function workbookRelsXml(sheetCount: number): string {
  let relationships = '';
  for (let index = 0; index < sheetCount; index++) {
    relationships +=
      `<Relationship Id="rId${index + 1}" Type="${DOCUMENT_RELS_NS}/worksheet" ` +
      `Target="${sheetTarget(index)}"/>`;
  }
  return (
    `${XML_DECLARATION}<Relationships xmlns="${PACKAGE_RELS_NS}">${relationships}` +
    `<Relationship Id="rId${sheetCount + 1}" Type="${DOCUMENT_RELS_NS}/styles" Target="styles.xml"/>` +
    '</Relationships>'
  );
}
