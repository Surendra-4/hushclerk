import { createNsScanner } from '@odt/xml';
import type { PartSession } from '../core/contract';
import {
  canonicalNs,
  NS_CORE_PROPERTIES,
  NS_CUSTOM_PROPERTIES,
  NS_DOC_PROPS_VTYPES,
  NS_EXTENDED_PROPERTIES,
} from '../core/namespaces';
import { readLeaf, type LeafText } from './elements';
import { addScope } from './scopes';

const NS_DUBLIN_CORE = 'http://purl.org/dc/elements/1.1/';

/**
 * The group that the text of bound content controls forms. Word fills such a control from a
 * property or a custom XML value, so a stored value echoes the control that shows it: the two
 * change together and are reported once. A value no control shows is a match of its own.
 */
export const BOUND_TEXT = 'bound-text';

/** The core properties a person fills in, under the names Office shows for them. */
const CORE_LABELS: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map([
  [
    NS_DUBLIN_CORE,
    new Map([
      ['title', 'Title'],
      ['subject', 'Subject'],
      ['creator', 'Author'],
      ['description', 'Comments'],
    ]),
  ],
  [
    NS_CORE_PROPERTIES,
    new Map([
      ['keywords', 'Keywords'],
      ['lastModifiedBy', 'Last modified by'],
      ['category', 'Category'],
    ]),
  ],
]);

/** Of the properties the application keeps, the two that a person types. The rest are counts and names of parts. */
const TYPED_EXTENDED_PROPERTIES: ReadonlySet<string> = new Set(['Company', 'Manager']);

/** The variant types that hold text. */
const STRING_TYPES: ReadonlySet<string> = new Set(['lpwstr', 'lpstr', 'bstr']);

/** Walks docProps/core.xml: title, subject, author, keywords, comments, last modified by and category. */
export function walkCoreProperties(session: PartSession): void {
  walkProperties(session, (ns, local) => CORE_LABELS.get(ns)?.get(local));
}

/** Walks docProps/app.xml: the company and the manager. */
export function walkExtendedProperties(session: PartSession): void {
  walkProperties(session, (ns, local) =>
    canonicalNs(ns) === NS_EXTENDED_PROPERTIES && TYPED_EXTENDED_PROPERTIES.has(local) ? local : undefined,
  );
}

/** Walks docProps/custom.xml: the value of every custom property that is text. The names are not touched. */
export function walkCustomProperties(session: PartSession): void {
  const scanner = createNsScanner(session.src);
  let name: string | undefined;
  while (scanner.next()) {
    if (scanner.kind !== 'open') continue;
    if (scanner.depth === 2) {
      const custom = scanner.local === 'property' && canonicalNs(scanner.ns) === NS_CUSTOM_PROPERTIES;
      name = custom ? scanner.attr('name') : undefined;
    } else if (
      scanner.depth === 3 &&
      name !== undefined &&
      STRING_TYPES.has(scanner.local) &&
      canonicalNs(scanner.ns) === NS_DOC_PROPS_VTYPES
    ) {
      addProperty(session, name, readLeaf(scanner));
    }
  }
}

/** Opens a scope for each child of the root element that `labelOf` gives a label. */
function walkProperties(session: PartSession, labelOf: (ns: string, local: string) => string | undefined): void {
  const scanner = createNsScanner(session.src);
  while (scanner.next()) {
    if (scanner.kind !== 'open' || scanner.depth !== 2) continue;
    const label = labelOf(scanner.ns, scanner.local);
    if (label !== undefined) addProperty(session, label, readLeaf(scanner));
  }
}

/** Opens the scope of one property value, labelled the way a person would look for it. */
export function addProperty(session: PartSession, name: string, value: LeafText | undefined): void {
  if (value === undefined || value.text === '') return;
  addScope(session, { kind: 'property', label: `Document property: ${name}` }, [value], { echoes: BOUND_TEXT });
}
