/**
 * Exports for an opened mailbox: mail files that other programs open (EML, mbox), a PDF per
 * message, a spreadsheet index, and a whole selection as one ZIP. Everything runs where the
 * mailbox was opened; nothing is sent anywhere.
 */
export { messageToEml } from './eml';
export { MailExportError, type MailExportErrorCode } from './errors';
export { exportMailbox, type ExportProgress, type ExportRequest, type ExportSelection } from './export-mailbox';
export { messagesToIndex, type IndexFormat, type IndexOptions } from './index-sheet';
export { messagesToMbox } from './mbox';
export { messageToPdf, type PageSize, type PdfOptions, type PdfSetup } from './pdf';
