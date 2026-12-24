/**
 * The media types mail attachments usually have, each with the extension its files are saved
 * under. Where several types share an extension, the first listed is the one a file name implies.
 */
const MEDIA_TYPES: readonly (readonly [type: string, extension: string])[] = [
  ['application/pdf', '.pdf'],
  ['application/zip', '.zip'],
  ['application/rtf', '.rtf'],
  ['application/json', '.json'],
  ['application/xml', '.xml'],
  ['application/msword', '.doc'],
  ['application/vnd.ms-excel', '.xls'],
  ['application/vnd.ms-powerpoint', '.ppt'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', '.pptx'],
  ['application/vnd.ms-outlook', '.msg'],
  ['application/pkcs7-signature', '.p7s'],
  ['application/x-pkcs7-signature', '.p7s'],
  ['application/pkcs7-mime', '.p7m'],
  ['application/pgp-signature', '.asc'],
  ['image/jpeg', '.jpg'],
  ['image/jpeg', '.jpeg'],
  ['image/png', '.png'],
  ['image/gif', '.gif'],
  ['image/bmp', '.bmp'],
  ['image/webp', '.webp'],
  ['image/tiff', '.tif'],
  ['image/tiff', '.tiff'],
  ['image/svg+xml', '.svg'],
  ['image/heic', '.heic'],
  ['image/x-emf', '.emf'],
  ['image/x-wmf', '.wmf'],
  ['text/plain', '.txt'],
  ['text/html', '.html'],
  ['text/html', '.htm'],
  ['text/csv', '.csv'],
  ['text/calendar', '.ics'],
  ['application/ics', '.ics'],
  ['text/vcard', '.vcf'],
  ['text/x-vcard', '.vcf'],
  ['text/xml', '.xml'],
  ['message/rfc822', '.eml'],
  ['message/delivery-status', '.txt'],
  ['message/disposition-notification', '.txt'],
  ['audio/mpeg', '.mp3'],
  ['audio/wav', '.wav'],
  ['video/mp4', '.mp4'],
  ['video/quicktime', '.mov'],
];

/** The media type a file name's extension implies; `application/octet-stream` when it implies none. */
export function mediaTypeOf(fileName: string): string {
  const extension = /\.[^.]+$/.exec(fileName)?.[0].toLowerCase();
  return MEDIA_TYPES.find((entry) => entry[1] === extension)?.[0] ?? 'application/octet-stream';
}

/** A name for an attachment whose part names none: its position among the attachments, typed by its content. */
export function unnamedAttachment(contentType: string, position: number): string {
  const extension = MEDIA_TYPES.find((entry) => entry[0] === contentType)?.[1] ?? '.bin';
  return `attachment-${position}${extension}`;
}

/** A file name for an attached message, taken from its subject. */
export function messageFileName(subject: string, extension: string): string {
  const cleaned = subject
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Shortened by code points: cutting a surrogate pair would end the name in half a character.
  const name = Array.from(cleaned).slice(0, 100).join('').replace(/[. ]+$/, '');
  return (name || 'message') + extension;
}
