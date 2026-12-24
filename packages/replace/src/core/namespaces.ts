/**
 * Namespace URIs of the OOXML vocabularies the walkers read, in their Transitional form.
 * Compare a scanned URI through canonicalNs() so that ISO "Strict" files match too.
 */
import type { NsScanner } from '@odt/xml';

export const NS_WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const NS_DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const NS_PRESENTATION = 'http://schemas.openxmlformats.org/presentationml/2006/main';
export const NS_SPREADSHEET = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
export const NS_CHART = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
export const NS_DIAGRAM = 'http://schemas.openxmlformats.org/drawingml/2006/diagram';
export const NS_MATH = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
export const NS_MARKUP_COMPATIBILITY = 'http://schemas.openxmlformats.org/markup-compatibility/2006';

/** The `r:` namespace of r:id attributes. Relationship type URIs start with it too. */
export const NS_OFFICE_RELATIONSHIPS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/** The `r:` namespace as ISO Strict files spell it. */
const NS_STRICT_OFFICE_RELATIONSHIPS = 'http://purl.oclc.org/ooxml/officeDocument/relationships';

/** The value of the r:id attribute on the tag a scanner is on, in a Transitional or a Strict file. */
export function relationshipId(scanner: NsScanner): string | undefined {
  return scanner.attrNs(NS_OFFICE_RELATIONSHIPS, 'id') ?? scanner.attrNs(NS_STRICT_OFFICE_RELATIONSHIPS, 'id');
}

/** The namespace of the elements inside a .rels part. */
export const NS_PACKAGE_RELATIONSHIPS = 'http://schemas.openxmlformats.org/package/2006/relationships';
export const NS_CONTENT_TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';

export const NS_CORE_PROPERTIES =
  'http://schemas.openxmlformats.org/package/2006/metadata/core-properties';
export const NS_EXTENDED_PROPERTIES =
  'http://schemas.openxmlformats.org/officeDocument/2006/extended-properties';
export const NS_CUSTOM_PROPERTIES =
  'http://schemas.openxmlformats.org/officeDocument/2006/custom-properties';
export const NS_DOC_PROPS_VTYPES =
  'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes';

const STRICT_PREFIX = 'http://purl.oclc.org/ooxml/';

/** The two names ISO Strict spells differently, beyond dropping the year. */
const STRICT_RENAMES: ReadonlyMap<string, string> = new Map([
  ['extendedProperties', 'extended-properties'],
  ['customProperties', 'custom-properties'],
]);

/**
 * Maps an ISO "Strict" namespace or relationship-type URI (http://purl.oclc.org/ooxml/…) onto its
 * Transitional twin, so callers compare against a single constant. Any other URI comes back as is.
 */
export function canonicalNs(uri: string): string {
  if (!uri.startsWith(STRICT_PREFIX)) return uri;
  // Strict "ooxml/<area>/<name…>" is Transitional "<area>/2006/<name…>".
  const segments = uri.slice(STRICT_PREFIX.length).split('/');
  if (segments.length < 2) return uri;
  const last = segments.length - 1;
  segments[last] = STRICT_RENAMES.get(segments[last]) ?? segments[last];
  segments.splice(1, 0, '2006');
  return `http://schemas.openxmlformats.org/${segments.join('/')}`;
}
