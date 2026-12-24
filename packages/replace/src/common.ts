import { walkCustomXml } from './common/custom-xml';
import { walkLinkTargets } from './common/link-targets';
import { walkCoreProperties, walkCustomProperties, walkExtendedProperties } from './common/properties';
import type { FormatPlanner, PackageReader, PartJob } from './core/contract';
import { NS_OFFICE_RELATIONSHIPS } from './core/namespaces';

const RELATIONSHIPS = 'application/vnd.openxmlformats-package.relationships+xml';

/** The property parts by content type, in the order their matches are reported. */
const PROPERTY_PARTS: readonly (readonly [string, PartJob['run']])[] = [
  ['application/vnd.openxmlformats-package.core-properties+xml', walkCoreProperties],
  ['application/vnd.openxmlformats-officedocument.extended-properties+xml', walkExtendedProperties],
  ['application/vnd.openxmlformats-officedocument.custom-properties+xml', walkCustomProperties],
];

const MAIN_DOCUMENT = `${NS_OFFICE_RELATIONSHIPS}/officeDocument`;
const CUSTOM_XML = `${NS_OFFICE_RELATIONSHIPS}/customXml`;

/**
 * Plans the parts that Word, PowerPoint and Excel files share. With `documentProperties`: the
 * properties a person fills in, and the custom XML data items that fields in the document are
 * filled from. With `linkTargets`: the addresses of external hyperlinks, which every format keeps
 * in its relationships parts.
 *
 * These jobs run after the format's own, which matters for the stored values: one that a bound
 * content control shows echoes the control's text (see BOUND_TEXT) and changes with it.
 */
export const commonPlanner: FormatPlanner = async (pkg, options) => {
  const jobs: PartJob[] = [];
  if (options.documentProperties) {
    for (const [type, run] of PROPERTY_PARTS) {
      for (const part of pkg.parts) {
        if (pkg.contentType(part) === type) jobs.push({ part, run });
      }
    }
    for (const part of await customXmlItems(pkg)) jobs.push({ part, run: walkCustomXml });
  }
  if (options.linkTargets) {
    for (const part of pkg.parts) {
      if (pkg.contentType(part) === RELATIONSHIPS) jobs.push({ part, run: walkLinkTargets });
    }
  }
  return { jobs, issues: [] };
};

/** The data items the main document part relates to, each once. Their property parts (itemProps) hold no data. */
async function customXmlItems(pkg: PackageReader): Promise<string[]> {
  const main = (await pkg.relationships('')).find((rel) => rel.type === MAIN_DOCUMENT && !rel.external);
  if (main === undefined) return [];
  const items = new Set<string>();
  for (const rel of await pkg.relationships(main.target)) {
    if (rel.type === CUSTOM_XML && !rel.external && pkg.parts.includes(rel.target)) items.add(rel.target);
  }
  return [...items];
}
