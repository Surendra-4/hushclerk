import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { readSpreadsheet } from '@odt/sheets';
import { buildOutline, compareSchedules, drivingPath, exportXlsx, indexXerFile, readXer } from '@odt/xer';
import type { Activity, ConstraintType, Project, XerFile } from '@odt/xer';
import type { Download, FileChooser, Locator, Page } from '@playwright/test';
import { xerViewer } from '../src/content/xer-viewer';
import { GENERATED_BAND_COUNT, generatedActivityId, generatedXer } from '../src/tools/xer/test-support/generated-schedule';
import { tableOf, xerDate, xerText } from '../src/tools/xer/test-support/xer-text';
import { timelineSpan } from '../src/tools/xer/time-scale';
import { mintTestLicence } from './helpers/licence';
import { patience } from './helpers/patience';
import { expect, test } from './helpers/test';

/**
 * The engine's own hand-written schedule (a copy of packages/xer/tests/fixtures/synthetic.xer):
 * two projects, DEPOT of 13 activities and ANNEX of 4, in Windows-1252, with a few rows written
 * wrongly on purpose.
 */
const FIXTURE = fileURLToPath(new URL('./fixtures/xer/synthetic.xer', import.meta.url));
const fixtureBytes = readFileSync(FIXTURE);

/** The same file read by the engine here in Node, which is what the screen is checked against. */
const fixture = readXer(new Uint8Array(fixtureBytes));

function projectOf(file: XerFile, projectId: string): Project {
  const project = file.projects.find((candidate) => candidate.projectId === projectId);
  if (project === undefined) throw new Error(`No project ${projectId} in the file`);
  return project;
}

function activityOf(project: Project, activityId: string): Activity {
  const activity = project.activities.find((candidate) => candidate.activityId === activityId);
  if (activity === undefined) throw new Error(`No activity ${activityId} in ${project.projectId}`);
  return activity;
}

/** A date as P6 prints it, written here by other means than the screen's own. */
function day(date: Date | null): string {
  if (date === null) return '';
  const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(date);
  return `${String(date.getUTCDate()).padStart(2, '0')}-${month}-${String(date.getUTCFullYear()).slice(-2)}`;
}

const days = (value: number): string => `${Number(value.toFixed(2))}d`;

const START_CONSTRAINTS: ConstraintType[] = ['startOn', 'startOnOrBefore', 'startOnOrAfter', 'mandatoryStart'];
const FINISH_CONSTRAINTS: ConstraintType[] = ['finishOn', 'finishOnOrBefore', 'finishOnOrAfter', 'mandatoryFinish'];

function held(activity: Activity, constraints: ConstraintType[]): boolean {
  return [activity.primaryConstraint, activity.secondaryConstraint].some(
    (constraint) => constraint !== null && constraints.includes(constraint.type),
  );
}

/** A Start or Finish cell: the date, then A for an actual date or an asterisk for a constrained one. */
function dateCell(date: Date | null, actual: Date | null, constrained: boolean): string {
  if (date === null) return '';
  return `${day(date)}${actual !== null ? ' A' : constrained ? '*' : ''}`;
}

/** The cells of every row the table lists for a project, as P6 would show them, top to bottom. */
function expectedRows(project: Project): string[][] {
  return buildOutline(project).rows.map((row) => {
    if (row.kind === 'wbs') {
      const node = project.wbs[row.wbsIndex];
      return [`${node.name}${node.code}`, day(row.start), day(row.finish), '', ''];
    }
    const activity = project.activities[row.activityIndex];
    // A milestone shows one date: its start, or its finish.
    const start =
      activity.type === 'finishMilestone' ? '' : dateCell(activity.start, activity.actualStart, held(activity, START_CONSTRAINTS));
    const finish =
      activity.type === 'startMilestone' ? '' : dateCell(activity.finish, activity.actualFinish, held(activity, FINISH_CONSTRAINTS));
    return [
      activity.activityId,
      activity.name,
      days(activity.originalDurationDays),
      days(activity.remainingDurationDays),
      start,
      finish,
      activity.totalFloatDays === null ? '' : days(activity.totalFloatDays),
      `${Number(activity.percentComplete.toFixed(2))}%`,
    ];
  });
}

/** The first cell of each row: a band's name and code, or an Activity ID. */
const firstCells = (rows: string[][]): string[] => rows.map((cells) => cells[0]);

/**
 * A later update of the fixture, edited in its bytes: the data date moves on a week, Remblais
 * finishes two days later, Pompage is gone and a second Coffrage has been added.
 */
function laterVersion(): Buffer {
  const lines = fixtureBytes.toString('latin1').split('\r\n');
  const edited = lines.flatMap((line) => {
    if (line.startsWith('%R\t100\tDEPOT\t')) return [line.replace('2026-03-16 08:00', '2026-03-23 08:00')];
    if (line.includes('\tA1080\t')) return [line.replaceAll('2026-04-07 16:00', '2026-04-09 16:00')];
    if (line.includes('\tA1120\t')) return [];
    if (line.includes('\tA1050\tCoffrage\t')) {
      return [line, line.replace('%R\t506\t', '%R\t599\t').replace('\tA1050\tCoffrage\t', '\tA1055\tCoffrage, seconde passe\t')];
    }
    return [line];
  });
  return Buffer.from(edited.join('\r\n'), 'latin1');
}

/** The fixture with one name, "Земляные работы", in Windows-1251, which nothing in the file announces. */
function russianVersion(): Buffer {
  const cyrillic = Buffer.from([0xc7, 0xe5, 0xec, 0xeb, 0xff, 0xed, 0xfb, 0xe5, 0x20, 0xf0, 0xe0, 0xe1, 0xee, 0xf2, 0xfb]);
  const [before, after] = fixtureBytes.toString('latin1').split('Remblais\t');
  return Buffer.concat([Buffer.from(before, 'latin1'), cyrillic, Buffer.from(`\t${after}`, 'latin1')]);
}

/**
 * A schedule whose actual dates fall in every month of a year: for each month an activity in
 * progress that is critical, and one that is complete. No name of a month is as wide as another.
 */
function everyMonthXer(): string {
  const at = (month: number, day: number): string => xerDate(Date.UTC(2026, month, day, 8));
  const dataDate = at(12, 4);
  const shared = { proj_id: 1, wbs_id: 10, task_type: 'TT_Task', target_drtn_hr_cnt: 80 };
  const activities = Array.from({ length: 12 }, (_, month) => [
    {
      ...shared,
      task_id: 100 + month,
      task_code: `P${month + 1}`,
      task_name: 'In progress',
      status_code: 'TK_Active',
      remain_drtn_hr_cnt: 8,
      total_float_hr_cnt: 0,
      act_start_date: at(month, 28),
      act_end_date: null,
      early_start_date: dataDate,
      early_end_date: at(12, 28),
    },
    {
      ...shared,
      task_id: 200 + month,
      task_code: `C${month + 1}`,
      task_name: 'Complete',
      status_code: 'TK_Complete',
      remain_drtn_hr_cnt: 0,
      total_float_hr_cnt: null,
      act_start_date: at(month, 20),
      act_end_date: at(month, 28),
      early_start_date: null,
      early_end_date: null,
    },
  ]).flat();
  return xerText([
    tableOf('PROJECT', [
      {
        proj_id: 1,
        proj_short_name: 'YEAR',
        last_recalc_date: dataDate,
        critical_path_type: 'CT_TotFloat',
        critical_drtn_hr_cnt: 0,
        export_flag: 'Y',
      },
    ]),
    tableOf('PROJWBS', [
      { wbs_id: 10, proj_id: 1, seq_num: 0, proj_node_flag: 'Y', wbs_short_name: 'YEAR', wbs_name: 'A year of work', parent_wbs_id: null },
    ]),
    tableOf('TASK', activities),
  ]);
}

function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Loads the page and waits until the tool has taken over from the page as the server drew it. */
async function openTool(page: Page): Promise<void> {
  await page.goto('/xer-viewer/', { waitUntil: 'networkidle' });
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
}

type Files = Parameters<FileChooser['setFiles']>[0];

/** Presses what opens the file dialog and picks `files` in it. */
async function chooseFile(page: Page, opener: Locator, files: Files): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await opener.click();
  await (await chooser).setFiles(files);
}

/** A file made up in the test, by its name and bytes; text is written one byte to the character. */
const named = (name: string, bytes: Buffer | string): Files => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: typeof bytes === 'string' ? Buffer.from(bytes, 'latin1') : bytes,
});

const chooseButton = (page: Page): Locator => page.getByRole('button', { name: 'Choose a file' });
const schedule = (page: Page): Locator => page.getByRole('region', { name: 'Schedule' });
/** What the bar says of the project on show. */
const facts = (page: Page): Locator => schedule(page).locator('.workspace-facts');
const table = (page: Page): Locator => page.getByRole('treegrid', { name: 'Activities' });
const side = (page: Page): Locator => page.getByRole('complementary', { name: 'Find, critical path, compare and export' });
const chart = (page: Page): Locator => page.getByRole('img', { name: 'Gantt chart of the activities in the table' });
const tip = (page: Page): Locator => schedule(page).locator('.xer-tip');
const selectedRow = (page: Page): Locator => table(page).locator('[data-row][aria-selected="true"]');

/** The row of a WBS band, by the band's name. */
const bandRow = (page: Page, name: string): Locator =>
  table(page).locator('.xer-band').filter({ has: page.getByText(name, { exact: true }) });

/** The row of an activity, by its Activity ID. */
const activityRow = (page: Page, activityId: string): Locator =>
  table(page).locator('[data-row]').filter({ has: page.locator('[role="gridcell"]:first-child', { hasText: activityId }) });

/** Opens the fixture from the drop panel and waits for the workspace. */
async function openFixture(page: Page): Promise<void> {
  await openTool(page);
  await chooseFile(page, chooseButton(page), FIXTURE);
  await expect(table(page)).toBeVisible();
}

/** The text of every cell of the table's row `index`, once the row has arrived from the worker. */
async function rowCells(page: Page, index: number): Promise<string[]> {
  const row = table(page).locator(`[data-row="${index}"]`);
  await expect(row).not.toHaveAttribute('aria-busy', 'true');
  return row.getByRole('gridcell').allTextContents();
}

/** The cells of all `count` rows of the table, once it has that many. */
async function shownRows(page: Page, count: number): Promise<string[][]> {
  await expect(table(page)).toHaveAttribute('aria-rowcount', String(count + 1));
  const rows: string[][] = [];
  for (let index = 0; index < count; index++) rows.push(await rowCells(page, index));
  return rows;
}

/** Over how many lines each of the texts is broken. */
const linesOf = (texts: Locator): Promise<number[]> =>
  texts.evaluateAll((all) => all.map((text) => text.getClientRects().length));

interface Colour {
  red: number;
  green: number;
  blue: number;
}

const WHITE: Colour = { red: 255, green: 255, blue: 255 };

/** The colour of the chart at a point, in CSS pixels from its top left corner. */
async function chartColour(page: Page, x: number, y: number): Promise<Colour> {
  return chart(page).evaluate(
    (canvas, point) => {
      if (!(canvas instanceof HTMLCanvasElement)) throw new Error('The chart is not a canvas');
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('The chart has no drawing context');
      const scale = canvas.width / canvas.clientWidth;
      const [red, green, blue] = context.getImageData(Math.round(point.x * scale), Math.round(point.y * scale), 1, 1).data;
      return { red, green, blue };
    },
    { x, y },
  );
}

/** Work that is done is drawn dark; the ground and the pale bars of work still to do are not. */
const isDark = ({ red, green, blue }: Colour): boolean => red < 110 && green < 110 && blue < 130;

/** Where the chart puts things while the whole of a project is in view: a time across, an activity's row down. */
async function chartPlaces(page: Page, project: Project) {
  const outline = buildOutline(project);
  const span = timelineSpan([outline.start?.getTime() ?? null, outline.finish?.getTime() ?? null, project.dataDate?.getTime() ?? null]);
  if (span === null) throw new Error('The project has no dates');
  const width = await chart(page).evaluate((canvas) => canvas.clientWidth);
  const headHeight = await table(page).locator('.grid-head').evaluate((head) => head.getBoundingClientRect().height);
  const rowHeight = await table(page).locator('[data-row="0"]').evaluate((row) => row.getBoundingClientRect().height);
  return {
    across: (time: Date): number => ((time.getTime() - span.start) / (span.end - span.start)) * width,
    /** The middle of the row that lists an activity. */
    down: (activityId: string): number => {
      const row = outline.rows.findIndex(
        (entry) => entry.kind === 'activity' && project.activities[entry.activityIndex].activityId === activityId,
      );
      return headHeight + (row + 0.5) * rowHeight;
    },
  };
}

/** The model's Date for a wall-clock time written as the file writes it: "2026-03-16 08:00". */
const at = (wallClock: string): Date => new Date(`${wallClock.replace(' ', 'T')}:00Z`);

/** Presses a button that downloads, and hands back the file's name, where it was saved and its contents. */
async function download(page: Page, button: Locator): Promise<{ name: string; path: string; file: Blob }> {
  const started = page.waitForEvent('download');
  await button.click();
  const saved: Download = await started;
  const path = await saved.path();
  return { name: saved.suggestedFilename(), path, file: new Blob([await readFile(path)]) };
}

/** Enters the key of a one-month plan through the unlock panel, as a visitor who has just bought one would. */
async function unlock(page: Page): Promise<void> {
  await side(page).getByRole('button', { name: 'Enter a licence key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Licence key' });
  await dialog.getByRole('textbox').fill(await mintTestLicence(['all'], 'month'));
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByText('Key accepted')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

test.use({ viewport: { width: 1440, height: 900 } });

test('a schedule opens to its activities, and every row reads as the engine reads it', async ({ page }) => {
  const errors = watchForErrors(page);
  const depot = projectOf(fixture, 'DEPOT');
  const annex = projectOf(fixture, 'ANNEX');

  await openFixture(page);

  // The file holds two projects: the fuller one is on show, and the bar says what it is.
  const picker = schedule(page).getByRole('combobox', { name: 'Project' });
  await expect(picker).toHaveValue(String(depot.uid));
  await expect(facts(page)).toHaveText('Data date 16-Mar-26, 13 activities, 02-Mar-26 to 07-Apr-26');
  await expect(page.locator('[data-tool-hero]')).toHaveAttribute('data-state', 'working');

  // P6's columns, in P6's order.
  await expect(table(page).getByRole('columnheader')).toHaveText([
    'Activity ID',
    'Activity Name',
    'Original Duration',
    'Remaining Duration',
    'Start',
    'Finish',
    'Total Float',
    '% Complete',
  ]);

  const expected = expectedRows(depot);
  expect(await shownRows(page, expected.length)).toEqual(expected);
  // A few of them written out, so that the check does not rest on the engine alone.
  expect(await rowCells(page, 1)).toEqual(['A1000', 'Ordre de service', '0d', '0d', '02-Mar-26 A', '', '', '100%']);
  expect(expected).toContainEqual(['A1020', 'Béton de propreté', '10d', '3d', '09-Mar-26 A', '18-Mar-26', '0d', '70%']);
  expect(expected).toContainEqual(['A1090', 'Réception du dépôt', '0d', '0d', '', '07-Apr-26*', '0d', '0%']);

  // What the engine could not read as written is said, and can be read in full.
  const warnings = fixture.warnings.map((warning) => warning.message);
  expect(warnings.length).toBeGreaterThan(1);
  await schedule(page).getByText(`${warnings.length} things in this file could not be read as written`).click();
  for (const warning of warnings) await expect(schedule(page).getByText(warning)).toBeVisible();

  // The other project of the file.
  await picker.selectOption(String(annex.uid));
  await expect(facts(page)).toContainText(', 4 activities, ');
  const others = expectedRows(annex);
  expect(await shownRows(page, others.length)).toEqual(others);

  expect(errors).toEqual([]);
});

test('the bar says what it knows of the file on two lines at most, in any window', async ({ page }) => {
  await openFixture(page);
  for (const width of [1280, 1152, 1151, 1024, 992, 900, 768, 767, 700, 640]) {
    await page.setViewportSize({ width, height: 800 });
    const { height, lines, spill } = await schedule(page).locator('.workspace-bar').evaluate((bar) => {
      const facts = bar.querySelector('.workspace-facts');
      if (facts === null) throw new Error('The bar says nothing of the file');
      return {
        height: bar.getBoundingClientRect().height,
        lines: Math.round(facts.getBoundingClientRect().height / parseFloat(getComputedStyle(facts).lineHeight)),
        spill: bar.scrollWidth - bar.clientWidth,
      };
    });
    expect(lines, `lines in a window ${width} wide`).toBeLessThanOrEqual(2);
    // One row of controls, and at the widths too narrow for the facts beside them one line of text under it.
    expect(height, `height in a window ${width} wide`).toBeLessThanOrEqual(width < 768 || (width >= 992 && width < 1152) ? 72 : 52);
    expect(spill).toBe(0);
  }
});

test('the chart draws each bar level with its row and where its dates fall', async ({ page }) => {
  const errors = watchForErrors(page);
  const depot = projectOf(fixture, 'DEPOT');
  await openFixture(page);
  await shownRows(page, expectedRows(depot).length);
  const { across, down } = await chartPlaces(page, depot);

  // A1010 is complete: its bar is the dark of work done, from its start to its finish and no further.
  expect(isDark(await chartColour(page, across(at('2026-03-04 12:00')), down('A1010')))).toBe(true);
  expect(await chartColour(page, across(at('2026-03-08 12:00')), down('A1010'))).toEqual(WHITE);

  // A1020 is in progress: done up to the data date, and pale, as work still to do, after it.
  expect(isDark(await chartColour(page, across(at('2026-03-12 12:00')), down('A1020')))).toBe(true);
  const rest = await chartColour(page, across(at('2026-03-17 12:00')), down('A1020'));
  expect(rest.red).toBeGreaterThan(220);
  expect(rest).not.toEqual(WHITE);

  // The data date is a line in the tool's colour down every row.
  const line = await chartColour(page, across(at('2026-03-16 08:00')), down('A1010'));
  expect(line.red).toBeGreaterThan(170);
  expect(line.blue).toBeLessThan(60);

  // Pointing at a bar says what it is; pointing beside it says nothing. While the panel turns into the
  // workspace the page takes no pointer, which waits for that to end.
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  const box = await chart(page).boundingBox();
  if (box === null) throw new Error('The chart is not on screen');
  await page.mouse.move(box.x + across(at('2026-03-04 12:00')), box.y + down('A1010'));
  await expect(tip(page)).toContainText('A1010 Excavation – zone nord');
  await expect(tip(page)).toContainText('Start 02-Mar-26 A, finish 06-Mar-26 A');
  await expect(tip(page)).toContainText('Completed');
  // The pointer can go to the note, which stays for as long as it is there, and until Escape.
  const note = await tip(page).boundingBox();
  if (note === null) throw new Error('The note is not on screen');
  await page.mouse.move(note.x + 20, note.y + note.height / 2, { steps: 6 });
  await page.waitForTimeout(600);
  await expect(tip(page)).toContainText('A1010 Excavation – zone nord');
  await page.keyboard.press('Escape');
  await expect(tip(page)).toBeHidden();
  // Nor does the note stop the pointer on its way down the chart, from each bar to the one that follows it.
  for (const [activityId, time] of [
    ['A1010', '2026-03-04 12:00'],
    ['A1020', '2026-03-12 12:00'],
    ['A1030', '2026-03-22 12:00'],
    ['A1040', '2026-03-28 12:00'],
  ]) {
    await page.mouse.move(box.x + across(at(time)), box.y + down(activityId), { steps: 12 });
    await expect(tip(page)).toContainText(activityId);
  }
  // Back up it may lie in the way. Off the chart, or with Escape, it goes.
  await page.mouse.move(box.x + 20, box.y + box.height + 60);
  await expect(tip(page)).toBeHidden();
  await page.mouse.move(box.x + across(at('2026-03-04 12:00')), box.y + down('A1010'));
  await expect(tip(page)).toContainText('A1010 Excavation – zone nord');
  await page.mouse.move(box.x + across(at('2026-03-08 12:00')), box.y + down('A1010'));
  await expect(tip(page)).toBeHidden();

  // Zoomed in, the chart is wider than its pane. It scrolls when it is dragged, and with the wheel,
  // and a drag is not taken for a click on a row.
  const fit = schedule(page).getByRole('button', { name: 'Fit the whole project' });
  const pane = page.locator('.xer-chart');
  const scrolledBy = (): Promise<number> => pane.evaluate((scroller) => scroller.scrollLeft);
  await expect(fit).toBeDisabled();
  await schedule(page).getByRole('button', { name: 'Zoom in' }).click();
  await expect(fit).toBeEnabled();
  expect(await pane.evaluate((scroller) => scroller.scrollWidth > scroller.clientWidth)).toBe(true);
  // The zoom keeps the middle of the chart where it was, which leaves it scrolled a little.
  const zoomedTo = await scrolledBy();
  await page.mouse.move(box.x + 200, box.y + down('A1010'));
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + down('A1010'), { steps: 4 });
  await page.mouse.up();
  await expect.poll(scrolledBy).toBeCloseTo(zoomedTo + 80, 0);
  await expect(selectedRow(page)).toHaveCount(0);
  await page.mouse.wheel(-40, 0);
  await expect.poll(scrolledBy).toBeCloseTo(zoomedTo + 40, 0);
  // A click, though, selects the row it lands on, in the chart and in the table.
  await page.mouse.click(box.x + 200, box.y + down('A1010'));
  await expect(selectedRow(page).getByRole('gridcell').first()).toHaveText('A1010');

  // Fitting brings the whole project back, with the bars where they were.
  await fit.click();
  await expect(schedule(page).getByRole('button', { name: 'Zoom out' })).toBeDisabled();
  await expect.poll(scrolledBy).toBe(0);
  await expect.poll(async () => isDark(await chartColour(page, across(at('2026-03-04 12:00')), down('A1010')))).toBe(true);

  // The divider between the table and the chart moves with the arrow keys and with a drag.
  const divider = schedule(page).getByRole('separator', { name: 'Width of the table' });
  const width = Number(await divider.getAttribute('aria-valuenow'));
  await divider.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(divider).toHaveAttribute('aria-valuenow', String(width - 24));
  const handle = await divider.boundingBox();
  if (handle === null) throw new Error('The divider is not on screen');
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 120);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 - 100, handle.y + 120, { steps: 4 });
  await page.mouse.up();
  await expect(divider).toHaveAttribute('aria-valuenow', String(width - 124));
  // The chart took the room the table gave up, and still shows the whole project.
  await expect.poll(async () => (await chart(page).boundingBox())?.width).toBe(box.width + 124);
  await expect(fit).toBeDisabled();
  // Pressed and not dragged, it goes from one of three places to the next: half and half, a wide table, a narrow one.
  const share = async (): Promise<number> => {
    const [now, most] = await Promise.all(['aria-valuenow', 'aria-valuemax'].map((name) => divider.getAttribute(name)));
    return Number(now) / Number(most);
  };
  const press = async (): Promise<void> => {
    const bar = await divider.boundingBox();
    if (bar === null) throw new Error('The divider is not on screen');
    await page.mouse.click(bar.x + bar.width / 2, bar.y + 120);
  };
  const order: string[] = [];
  for (let presses = 0; presses < 4; presses++) {
    await press();
    const now = await share();
    order.push(now < 0.2 ? 'narrow' : now > 0.8 ? 'wide' : now > 0.45 && now < 0.55 ? 'half' : String(now));
  }
  expect(order.join(' ')).toMatch(/^(half wide narrow half|wide narrow half wide)$/);

  expect(errors).toEqual([]);
});

test('bands collapse, the search and the status filters find activities, and the keyboard moves the selection', async ({ page }) => {
  const errors = watchForErrors(page);
  const depot = projectOf(fixture, 'DEPOT');
  const all = expectedRows(depot);
  await openFixture(page);
  await shownRows(page, all.length);

  // Closing Génie civil hides everything under it, at any depth; the other bands stay.
  const civil = bandRow(page, 'Génie civil');
  await civil.getByRole('button', { name: 'Hide what is under Génie civil' }).click();
  await expect(civil).toHaveAttribute('aria-expanded', 'false');
  expect(firstCells(await shownRows(page, 8))).toEqual([
    'Dépôt de Saint-Élie – phase 1DEPOT',
    'A1000',
    'A1090',
    'A1100',
    'A1120',
    'Génie civilDEPOT.CIV',
    'Réseaux & équipementsDEPOT.MEP',
    'A1080',
  ]);

  // The band is selected now, the table has the keyboard, and the right arrow opens the band again.
  await expect(civil).toHaveAttribute('aria-selected', 'true');
  await expect(table(page)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  expect(firstCells(await shownRows(page, all.length))).toEqual(firstCells(all));

  // The arrow keys move the selection, and the table says which row has it.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(selectedRow(page)).toHaveAttribute('data-row', '7');
  await expect(table(page)).toHaveAttribute('aria-activedescendant', (await selectedRow(page).getAttribute('id')) ?? '');
  // Worked with the keyboard, the selected row's bar is described as a pointer would have it.
  await expect(tip(page)).toContainText(all[7][0]);
  await page.keyboard.press('End');
  await expect(selectedRow(page)).toHaveAttribute('data-row', String(all.length - 1));
  await page.keyboard.press('Home');
  await expect(selectedRow(page)).toHaveAttribute('data-row', '0');

  // The search finds a word of the name under the bands it belongs to, whatever the capitals.
  const panel = side(page);
  const search = panel.getByRole('searchbox', { name: 'Activity ID or name' });
  await search.fill('BÉTON');
  await expect(panel.getByText('Showing 2 of 13 activities.')).toBeVisible();
  expect(firstCells(await shownRows(page, 5))).toEqual([
    'Dépôt de Saint-Élie – phase 1DEPOT',
    'Génie civilDEPOT.CIV',
    'FondationsDEPOT.CIV.FND',
    'A1020',
    'A1040',
  ]);

  // By Activity ID as well, and finding nothing is said plainly.
  await search.fill('a109');
  expect(firstCells(await shownRows(page, 2))).toEqual(['Dépôt de Saint-Élie – phase 1DEPOT', 'A1090']);
  await search.fill('no such activity');
  await expect(schedule(page).getByRole('heading', { name: 'No activity matches' })).toBeVisible();
  await expect(schedule(page).getByText('No activity in this project has those words in its Activity ID or name.')).toBeVisible();
  await schedule(page).getByRole('button', { name: 'Show every activity' }).click();
  await expect(search).toHaveValue('');
  await shownRows(page, all.length);

  // The status filters list what is complete, and add what is in progress.
  await panel.getByRole('button', { name: 'Completed' }).click();
  const completed = depot.activities.filter((activity) => activity.status === 'completed').length;
  await expect(panel.getByText(`Showing ${completed} of 13 activities.`)).toBeVisible();
  await panel.getByRole('button', { name: 'In progress' }).click();
  const started = depot.activities.filter((activity) => activity.status !== 'notStarted').length;
  await expect(panel.getByText(`Showing ${started} of 13 activities.`)).toBeVisible();
  await panel.getByRole('button', { name: 'Show every activity' }).click();
  await expect(panel.getByRole('button', { name: 'Completed' })).toHaveAttribute('aria-pressed', 'false');
  await shownRows(page, all.length);

  expect(errors).toEqual([]);
});

// The console is left out of this one: Playwright's own stylesheet for a picture is refused by the page's policy in WebKit.
test('the ring of the focused schedule lies over its header', async ({ page }) => {
  await openFixture(page);
  await rowCells(page, 0);
  /** A sliver of the header along its top edge. */
  const headerEdge = async () => {
    const box = await table(page).boundingBox();
    if (box === null) throw new Error('The table is not on screen');
    return page.screenshot({ clip: { x: box.x + 40, y: box.y, width: 40, height: 2 } });
  };

  // The view has the focus from the start, and shows no ring until it is reached with a key.
  await expect(table(page)).toBeFocused();
  // The page moves as the tool takes it over; the picture waits for that to end.
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  const atRest = await headerEdge();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(table(page)).toBeFocused();
  expect(atRest.equals(await headerEdge())).toBe(false);
});

test('what a licence adds is in view without one, and says so when it is used', async ({ page }) => {
  const errors = watchForErrors(page);
  await openFixture(page);
  const panel = side(page);
  let downloads = 0;
  page.on('download', () => downloads++);

  // How many activities are critical is free to know. Marking them is not.
  const critical = projectOf(fixture, 'DEPOT').activities.filter((activity) => activity.critical).length;
  await expect(panel.getByText(`${critical} of 13 activities are critical, as stored in the file.`)).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'See the critical path' })).toHaveCount(0);

  const marker = panel.getByRole('switch', { name: 'Mark critical activities' });
  await marker.click();
  await expect(marker).not.toBeChecked();
  await expect(panel.getByRole('heading', { name: 'See the critical path' })).toBeVisible();
  await expect(panel.getByText(xerViewer.labels.unlockPrompt)).toBeVisible();
  await expect(table(page).locator('[data-critical]')).toHaveCount(0);
  // The panel that says so stands directly under what was pressed.
  const [pressed, answer] = [await marker.boundingBox(), await panel.locator('.unlock').boundingBox()];
  expect((answer?.y ?? 0) - (pressed?.y ?? 0) - (pressed?.height ?? 0)).toBeGreaterThan(0);
  expect((answer?.y ?? 0) - (pressed?.y ?? 0) - (pressed?.height ?? 0)).toBeLessThan(24);

  const only = panel.getByRole('switch', { name: 'Show critical activities only' });
  await only.click();
  await expect(only).not.toBeChecked();
  await expect(table(page)).toHaveAttribute('aria-rowcount', String(expectedRows(projectOf(fixture, 'DEPOT')).length + 1));

  await panel.getByRole('button', { name: 'Add the other version' }).click();
  await expect(panel.getByRole('heading', { name: 'Compare two versions' })).toBeVisible();

  await panel.getByRole('button', { name: 'Download Excel workbook' }).click();
  await expect(panel.getByRole('heading', { name: 'Export the schedule' })).toBeVisible();
  await panel.getByRole('button', { name: 'PDF', exact: true }).click();
  await panel.getByRole('button', { name: 'Download PDF' }).click();
  await expect(panel.getByRole('heading', { name: 'Export the schedule' })).toBeVisible();

  // The dialog that Escape closes gives the focus back to its opener, with a ring to show it.
  const enter = panel.getByRole('button', { name: 'Enter a licence key' });
  await enter.click();
  await page.keyboard.press('Escape');
  await expect(enter).toBeFocused();
  await expect(panel.locator('button:focus-visible')).toHaveText('Enter a licence key');

  expect(downloads).toBe(0);
  expect(errors).toEqual([]);
});

test('with a licence the critical path is marked, two versions are compared and the schedule is exported', async ({ page }) => {
  const errors = watchForErrors(page);
  const depot = projectOf(fixture, 'DEPOT');
  const index = indexXerFile(fixture);
  await openFixture(page);
  const panel = side(page);

  const marker = panel.getByRole('switch', { name: 'Mark critical activities' });
  await marker.click();
  await unlock(page);
  await expect(panel.getByRole('heading', { name: 'See the critical path' })).toHaveCount(0);

  // The switch marks the activities P6 stored as critical, in the table and in the chart.
  await marker.check();
  const critical = depot.activities.filter((activity) => activity.critical).map((activity) => activity.activityId);
  await expect(table(page).locator('[data-critical] [role="gridcell"]:first-child')).toHaveText(
    firstCells(expectedRows(depot))
      .filter((id) => critical.includes(id))
      .map((id) => `${id} (critical)`),
  );
  const { across, down } = await chartPlaces(page, depot);
  const bar = (): Promise<Colour> => chartColour(page, across(at('2026-03-22 12:00')), down('A1030'));
  // The chart is drawn a frame later than the table.
  await expect.poll(async () => (await bar()).green).toBeLessThan(80);
  expect((await bar()).red).toBeGreaterThan(170);

  // Critical only, and back; and the marks come off again with the switch.
  const only = panel.getByRole('switch', { name: 'Show critical activities only' });
  await only.check();
  await expect(panel.getByText(`Showing ${critical.length} of 13 activities.`)).toBeVisible();
  await only.uncheck();
  await marker.uncheck();
  expect(await shownRows(page, expectedRows(depot).length)).toEqual(expectedRows(depot));

  // What drives the project's end: the chain the engine finds, earliest first.
  await activityRow(page, 'A1090').click();
  await panel.getByRole('button', { name: 'Show what drives this' }).click();
  const chain = drivingPath(index, { activityUid: activityOf(depot, 'A1090').uid }).activityUids.map(
    (uid) => index.activities.get(uid)?.activityId ?? '',
  );
  expect(chain.length).toBeGreaterThan(2);
  const links = panel.locator('.xer-chain').getByRole('button');
  await expect(links).toHaveCount(chain.length);
  for (const [position, activityId] of chain.entries()) await expect(links.nth(position)).toContainText(activityId);
  // Choosing a link of the chain selects that activity in the table.
  const driver = chain[chain.length - 2];
  await links.nth(chain.length - 2).click();
  await expect(selectedRow(page).getByRole('gridcell').first()).toContainText(driver);

  // The other version is the later one here: it takes the place of the open schedule.
  const later = laterVersion();
  const laterFile = readXer(new Uint8Array(later));
  const laterDepot = projectOf(laterFile, 'DEPOT');
  const comparison = compareSchedules(fixture, laterFile, { earlierProject: depot, laterProject: laterDepot });
  expect(comparison.finishSlip?.calendarDays).toBe(2);
  expect(comparison.counts).toMatchObject({ activitiesAdded: 1, activitiesDeleted: 1, finishLater: 1, finishEarlier: 0 });

  await chooseFile(page, panel.getByRole('button', { name: 'Add the other version' }), named('synthetic-update.xer', later));
  await expect(panel.getByText('Earlier version: synthetic.xer, project DEPOT, data date 16-Mar-26.')).toBeVisible();
  await expect(panel.getByText('Later version: synthetic-update.xer, project DEPOT, data date 23-Mar-26.')).toBeVisible();
  await expect(panel.getByText('The file you added is the later version, so it is now the schedule on show.')).toBeVisible();
  await expect(panel.getByText(/^The finish moved 2 days later.*: from 07-Apr-26 to 09-Apr-26\.$/)).toBeVisible();
  // No date in these sentences is broken over two lines: a data date in each version, and both finishes.
  expect(await linesOf(panel.locator('.xer-versions .xer-date, .xer-summary .xer-date'))).toEqual([1, 1, 1, 1]);
  await expect(panel.getByText('1 activity finishes later than before, and none earlier.')).toBeVisible();
  await expect(panel.getByText('1 activity was added and 1 was deleted.')).toBeVisible();
  await expect(facts(page)).toContainText('Data date 23-Mar-26');
  expect(await shownRows(page, expectedRows(laterDepot).length)).toEqual(expectedRows(laterDepot));

  // The table of changes: the finish that moved, then what was added and what was deleted, each in
  // two lines, with the dates the engine gives.
  const changes = panel.getByRole('grid', { name: 'Activities whose finish moved, the largest slip first' });
  const changeCells = async (index: number): Promise<string[]> => {
    const row = changes.locator(`[data-row="${index}"]`);
    await expect(row).not.toHaveAttribute('aria-busy', 'true');
    return row.getByRole('gridcell').allTextContents();
  };
  const [added] = comparison.activities.added;
  const [deleted] = comparison.activities.deleted;
  await expect(changes).toHaveAttribute('aria-rowcount', '4');
  expect(await changeCells(0)).toEqual(['A1080 Remblais', '2d later 07-Apr-26 to 09-Apr-26']);
  expect(await changeCells(1)).toEqual(['A1055 Coffrage, seconde passe', `Added ${day(added.finish)}`]);
  expect(await changeCells(2)).toEqual(['A1120 Pompage', `Deleted was ${day(deleted.finish)}`]);
  // In the width of the side panel only a long name is cut short: never an Activity ID, or what became of a finish.
  const cutShort = (lines: Locator): Promise<number> =>
    lines.evaluateAll((all) => all.filter((line) => line.scrollWidth > line.clientWidth).length);
  expect(await cutShort(changes.locator('.xer-change-first'))).toBe(0);
  expect(await cutShort(changes.locator('[role="gridcell"]:last-child .xer-change-second'))).toBe(0);
  // Choosing a change selects the activity in the schedule.
  await changes.locator('[data-row="0"]').click();
  await expect(selectedRow(page).getByRole('gridcell').first()).toContainText('A1080');

  // The workbook holds what the engine's own export of the same comparison holds.
  const workbook = await download(page, panel.getByRole('button', { name: 'Download Excel workbook' }));
  expect(workbook.name).toBe('synthetic-update DEPOT.xlsx');
  await expect(panel.getByText('synthetic-update DEPOT.xlsx was downloaded')).toBeVisible();
  await expect(
    panel.getByText('It holds 13 activities, with their relationships and WBS, and the comparison.', { exact: true }),
  ).toBeVisible();
  const again = await download(page, panel.getByRole('button', { name: 'Download again' }));
  expect(again.name).toBe(workbook.name);
  expect(await readFile(again.path)).toEqual(await readFile(workbook.path));
  const sheets = await readSpreadsheet(workbook.file, workbook.name);
  expect(sheets.map((sheet) => sheet.name)).toEqual([
    'Activities',
    'Relationships',
    'WBS',
    'Comparison',
    'Activity Changes',
    'Logic Changes',
  ]);
  expect(sheets).toEqual(await readSpreadsheet(await exportXlsx(laterFile, { project: laterDepot, comparison }), 'own.xlsx'));
  expect(sheets[0].rows.slice(1).map((row) => row[0])).toEqual(
    expectedRows(laterDepot)
      .filter((cells) => cells.length === 8)
      .map((cells) => cells[0]),
  );

  // The PDF says beside its option what it leaves out, and holds the table with every activity.
  await panel.getByRole('button', { name: 'PDF', exact: true }).click();
  await expect(panel.getByText('Relationship lines and a comparison are not drawn.')).toBeVisible();
  await expect(panel.getByText(/names in other scripts come out as placeholder marks/)).toBeVisible();
  const pdf = await download(page, panel.getByRole('button', { name: 'Download PDF' }));
  expect(pdf.name).toBe('synthetic-update DEPOT.pdf');
  expect(Number(/^Pages:\s+(\d+)/m.exec(execFileSync('pdfinfo', [pdf.path], { encoding: 'utf8' }))?.[1])).toBeGreaterThan(0);
  const text = execFileSync('pdftotext', ['-layout', pdf.path, '-'], { encoding: 'utf8' });
  for (const activity of laterDepot.activities) expect(text).toContain(activity.activityId);
  expect(text).toContain('Remblais');

  // Without the comparison the workbook has its three sheets again.
  await panel.getByRole('button', { name: 'Remove the comparison' }).click();
  await expect(panel.getByRole('button', { name: 'Add the other version' })).toBeVisible();
  await panel.getByRole('button', { name: 'Excel workbook', exact: true }).click();
  const plain = await download(page, panel.getByRole('button', { name: 'Download Excel workbook' }));
  expect((await readSpreadsheet(plain.file, plain.name)).map((sheet) => sheet.name)).toEqual(['Activities', 'Relationships', 'WBS']);

  expect(errors).toEqual([]);
});

test('every date is shown whole, with its mark, in every month and in bold', async ({ page }) => {
  const errors = watchForErrors(page);
  await openTool(page);
  await chooseFile(page, chooseButton(page), named('year.xer', everyMonthXer()));
  await expect(table(page)).toHaveAttribute('aria-rowcount', '26');

  const panel = side(page);
  await panel.getByRole('button', { name: 'Download Excel workbook' }).click();
  await unlock(page);
  await panel.getByRole('switch', { name: 'Mark critical activities' }).check();
  await expect(table(page).locator('[data-critical]')).toHaveCount(12);

  const dates = table(page).locator('[data-row] > [role="gridcell"]').filter({ hasText: /^\d\d-[A-Z][a-z]{2}-\d\d A$/ });
  // The start of all 24 activities and the finish of the 12 that are complete.
  await expect(dates).toHaveCount(36);
  const spare = await dates.evaluateAll((cells) =>
    cells.map((cell) => {
      const text = document.createRange();
      text.selectNodeContents(cell);
      const { paddingLeft, paddingRight } = getComputedStyle(cell);
      const room = cell.getBoundingClientRect().width - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight);
      return room - text.getBoundingClientRect().width;
    }),
  );
  // Fractions of a pixel are enough to cut a date short, and browsers differ by up to 4 pixels.
  expect(Math.min(...spare)).toBeGreaterThan(4);

  expect(errors).toEqual([]);
});

test('a file that cannot be read is turned away in a plain sentence', async ({ page }) => {
  const errors = watchForErrors(page);
  await openTool(page);
  const problem = page.getByRole('alert');

  await chooseFile(page, chooseButton(page), named('notes.xer', 'Minutes of the site meeting'));
  await expect(problem).toContainText('notes.xer is not a P6 schedule export.');
  await expect(problem).toContainText('Choose the .xer file that was exported from Primavera P6.');
  // Said over the panel, which takes the next file, and as wide as it.
  const [said, drop] = [await problem.boundingBox(), await page.locator('.dropzone').boundingBox()];
  expect((said?.y ?? 0) + (said?.height ?? 0)).toBeLessThan(drop?.y ?? 0);
  expect(said?.width).toBe(drop?.width);

  const xml = '<?xml version="1.0"?>\n<APIBusinessObjects xmlns="http://xmlns.oracle.com/Primavera/P6/V8.3/API/BusinessObjects">';
  await chooseFile(page, chooseButton(page), named('programme.xml', xml));
  await expect(problem).toContainText('programme.xml is a P6 XML export, which this tool does not read.');

  const calendarsOnly = 'ERMHDR\t19.12\t2026-03-16\tProject\r\n%T\tCALENDAR\r\n%F\tclndr_id\tclndr_name\r\n%R\t1\tStandard\r\n%E\r\n';
  await chooseFile(page, chooseButton(page), named('calendars.xer', calendarsOnly));
  await expect(problem).toContainText('calendars.xer has no project in it.');

  // A file that is cut off can still be opened as far as it goes, and then says that it was.
  const cutOff = fixtureBytes.subarray(0, fixtureBytes.indexOf('%T\tTASKRSRC'));
  await chooseFile(page, chooseButton(page), named('cut-off.xer', cutOff));
  await expect(problem).toContainText('cut-off.xer is cut off before its end.');
  await problem.getByRole('button', { name: 'Open the part that is here' }).click();
  await expect(table(page)).toBeVisible();
  await expect(schedule(page).getByText(/The file ends without its end marker/)).toBeVisible();

  // With a schedule open, a file that cannot be read leaves it where it is.
  await chooseFile(page, schedule(page).getByRole('button', { name: 'Open another file' }), named('notes.xer', 'Minutes'));
  const refusal = schedule(page).getByRole('alert');
  await expect(refusal).toContainText('notes.xer is not a P6 schedule export.');
  await expect(refusal).toContainText('The schedule on show is still cut-off.xer.');
  await expect(table(page).locator('[data-row="1"]')).toContainText('A1000');
  await refusal.getByRole('button', { name: 'Dismiss' }).click();
  await expect(refusal).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('while a file is read the panel names it, and Cancel gives the panel back', async ({ page }) => {
  // The worker's script never arrives, so the reading goes on for as long as the test looks at it.
  await page.route(/xer\.worker[^/]*\.js$/, () => {});
  // Not until it has loaded: Firefox counts that script to the page's load when the tool asks for it before the rest is in.
  await page.goto('/xer-viewer/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
  await chooseFile(page, chooseButton(page), FIXTURE);

  await expect(page.getByRole('heading', { name: 'synthetic.xer' })).toBeVisible();
  await expect(page.getByText('Reading the schedule')).toBeVisible();
  await expect(chooseButton(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(chooseButton(page)).toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

/**
 * Makes a file whose name begins with "slow" hand over its bytes to the worker only when `arrive`
 * is called, as a file on a network drive or in a synced folder can keep it waiting. `arrive` comes
 * back once the worker has done what it does with them.
 */
async function slowDrive(page: Page): Promise<{ arrive: () => Promise<void> }> {
  const keepWaiting = `
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function () {
      if (this.name?.startsWith('slow')) {
        const drive = new BroadcastChannel('slow drive');
        await new Promise((arrived) => { drive.onmessage = arrived; });
        setTimeout(() => drive.postMessage('done'), 200);
      }
      return read.call(this);
    };
  `;
  await page.route(/xer\.worker[^/]*\.js$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `${await response.text()}\n{${keepWaiting}}` });
  });
  return {
    arrive: () =>
      page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            const drive = new BroadcastChannel('slow drive');
            drive.onmessage = () => resolve();
            drive.postMessage('arrive');
          }),
      ),
  };
}

/** Drops a file on the page the way a drag from the desktop ends. */
async function dropFile(page: Page, name: string, bytes: Buffer): Promise<void> {
  const dataTransfer = await page.evaluateHandle(
    ([name, base64]) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))], name));
      return transfer;
    },
    [name, bytes.toString('base64')] as const,
  );
  await page.locator('body').dispatchEvent('drop', { dataTransfer });
}

for (const way of ['opened after Cancel', 'dropped while it is read'] as const) {
  test(`a file that is slow to read does not take the place of the one ${way}`, async ({ page }) => {
    const errors = watchForErrors(page);
    const depot = projectOf(fixture, 'DEPOT');
    const annex = projectOf(fixture, 'ANNEX');
    const drive = await slowDrive(page);
    await openTool(page);
    await chooseFile(page, chooseButton(page), named('slow.xer', generatedXer(200)));
    await expect(page.getByText('Reading the schedule')).toBeVisible();

    if (way === 'opened after Cancel') {
      await page.getByRole('button', { name: 'Cancel' }).click();
      await chooseFile(page, chooseButton(page), FIXTURE);
    } else {
      await dropFile(page, 'synthetic.xer', fixtureBytes);
    }
    expect(await shownRows(page, expectedRows(depot).length)).toEqual(expectedRows(depot));

    // The bytes of the first file arrive. The schedule on show is still the one that every control works on.
    await drive.arrive();
    const find = side(page).getByRole('searchbox', { name: 'Activity ID or name' });
    await find.fill('A1010');
    await expect(side(page).getByText('Showing 1 of 13 activities.')).toBeVisible();
    await find.fill('');
    expect(await shownRows(page, expectedRows(depot).length)).toEqual(expectedRows(depot));
    await schedule(page).getByRole('combobox', { name: 'Project' }).selectOption(String(annex.uid));
    expect(await shownRows(page, expectedRows(annex).length)).toEqual(expectedRows(annex));

    expect(errors).toEqual([]);
  });
}

test('a version that is slow to read is still compared when the schedule is searched meanwhile', async ({ page }) => {
  const errors = watchForErrors(page);
  const drive = await slowDrive(page);
  await openFixture(page);
  const panel = side(page);
  await panel.getByRole('button', { name: 'Add the other version' }).click();
  await unlock(page);

  await chooseFile(page, panel.getByRole('button', { name: 'Add the other version' }), named('slow.xer', laterVersion()));
  await expect(panel.getByText('Reading slow.xer')).toBeAttached();
  await panel.getByRole('searchbox', { name: 'Activity ID or name' }).fill('A1010');
  await expect(panel.getByText('Showing 1 of 13 activities.')).toBeVisible();
  await drive.arrive();
  await expect(panel.getByText('The file you added is the later version, so it is now the schedule on show.')).toBeVisible();
  await expect(facts(page)).toContainText('Data date 23-Mar-26');
  await expect(panel.getByText('Showing 1 of 13 activities.')).toBeVisible();

  expect(errors).toEqual([]);
});

test('names in another alphabet are put right by choosing the encoding', async ({ page }) => {
  const errors = watchForErrors(page);
  await openTool(page);
  await chooseFile(page, chooseButton(page), named('russian.xer', russianVersion()));
  const name = activityRow(page, 'A1080').getByRole('gridcell').nth(1);
  await expect(name).toHaveText('Çåìëÿíûå ðàáîòû');
  await expect(schedule(page).getByText('Names are probably in the wrong letters')).toBeVisible();

  const encoding = schedule(page).getByRole('combobox', { name: 'Text encoding' });
  await expect(encoding.getByRole('option')).toHaveCount(15);
  await encoding.selectOption({ label: 'Cyrillic (windows-1251)' });
  await expect(name).toHaveText('Земляные работы');
  // The choice stays in reach, in case it was the wrong one.
  await expect(encoding).toHaveValue('windows-1251');

  expect(errors).toEqual([]);
});

test('the whole job runs with the network switched off', async ({ page, context, requests }) => {
  const errors = watchForErrors(page);
  const depot = projectOf(fixture, 'DEPOT');

  // Nothing may even be asked for once the connection is off, whether or not the job could do without it.
  const asked: string[] = [];
  page.on('requestfailed', (request) => {
    if (!request.url().startsWith('blob:')) asked.push(request.url());
  });
  let unanswered = 0;
  context.on('request', () => unanswered++);
  context.on('requestfinished', () => unanswered--);
  context.on('requestfailed', () => unanswered--);

  // As the site tells a visitor to check it: load the page, wait until it has finished loading,
  // which takes in the fonts and the PDF code it fetches once it is idle, go offline, and do the job.
  await openTool(page);
  await expect.poll(() => requests.filter((url) => /noto-sans-[a-z-]+-[47]00-normal/.test(url)).length).toBe(16);
  await expect.poll(() => unanswered).toBe(0);
  await context.setOffline(true);

  await chooseFile(page, chooseButton(page), FIXTURE);
  const expected = expectedRows(depot);
  expect(await shownRows(page, expected.length)).toEqual(expected);

  // A licence key is checked in the browser, so that works without the network too.
  const panel = side(page);
  await panel.getByRole('button', { name: 'Download Excel workbook' }).click();
  await unlock(page);

  const workbook = await download(page, panel.getByRole('button', { name: 'Download Excel workbook' }));
  expect(workbook.name).toBe('synthetic DEPOT.xlsx');
  expect(await readSpreadsheet(workbook.file, workbook.name)).toEqual(
    await readSpreadsheet(await exportXlsx(fixture, { project: depot }), 'own.xlsx'),
  );

  await panel.getByRole('button', { name: 'PDF', exact: true }).click();
  const pdf = await download(page, panel.getByRole('button', { name: 'Download PDF' }));
  expect(execFileSync('pdftotext', ['-layout', pdf.path, '-'], { encoding: 'utf8' })).toContain('A1090');

  // Another file opens without the network as well.
  const openAnother = schedule(page).getByRole('button', { name: 'Open another file' });
  await chooseFile(page, openAnother, named('synthetic-update.xer', laterVersion()));
  await expect(facts(page)).toContainText('Data date 23-Mar-26');

  expect(asked).toEqual([]);
  expect(errors).toEqual([]);
});

test('a schedule of 50,000 activities draws only the rows in view, wherever it is scrolled', async ({ page }) => {
  test.slow();
  const errors = watchForErrors(page);
  const activities = 50_000;
  const rows = activities + GENERATED_BAND_COUNT;

  await openTool(page);
  await chooseFile(page, chooseButton(page), named('generated.xer', generatedXer(activities)));
  await expect(table(page)).toHaveAttribute('aria-rowcount', String(rows + 1), { timeout: 60_000 * patience });
  await expect(facts(page)).toContainText('50,000 activities');
  expect((await rowCells(page, 3))[0]).toBe(generatedActivityId(0));

  // A screenful and a little more, of 50,221 rows.
  const drawn = table(page).locator('[data-row]');
  expect(await drawn.count()).toBeLessThan(60);

  // The last row is a key press away, and arrives.
  await table(page).locator('[data-row="3"]').click();
  await page.keyboard.press('End');
  await expect(selectedRow(page)).toHaveAttribute('data-row', String(rows - 1));
  expect((await rowCells(page, rows - 1))[0]).toBe(generatedActivityId(activities - 1));
  expect(await drawn.count()).toBeLessThan(60);

  // So does one activity found by searching among all of them.
  await side(page).getByRole('searchbox', { name: 'Activity ID or name' }).fill(generatedActivityId(31_415));
  await expect(side(page).getByText('Showing 1 of 50,000 activities.')).toBeVisible();
  expect((await rowCells(page, 3))[0]).toBe(generatedActivityId(31_415));

  expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the table and the chart share the width, and nothing runs off the side', async ({ page }) => {
    const errors = watchForErrors(page);
    const depot = projectOf(fixture, 'DEPOT');
    await openFixture(page);
    expect(await rowCells(page, 1)).toEqual(expectedRows(depot)[1]);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // Both panes are there, each with a good part of the width, and the chart has drawn its bars.
    const tableBox = await table(page).boundingBox();
    const chartBox = await chart(page).boundingBox();
    if (tableBox === null || chartBox === null) throw new Error('A pane is not on screen');
    expect(tableBox.width).toBeGreaterThan(120);
    expect(chartBox.width).toBeGreaterThan(120);
    const { across, down } = await chartPlaces(page, depot);
    expect(isDark(await chartColour(page, across(at('2026-03-04 12:00')), down('A1010')))).toBe(true);

    // The side panel comes after the schedule, with its action in reach.
    const action = side(page).getByRole('button', { name: 'Download Excel workbook' });
    await action.scrollIntoViewIfNeeded();
    await expect(action).toBeInViewport();

    expect(errors).toEqual([]);
  });

  test('the note on a bar stays inside the chart, with its dates whole', async ({ page }) => {
    const errors = watchForErrors(page);
    const depot = projectOf(fixture, 'DEPOT');
    await openFixture(page);
    await shownRows(page, expectedRows(depot).length);
    const { across, down } = await chartPlaces(page, depot);

    // Bars at the start, in the middle and at the end of the chart.
    for (const [activityId, time] of [
      ['A1010', '2026-03-04 12:00'],
      ['A1020', '2026-03-17 12:00'],
      ['A1030', '2026-03-22 12:00'],
      ['A1080', '2026-04-05 12:00'],
    ]) {
      await chart(page).hover({ position: { x: across(at(time)), y: down(activityId) } });
      await expect(tip(page)).toContainText(activityId);
      const note = await tip(page).boundingBox();
      const box = await chart(page).boundingBox();
      if (note === null || box === null) throw new Error('The chart is not on screen');
      expect(note.x).toBeGreaterThanOrEqual(box.x);
      expect(note.x + note.width).toBeLessThanOrEqual(box.x + box.width);
      expect(await linesOf(tip(page).locator('.xer-date'))).toEqual([1, 1]);
    }

    expect(errors).toEqual([]);
  });

  test('the list of encodings stays inside its notice, and the notice inside the workspace', async ({ page }) => {
    const errors = watchForErrors(page);
    await openTool(page);
    await chooseFile(page, chooseButton(page), named('russian.xer', russianVersion()));
    const encoding = schedule(page).getByRole('combobox', { name: 'Text encoding' });
    await expect(encoding).toBeVisible();
    const [list, notice, workspace] = await encoding.evaluate((select) =>
      [select, select.closest('.notice'), select.closest('.workspace-main')].map((box) => box?.getBoundingClientRect().right ?? Number.NaN),
    );
    expect(list).toBeLessThan(notice);
    expect(notice).toBeLessThan(workspace);

    expect(errors).toEqual([]);
  });
});
