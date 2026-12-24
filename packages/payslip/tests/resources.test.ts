import { openZip } from '@odt/zip';
import { PDFDict, PDFDocument, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib';
import type { PDFObject, PDFRef } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { analysePayslips, buildPayslips } from '../src/index';
import { listOf, loadPayroll, pdfBlob } from './support';

const list = listOf([['EMP001', 'Ramesh Kumar']]);
/** Plain values that pdf-lib turns into a PDF dictionary. */
type Literal = NonNullable<Parameters<PDFDocument['context']['stream']>[1]>;

/** A one-page PDF built by hand: `make` returns the page's content and its resource dictionary. */
async function onePage(
  make: (parts: { font: PDFRef; otherFont: PDFRef; picture: () => PDFRef; form: (content: string, more?: Literal) => PDFRef }) => {
    content: string;
    resources: Literal;
  },
): Promise<Blob> {
  const document = await PDFDocument.create();
  const { context } = document;
  const { content, resources } = make({
    font: (await document.embedFont(StandardFonts.Helvetica)).ref,
    otherFont: (await document.embedFont(StandardFonts.Courier)).ref,
    picture: () =>
      context.register(
        context.stream(new Uint8Array(3000).fill(0x7f), {
          Type: 'XObject',
          Subtype: 'Image',
          Width: 50,
          Height: 20,
          ColorSpace: 'DeviceRGB',
          BitsPerComponent: 8,
        }),
      ),
    form: (formContent, more = {}) =>
      context.register(
        context.stream(formContent, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 300, 200], ...more }),
      ),
  });
  const page = document.addPage([300, 200]);
  page.node.set(PDFName.of('Contents'), context.register(context.stream(content)));
  page.node.set(PDFName.of('Resources'), context.obj(resources));
  return pdfBlob(await document.save());
}

/** Builds the one payslip and returns the resources its page came out with, and the file. */
async function builtResources(pdf: Blob): Promise<{ resources: PDFDict; names: (kind: string, of?: PDFDict) => string[]; file: Blob }> {
  const { zip } = await buildPayslips({ pdf, list, assignment: [0], fileName: '{id}', period: '' });
  const archive = await openZip(zip);
  const output = await PDFDocument.load(await archive.read('EMP001.pdf'));
  const resources = output.getPage(0).node.Resources();
  if (resources === undefined) throw new Error('The page came out without resources');
  const names = (kind: string, of = resources): string[] => {
    const entries: PDFObject | undefined = of.lookup(PDFName.of(kind));
    return entries instanceof PDFDict ? entries.keys().map((key) => key.decodeText()).sort() : [];
  };
  return { resources, names, file: await archive.blob('EMP001.pdf', 'application/pdf') };
}

describe('what a payslip takes along from the payroll', () => {
  it('takes only its own picture when every page shares one list of resources', async () => {
    const { pdf, list: employees, pages } = loadPayroll('shared-resources');

    const { zip, files } = await buildPayslips({ pdf, list: employees, assignment: pages, fileName: '{id}', period: '' });

    const archive = await openZip(zip);
    for (const { fileName } of files) {
      const bytes = await archive.read(fileName);
      const page = (await PDFDocument.load(bytes)).getPage(0);
      expect(page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict).keys()).toHaveLength(1);
      // The payroll is 47 kB, most of it the twelve pictures.
      expect(bytes.length).toBeLessThan(7000);
    }
  });

  it('drops the fonts and pictures the page does not use', async () => {
    const pdf = await onePage(({ font, otherFont, picture }) => ({
      content: 'BT /F1 12 Tf 20 150 Td (ID: EMP001) Tj ET q 50 0 0 20 20 100 cm /Im1 Do Q',
      resources: {
        Font: { F1: font, F2: otherFont },
        XObject: { Im1: picture(), Im2: picture() },
        ProcSet: ['PDF', 'Text'],
      },
    }));

    const { names, resources } = await builtResources(pdf);

    expect(names('Font')).toEqual(['F1']);
    expect(names('XObject')).toEqual(['Im1']);
    expect(resources.has(PDFName.of('ProcSet'))).toBe(true);
  });

  it('keeps what a form without resources of its own draws with', async () => {
    const pdf = await onePage(({ font, otherFont, picture, form }) => ({
      content: 'q /Fm1 Do Q',
      resources: {
        Font: { F1: font, F2: otherFont },
        XObject: {
          Fm1: form('BT /F1 12 Tf 20 150 Td (ID: EMP001) Tj ET q 50 0 0 20 20 100 cm /Im1 Do Q'),
          Im1: picture(),
          Im2: picture(),
        },
      },
    }));

    const { names, file } = await builtResources(pdf);

    expect(names('Font')).toEqual(['F1']);
    expect(names('XObject')).toEqual(['Fm1', 'Im1']);
    expect((await analysePayslips({ pdf: file, list })).pages).toEqual([{ employee: 0, reason: 'id' }]);
  });

  it('prunes the resources a form brings itself', async () => {
    const pdf = await onePage(({ font, otherFont, picture, form }) => ({
      content: 'q /Letterhead Do Q',
      resources: {
        XObject: {
          Letterhead: form('BT /F1 12 Tf 20 150 Td (ID: EMP001) Tj ET', {
            Resources: { Font: { F1: font, F9: otherFont }, XObject: { Unused: picture() } },
          }),
        },
      },
    }));

    const { resources, names, file } = await builtResources(pdf);

    const letterhead = resources.lookup(PDFName.of('XObject'), PDFDict).lookup(PDFName.of('Letterhead'));
    if (!(letterhead instanceof PDFRawStream)) throw new Error('The form did not come along');
    const own = letterhead.dict.lookup(PDFName.of('Resources'), PDFDict);
    expect(names('Font', own)).toEqual(['F1']);
    expect(names('XObject', own)).toEqual([]);
    expect((await analysePayslips({ pdf: file, list })).pages).toEqual([{ employee: 0, reason: 'id' }]);
  });

  it('keeps a default colour space, which no content names', async () => {
    const pdf = await onePage(({ font }) => ({
      content: 'BT /F1 12 Tf 20 150 Td (ID: EMP001) Tj ET',
      resources: {
        Font: { F1: font },
        ColorSpace: { DefaultRGB: ['CalRGB', { WhitePoint: [0.95, 1, 1.09] }], Unused: ['CalGray', { WhitePoint: [0.95, 1, 1.09] }] },
      },
    }));

    const { names } = await builtResources(pdf);

    expect(names('ColorSpace')).toEqual(['DefaultRGB']);
  });

  it('leaves the resources alone when the content holds an inline image', async () => {
    const pdf = await onePage(({ font, otherFont, picture }) => ({
      content: 'BT /F1 12 Tf 20 150 Td (ID: EMP001) Tj ET q 9 0 0 9 20 20 cm BI /W 1 /H 1 /CS /G /BPC 8 ID \u00ff EI Q',
      resources: { Font: { F1: font, F2: otherFont }, XObject: { Im2: picture() } },
    }));

    const { names } = await builtResources(pdf);

    expect(names('Font')).toEqual(['F1', 'F2']);
    expect(names('XObject')).toEqual(['Im2']);
  });
});
