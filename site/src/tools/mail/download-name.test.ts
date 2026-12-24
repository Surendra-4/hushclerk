import { describe, expect, it } from 'vitest';
import { downloadName } from './download-name';

describe('downloadName', () => {
  it.each([
    ['Quarterly report (final).pdf', 'Quarterly report (final).pdf'],
    ['वार्षिक रिपोर्ट २०२४.xlsx', 'वार्षिक रिपोर्ट २०२४.xlsx'],
    ['..\\..\\Windows\\System32\\evil.dll', 'Windows System32 evil.dll'],
    ['/etc/passwd', 'etc passwd'],
    ['a:b*c?d"e<f>g|h.txt', 'a b c d e f g h.txt'],
    ['line\r\nbreak\tand\u0000null.txt', 'line break and null.txt'],
    ['  .hidden.txt.  ', 'hidden.txt'],
    ['invoice\u202Efdp.exe', 'invoicefdp.exe'],
    ['CON', '_CON'],
    ['nul.txt', '_nul.txt'],
    ['console.log', 'console.log'],
  ])('makes %j safe to save as %j', (fileName, expected) => {
    expect(downloadName(fileName, 'application/octet-stream')).toBe(expected);
  });

  it.each([
    ['', 'application/pdf', 'attachment.pdf'],
    ['   ', 'IMAGE/PNG; name="x"', 'attachment.png'],
    ['...', 'application/x-unknown', 'attachment'],
    ['///', 'message/rfc822', 'attachment.eml'],
  ])('names an attachment that has no usable name of its own: %j of type %s', (fileName, contentType, expected) => {
    expect(downloadName(fileName, contentType)).toBe(expected);
  });

  it('cuts a very long name short and keeps its extension', () => {
    const name = downloadName(`${'report '.repeat(40)}.docx`, 'application/octet-stream');
    expect(name).toHaveLength(120);
    expect(name.startsWith('report report ')).toBe(true);
    expect(name.endsWith('.docx')).toBe(true);
    expect(downloadName('x'.repeat(300), 'application/octet-stream')).toBe('x'.repeat(120));
  });
});
