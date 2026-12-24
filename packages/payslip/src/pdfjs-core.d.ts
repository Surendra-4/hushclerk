// pdfjs-dist ships no types for its core module.
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs' {
  /** The entry point of the PDF parser, which the display layer of pdf.js drives. */
  export const WorkerMessageHandler: unknown;
}
