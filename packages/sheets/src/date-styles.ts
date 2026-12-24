import { createNsScanner } from '@odt/xml';
import { isBuiltInDateFormat, isDateFormat } from './number-formats';
import { isMainNs } from './ooxml-names';

/**
 * For each cell format of a styles part, in the order a cell's `s` attribute counts them,
 * whether it shows numbers as dates. Only `cellXfs` holds cell formats; `cellStyleXfs` and `dxfs`
 * use the same element names for other things.
 */
export function readDateStyles(xml: string): boolean[] {
  const customCodes = new Map<string, string>();
  const formatIds: string[] = [];
  const scanner = createNsScanner(xml);
  let section = '';
  while (scanner.next()) {
    if (scanner.kind !== 'open' && scanner.kind !== 'empty') continue;
    if (scanner.depth === 2) {
      section = isMainNs(scanner.ns) ? scanner.local : '';
    } else if (scanner.depth !== 3 || !isMainNs(scanner.ns)) {
      continue;
    } else if (section === 'numFmts' && scanner.local === 'numFmt') {
      customCodes.set(scanner.attr('numFmtId') ?? '', scanner.attr('formatCode') ?? '');
    } else if (section === 'cellXfs' && scanner.local === 'xf') {
      formatIds.push(scanner.attr('numFmtId') ?? '0');
    }
  }
  return formatIds.map((id) => {
    const code = customCodes.get(id);
    return code === undefined ? isBuiltInDateFormat(Number(id)) : isDateFormat(code);
  });
}
