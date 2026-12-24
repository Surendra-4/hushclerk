/** Hand-written PDFs, for syntax that no producer on the test server writes. One character is one byte. */

export interface HandmadeObject {
  number: number;
  generation?: number;
  /** What stands between `obj` and `endobj`. */
  body: string;
}

const HEADER = '%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n';

export const toBytes = (text: string): Uint8Array => Uint8Array.from(text, (char) => char.charCodeAt(0));

export const stream = (entries: string, data: string): string =>
  `<< ${entries} /Length ${data.length} >>\nstream\n${data}\nendstream`;

/** A one-page document whose page shows `text`; the caller adds or replaces objects from number 6 up. */
export function pageObjects(text: string): HandmadeObject[] {
  return [
    { number: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
    { number: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
    {
      number: 3,
      body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    },
    { number: 4, body: stream('', `BT /F1 14 Tf 20 150 Td (${text}) Tj ET`) },
    { number: 5, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
  ];
}

/** Lays the objects out after a header and returns the text with each object's offset. */
export function layOut(objects: HandmadeObject[]): { text: string; offsets: Map<number, number> } {
  let text = HEADER;
  const offsets = new Map<number, number>();
  for (const { number, generation = 0, body } of objects) {
    offsets.set(number, text.length);
    text += `${number} ${generation} obj\n${body}\nendobj\n`;
  }
  return { text, offsets };
}

/** A complete file with a cross-reference table. `trailer` is the inside of the trailer dictionary. */
export function handmadePdf(objects: HandmadeObject[], trailer = '/Root 1 0 R'): Uint8Array {
  const { text, offsets } = layOut(objects);
  const generations = new Map(objects.map(({ number, generation = 0 }) => [number, generation]));
  const size = Math.max(...offsets.keys()) + 1;
  let table = `xref\n0 ${size}\n`;
  for (let number = 0; number < size; number++) {
    const offset = offsets.get(number);
    table +=
      offset === undefined
        ? '0000000000 65535 f \n'
        : `${String(offset).padStart(10, '0')} ${String(generations.get(number)).padStart(5, '0')} n \n`;
  }
  return toBytes(`${text}${table}trailer\n<< /Size ${size} ${trailer} >>\nstartxref\n${text.length}\n%%EOF\n`);
}
