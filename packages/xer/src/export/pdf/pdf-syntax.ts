/** A number as a content stream holds it: two decimals at most, and never "-0". */
export function pdfNumber(value: number): string {
  return String(Math.round(value * 100) / 100 + 0);
}

/** Text as a PDF text string in UTF-16, written in hexadecimal digits. */
export function utf16Hex(text: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  return hex;
}

/** A colour as the three numbers of the `rg` and `RG` operators, from "#rrggbb". */
export function pdfColor(hex: string): string {
  const channel = (at: number): string => pdfNumber(Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  return `${channel(1)} ${channel(3)} ${channel(5)}`;
}
