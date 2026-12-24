import { beforeAll, describe, expect, it } from 'vitest';
import { layoutPage } from '../../src/export/pdf/page-layout';
import { paginate } from '../../src/export/pdf/pagination';
import { XerExportError, buildOutline, exportPdf } from '../../src/index';
import type { XerFile } from '../../src/index';
import { towerUpdate1, towerUpdate2 } from '../compare/support/tower-schedule';
import { readDraft, rowWhere, type XerDraft, type XerRow } from '../compare/support/xer-draft';
import { font, hasFonts, hasPdfTools, pdfFonts, pdfInfo, pdfPages, qpdfCheck, saveScratch } from './support/oracles';

const fontsReady = hasFonts(
  'NotoSans-Regular.ttf',
  'NotoSans-Bold.ttf',
  'NotoSansArabic-Regular.ttf',
  'NotoSansDevanagari-Regular.ttf',
  'NotoSansJP-Regular.otf',
  'NotoSans-Regular.woff2',
);
const createdAt = new Date('2026-12-24T12:00:00Z');

const CYRILLIC_AND_GREEK = '\u041a\u043e\u043b\u043e\u043d\u043d\u044b \u0443\u0440\u043e\u0432\u043d\u044f 1 \u2013 \u0395\u03bb\u03bb\u03b7\u03bd\u03b9\u03ba\u03ac, fa\u00e7ade';
/** "Concrete works for the floor", then a number and a bracket, in Arabic. */
const ARABIC = '\u0623\u0639\u0645\u0627\u0644 \u0627\u0644\u062e\u0631\u0633\u0627\u0646\u0629 \u0644\u0644\u0637\u0627\u0628\u0642 12 (\u0627\u0644\u0645\u0631\u062d\u0644\u0629 \u0623)';
const JAPANESE = '\u57fa\u790e\u5de5\u4e8b';
/** "Foundation work" in Hindi: letters with vowel signs before, after and above them. */
const HINDI = '\u0928\u0940\u0902\u0935 \u0915\u093e \u0915\u093e\u092e';

/** Update 2 of the tower with names in several scripts. */
function namedInManyScripts(): XerFile {
  const draft = towerUpdate2();
  rowWhere(draft, 'TASK', 'task_code', 'A1030').task_name = CYRILLIC_AND_GREEK;
  rowWhere(draft, 'TASK', 'task_code', 'A1040').task_name = ARABIC;
  rowWhere(draft, 'TASK', 'task_code', 'A1050').task_name = `${JAPANESE} pour`;
  rowWhere(draft, 'TASK', 'task_code', 'A1080').task_name = `${HINDI} (phase 2)`;
  return readDraft(draft);
}

/** A schedule of `count` activities, a hundred to a WBS node, on the tower's calendars. */
function largeSchedule(count: number): XerFile {
  const draft: XerDraft = towerUpdate1();
  const template = rowWhere(draft, 'TASK', 'task_code', 'A1030');
  const stamp = (time: number): string => new Date(time).toISOString().slice(0, 16).replace('T', ' ');
  const tasks: XerRow[] = [];
  const nodes: XerRow[] = [draft.tables.PROJWBS[0]];
  for (let i = 0; i < count; i++) {
    const node = Math.floor(i / 100);
    if (i % 100 === 0) {
      nodes.push({
        wbs_id: 4000 + node,
        proj_id: 100,
        seq_num: node,
        proj_node_flag: 'N',
        wbs_short_name: `Z${String(node + 1).padStart(2, '0')}`,
        wbs_name: `Zone ${node + 1}`,
        parent_wbs_id: 1000,
      });
    }
    const start = Date.UTC(2026, 0, 5 + (i % 400), 8);
    const dates = { start: stamp(start), finish: stamp(start + 4 * 86_400_000 + 9 * 3_600_000) };
    tasks.push({
      ...template,
      task_id: 10_000 + i,
      wbs_id: 4000 + node,
      task_code: `T${String(i + 1).padStart(5, '0')}`,
      task_name: `Activity number ${i + 1}`,
      total_float_hr_cnt: i % 7 === 0 ? 0 : 80,
      early_start_date: dates.start,
      restart_date: dates.start,
      early_end_date: dates.finish,
      reend_date: dates.finish,
    });
  }
  draft.tables = { CALENDAR: draft.tables.CALENDAR, PROJECT: draft.tables.PROJECT, PROJWBS: nodes, TASK: tasks };
  return readDraft(draft);
}

describe.skipIf(!hasPdfTools || !fontsReady)('exportPdf', () => {
  let path: string;
  let pages: string[];

  beforeAll(async () => {
    const blob = await exportPdf(namedInManyScripts(), {
      fonts: [font('NotoSans-Regular.ttf'), font('NotoSansArabic-Regular.ttf'), font('NotoSansDevanagari-Regular.ttf')],
      boldFont: font('NotoSans-Bold.ttf'),
      createdAt,
    });
    expect(blob.type).toBe('application/pdf');
    path = await saveScratch('tower.pdf', blob);
    pages = pdfPages(path);
  }, 120_000);

  it('makes a file that qpdf finds sound, one A4 page on its side for a small schedule', () => {
    expect(qpdfCheck(path)).toContain('No syntax or stream encoding errors found');
    expect(pdfInfo(path)).toMatchObject({ Pages: '1', Title: 'Tower Project', 'Page size': '841.89 x 595.28 pts (A4)' });
  });

  it('heads the report with the project, the data date and both export dates', () => {
    expect(pages[0]).toContain('Tower Project');
    expect(pages[0]).toContain(
      'TOWER-U2 \u00b7 Data date 30-Mar-26 \u00b7 XER exported 31-Mar-26 \u00b7 Report created 24-Dec-26 \u00b7 8 activities',
    );
    expect(pages[0]).toMatch(/Activity ID\s+Activity Name/);
    expect(pages[0]).toContain('Page 1 of 1');
  });

  it('lists the WBS bands with their rolled-up dates and the activities under them', () => {
    const lines = pages[0].split('\n').map((line) => line.trim().replace(/\s+/g, ' '));
    expect(lines).toContain('TOWER-U2 \u2013 Tower Project 05-Jan-26 27-Apr-26');
    expect(lines).toContain('A1000 Notice to proceed 0 0 05-Jan-26 A 05-Jan-26 A');
    expect(lines).toContain('TOWER-U2.SUB \u2013 Substructure 05-Jan-26 17-Mar-26');
    expect(lines).toContain('A1020 Foundations 25 0 02-Feb-26 A 17-Mar-26 A');
    expect(lines).toContain('TOWER-U2.SUP.L1 \u2013 Level 1 30-Mar-26 27-Apr-26');
    expect(lines).toContain('A1060 Level 1 inspection and sign-off 0 0 27-Apr-26 27-Apr-26 0');
    const order = ['A1000', 'A1010', 'A1020', 'A1080', 'A1030', 'A1040', 'A1050', 'A1060'].map((id) => pages[0].indexOf(id));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('prints names in Cyrillic and Greek from the text font', () => {
    const lines = pages[0].split('\n').map((line) => line.trim().replace(/\s+/g, ' '));
    expect(lines).toContain(`A1030 ${CYRILLIC_AND_GREEK} 10 10 30-Mar-26 13-Apr-26 -10`);
  });

  it('prints an Arabic name from the font given for it, each word as it is written', () => {
    for (const word of ARABIC.replace(/[()]/g, '').split(' ')) expect(pages[0]).toContain(word);
  });

  it('prints a Hindi name from the font given for it', () => {
    const lines = pages[0].split('\n').map((line) => line.trim().replace(/\s+/g, ' '));
    expect(lines).toContain(`A1080 ${HINDI} (phase 2) 5 5 14-Apr-26 20-Apr-26 5`);
  });

  it('prints a placeholder for each character that no font has, without failing', () => {
    expect(pages[0]).toMatch(/A1050\s+\ufffd{4} pour/);
  });

  it('prints a Japanese name from a font with PostScript outlines', async () => {
    const blob = await exportPdf(namedInManyScripts(), {
      fonts: [font('NotoSans-Regular.ttf'), font('NotoSansJP-Regular.otf')],
      createdAt,
    });
    const withJapanese = await saveScratch('tower-japanese.pdf', blob);
    expect(pdfPages(withJapanese)[0]).toMatch(new RegExp(`A1050\\s+${JAPANESE} pour`));
    expect(qpdfCheck(withJapanese)).toContain('No syntax or stream encoding errors found');
    // A subset of a few kilobytes, not the font's four and a half megabytes.
    expect(blob.size).toBeLessThan(100_000);
    const japanese = pdfFonts(withJapanese).find((line) => line.includes('NotoSansJP-Regular'));
    expect(japanese?.trim().split(/\s+/).slice(-5, -2)).toEqual(['yes', 'yes', 'yes']);
  });

  it('embeds subsets of the fonts the schedule needs and leaves the others out', async () => {
    const used = pdfFonts(path).map((line) => line.trim().split(/\s+/));
    expect(used.map((columns) => columns[0].replace(/^[A-Z]{6}\+/, '')).sort()).toEqual([
      'NotoSans-Bold',
      'NotoSans-Regular',
      'NotoSansArabic-Regular',
      'NotoSansDevanagari-Regular',
    ]);
    // pdffonts ends each line with: embedded, subset, has a Unicode map, and the object number.
    for (const columns of used) expect(columns.slice(-5, -2)).toEqual(['yes', 'yes', 'yes']);

    const latinOnly = await exportPdf(readDraft(towerUpdate2()), {
      fonts: [font('NotoSans-Regular.ttf'), font('NotoSansArabic-Regular.ttf')],
      createdAt,
    });
    const names = pdfFonts(await saveScratch('tower-latin.pdf', latinOnly)).map((line) => line.trim().split(/\s+/)[0]);
    expect(names.map((name) => name.replace(/^[A-Z]{6}\+/, ''))).toEqual(['NotoSans-Regular']);
  });

  it('gives the same bytes for the same schedule, fonts and moment', async () => {
    const options = { fonts: [font('NotoSans-Regular.ttf')], createdAt };
    const first = await exportPdf(readDraft(towerUpdate2()), options);
    const second = await exportPdf(readDraft(towerUpdate2()), options);
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(new Uint8Array(await second.arrayBuffer()));
  });
});

describe.skipIf(!hasPdfTools || !fontsReady)('exportPdf on a schedule of three thousand activities', () => {
  const file = largeSchedule(3000);
  const rows = buildOutline(file.projects[0]).rows;
  const fonts = (): Uint8Array[] => [font('NotoSans-Regular.ttf')];

  it('pages it on A4 as the layout says, with the header and the page number on every page', async () => {
    const path = await saveScratch('large-a4.pdf', await exportPdf(file, { fonts: fonts(), createdAt }));
    const pages = pdfPages(path);
    // 3,000 activities and 31 bands: 41 rows on the first page and 45 on each page after it.
    const layout = layoutPage('a4', 0);
    expect(pages).toHaveLength(paginate(rows.length, layout.firstPageRows, layout.otherPageRows, (row) => rows[row].kind === 'wbs').length);
    expect(pages).toHaveLength(68);
    expect(pdfInfo(path)).toMatchObject({ Pages: '68', 'Page size': '841.89 x 595.28 pts (A4)' });
    expect(qpdfCheck(path)).toContain('No syntax or stream encoding errors found');
    pages.forEach((page, i) => {
      expect(page).toMatch(/Activity ID\s+Activity Name/);
      expect(page).toContain(`Page ${i + 1} of 68`);
    });

    const listed = pages.flatMap((page) => page.match(/\bT\d{5}\b/g) ?? []);
    expect(listed).toHaveLength(3000);
    expect(new Set(listed).size).toBe(3000);
    expect(pages[0]).toContain('T00001');
    expect(pages[67]).toContain('T03000');
    // The first page holds the project band, the band of zone 1 and 39 activities.
    expect(pages[0].match(/\bT\d{5}\b/g)).toHaveLength(39);
  }, 120_000);

  it('pages it on A3, which holds 64 rows on the first page and 67 on the others', async () => {
    const path = await saveScratch('large-a3.pdf', await exportPdf(file, { fonts: fonts(), pageSize: 'a3', createdAt }));
    const pages = pdfPages(path);
    const layout = layoutPage('a3', 0);
    expect(pages).toHaveLength(paginate(rows.length, layout.firstPageRows, layout.otherPageRows, (row) => rows[row].kind === 'wbs').length);
    expect(pages).toHaveLength(46);
    expect(pdfInfo(path)).toMatchObject({ Pages: '46', 'Page size': '1190.55 x 841.89 pts (A3)' });
    expect(pages.flatMap((page) => page.match(/\bT\d{5}\b/g) ?? [])).toHaveLength(3000);
    expect(pages[45]).toContain('Page 46 of 46');
  }, 120_000);
});

describe.skipIf(!fontsReady)('exportPdf with fonts it cannot use', () => {
  const file = readDraft(towerUpdate1());

  async function codeOf(fonts: Uint8Array[]): Promise<string> {
    const error: unknown = await exportPdf(file, { fonts, createdAt }).then(
      () => undefined,
      (reason: unknown) => reason,
    );
    return error instanceof XerExportError ? error.code : `not an XerExportError: ${String(error)}`;
  }

  it('refuses to make a PDF without a font', async () => {
    expect(await codeOf([])).toBe('bad-request');
  });

  it('refuses a WOFF2 file and bytes that are no font', async () => {
    expect(await codeOf([font('NotoSans-Regular.woff2')])).toBe('bad-font');
    expect(await codeOf([new TextEncoder().encode('not a font')])).toBe('bad-font');
    expect(await codeOf([font('NotoSans-Regular.ttf'), font('NotoSans-Regular.woff2')])).toBe('bad-font');
  });

  it('refuses a truncated TrueType file', async () => {
    expect(await codeOf([font('NotoSans-Regular.ttf').subarray(0, 64)])).toBe('bad-font');
  });
});
