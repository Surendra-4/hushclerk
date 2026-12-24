/**
 * Namespaces of the parts of a workbook. Those of the markup have two forms: Transitional, which
 * nearly every file uses, and Strict (ISO/IEC 29500), which Excel writes when asked to.
 */
export const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const STRICT_MAIN_NS = 'http://purl.oclc.org/ooxml/spreadsheetml/main';
export const DOCUMENT_RELS_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const STRICT_DOCUMENT_RELS_NS = 'http://purl.oclc.org/ooxml/officeDocument/relationships';
export const PACKAGE_RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
export const CONTENT_TYPES_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';

export const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Whether a namespace is that of spreadsheet markup, in either form. */
export function isMainNs(ns: string): boolean {
  return ns === MAIN_NS || ns === STRICT_MAIN_NS;
}
