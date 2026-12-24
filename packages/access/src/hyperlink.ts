/**
 * A hyperlink field stores "text shown#address#place in the document#screen tip". This gives the
 * part a reader wants: the address, with the place appended as a fragment, and the shown text in
 * front when it says something the address does not.
 */
export function hyperlinkText(stored: string): string {
  if (!stored.includes('#')) return stored;
  const [shown = '', address = '', place = ''] = stored.split('#');
  const target = place === '' ? address : `${address}#${place}`;
  if (shown === '' || shown === target) return target;
  return target === '' ? shown : `${shown} (${target})`;
}
