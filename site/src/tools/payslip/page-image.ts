/**
 * Pictures of single pages of the payroll PDF, drawn inside the worker with pdf.js, the library
 * the engine reads the text with.
 *
 * pdf.js is written to draw on a page's main thread, with a document at hand for its canvases, its
 * fonts and its filters. A worker has none, so it is given a canvas factory of OffscreenCanvases
 * and told to draw letters from their outlines; fonts the PDF does not carry are drawn with what
 * the computer has. It is given no address to fetch anything from, exactly as in the engine.
 */
import { AnnotationMode, getDocument, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

interface CanvasEntry {
  canvas: OffscreenCanvas | null;
  context: OffscreenCanvasRenderingContext2D | null;
}

/** The scratch canvases pdf.js draws pictures and masks on: its DOMCanvasFactory, without the DOM. */
class OffscreenCanvasFactory {
  create(width: number, height: number): CanvasEntry {
    if (width <= 0 || height <= 0) throw new RangeError('Invalid canvas size');
    const canvas = new OffscreenCanvas(width, height);
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) };
  }

  reset({ canvas }: CanvasEntry, width: number, height: number): void {
    if (canvas === null) throw new TypeError('Canvas is not specified');
    canvas.width = width;
    canvas.height = height;
  }

  destroy(entry: CanvasEntry): void {
    if (entry.canvas !== null) entry.canvas.width = entry.canvas.height = 0;
    entry.canvas = null;
    entry.context = null;
  }

  getNoAlphaContext(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D | null {
    return canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  }
}

/**
 * pdf.js builds transfer functions and soft masks as SVG filters inside the document. Without a
 * document a page that asks for one is drawn without it: tones may differ, the words do not.
 */
class NoFilters {
  addFilter(): string {
    return 'none';
  }

  addAlphaFilter(): string {
    return 'none';
  }

  addLuminosityFilter(): string {
    return 'none';
  }

  addKnockoutFilter(): string {
    return 'none';
  }

  destroy(): void {}
}

async function open(pdf: Blob): Promise<PDFDocumentProxy> {
  // The engine has already handed pdf.js its parser to run in this thread, so this starts no
  // second worker and fetches no script (see the notes in @odt/payslip).
  return getDocument({
    data: new Uint8Array(await pdf.arrayBuffer()),
    CanvasFactory: OffscreenCanvasFactory,
    FilterFactory: NoFilters,
    // Outlines instead of web fonts: loading a font is a matter for a document.
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: VerbosityLevel.ERRORS,
  }).promise;
}

export interface PageImages {
  /**
   * Page `page` (from 0) of a PDF as a PNG `width` pixels wide. `id` names the PDF, which is kept
   * open between calls so that the next page of it comes quickly.
   */
  draw(id: number, pdf: Blob, page: number, width: number): Promise<Blob>;
  /** Lets go of the PDF that was kept open. */
  close(): void;
}

/** Draws pages on request. Rejects where the browser gives a worker no canvas to draw on. */
export function createPageImages(): PageImages {
  let kept: { id: number; document: Promise<PDFDocumentProxy> } | undefined;

  const close = (): void => {
    const closing = kept?.document;
    kept = undefined;
    // A PDF that never opened has nothing to let go of.
    closing?.then((document) => document.loadingTask.destroy()).catch(() => {});
  };

  return {
    close,
    async draw(id, pdf, pageIndex, width) {
      let current = kept;
      if (current?.id !== id) {
        close();
        current = kept = { id, document: open(pdf) };
      }
      const page = await (await current.document).getPage(pageIndex + 1);
      try {
        const natural = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: width / natural.width });
        const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
        await page.render({
          // pdf.js types its canvas as an element; an OffscreenCanvas has all that drawing a page uses.
          canvas: canvas as unknown as HTMLCanvasElement,
          viewport,
          // What is printed on the page and nothing else, which is also all the split files keep.
          annotationMode: AnnotationMode.DISABLE,
        }).promise;
        return await canvas.convertToBlob({ type: 'image/png' });
      } finally {
        page.cleanup();
      }
    },
  };
}
