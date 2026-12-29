import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { windows } from '../lib/questions.js';
import { isWhole, shape } from '../lib/shape.js';
import { HOSTILE } from './fixtures/fake-metrics.js';

/** Answers in the shape of the API's, with made-up figures: no figure of the site is kept in the repository. */
const samples = JSON.parse(readFileSync(new URL('fixtures/samples.json', import.meta.url), 'utf8'));

/** The moment the minutes of the sample end at: 03:55 on the 29th in India. */
const w = windows(Date.parse('2026-12-28T22:25:00.000Z'), 'Asia/Kolkata');

const nothing = { summary: [], series: [] };
const answers = {
  live: nothing,
  minutes: samples.minutes,
  days: samples.days,
  hours: nothing,
  yesterday: nothing,
  week: samples.totals,
  weekBefore: nothing,
  pages: samples.pages,
  sources: samples.sources,
  campaigns: samples.campaigns,
  countries: samples.countries,
  devices: samples.devices,
  browsers: samples.browsers,
  systems: samples.systems,
};
const stats = () => shape('all', w, answers) as Extract<ReturnType<typeof shape>, { part: 'all' }>;

const rows = (values: Record<string, unknown>[], dimension: string) => ({
  summary: values.map(({ value, visitors = 1, views = 1 }) => ({ dimensions: { [dimension]: value }, values: { visitors, views } })),
  pagination: { hasMore: false },
});

describe('the answers of the API, made into the page’s answer', () => {
  it('has the headline figures, today’s from the last day of the chart', () => {
    const { totals } = stats();
    expect(totals.live).toEqual({ from: '2026-12-28T21:55:00.000Z', to: '2026-12-28T22:25:00.000Z', visitors: 0, views: 0 });
    expect(totals.today).toMatchObject({ from: '2026-12-28T18:30:00.000Z', visitors: 2, views: 3 });
    expect(totals.week).toMatchObject({ visitors: 7, views: 10 });
    expect(totals.month).toMatchObject({ visitors: 14, views: 21, before: null });
  });

  it('has a column for every day, hour and minute, those without a page view too', () => {
    const { series } = stats();
    expect(series.days).toHaveLength(30);
    expect(series.days.filter(({ views }) => views > 0)).toEqual([
      { at: '2026-12-19T18:30:00.000Z', visitors: 7, views: 11 },
      { at: '2026-12-23T18:30:00.000Z', visitors: 5, views: 7 },
      { at: '2026-12-28T18:30:00.000Z', visitors: 2, views: 3 },
    ]);
    expect(series.hours).toEqual(w.columns.hours.map((ms) => ({ at: new Date(ms).toISOString(), visitors: 0, views: 0 })));
    expect(series.minutes).toHaveLength(60);
    expect(series.minutes.filter(({ views }) => views > 0)).toEqual([{ at: '2026-12-28T22:03:00.000Z', visitors: 2, views: 3 }]);
  });

  it('names the pages that the site has, and leaves their addresses as they came', () => {
    expect(stats().pages).toEqual({
      rows: [
        { path: '/batch-replace', name: 'Batch Replace', group: 'tools', visitors: 6, views: 9 },
        { path: '/payslip-splitter', name: 'PayslipSplit', group: 'tools', visitors: 3, views: 4 },
        { path: '/pricing', name: null, group: 'other', visitors: 3, views: 4 },
        { path: '/olm-converter', name: 'Mailbox Converter', group: 'tools', visitors: 1, views: 2 },
        { path: '/terms', name: null, group: 'other', visitors: 1, views: 2 },
      ],
      more: false,
    });
  });

  it('has the lists, with null for a direct visit and for no campaign', () => {
    const { sources, campaigns, countries, devices, browsers, systems } = stats();
    expect(sources.rows).toEqual([
      { value: null, visitors: 10, views: 15 },
      { value: 'www.bing.com', visitors: 4, views: 6 },
    ]);
    expect(campaigns.rows).toEqual([{ value: null, visitors: 14, views: 21 }]);
    expect(countries.rows).toEqual([
      { value: 'IN', visitors: 6, views: 9 },
      { value: 'GB', visitors: 5, views: 8 },
      { value: 'AE', visitors: 3, views: 4 },
    ]);
    expect(devices.rows.map(({ value }) => value)).toEqual(['desktop', 'mobile']);
    expect(browsers.rows.map(({ value }) => value)).toEqual(['Edge', 'Chrome Mobile', 'Firefox']);
    expect(systems.rows.map(({ value }) => value)).toEqual(['Windows', 'Android', 'Mac']);
  });

  it('is all zeros for a site that nobody has been to', () => {
    const empty = shape('all', w, Object.fromEntries(Object.keys(answers).map((name) => [name, nothing]))) as ReturnType<typeof stats>;
    expect(empty.totals.month).toMatchObject({ visitors: 0, views: 0 });
    expect(empty.series.days.every(({ visitors, views }) => visitors === 0 && views === 0)).toBe(true);
    expect(empty.pages.rows).toEqual([]);
    expect(isWhole({ ...empty, mode: 'snapshot' })).toBe(true);
  });

  it('takes null, or a number that is none, for no visitors', () => {
    const odd = shape('live', w, { live: { summary: [{ values: { views: 3, visitors: null } }] }, minutes: { series: [{ timestamp: '2026-12-28T22:25:00.000Z', values: { views: 'many', visitors: -1 } }] } });
    expect(odd.totals.live).toMatchObject({ views: 3, visitors: 0 });
    expect(odd.series.minutes.at(-1)).toMatchObject({ views: 0, visitors: 0 });
  });

  it('passes on what a stranger’s browser wrote as the text it is, and no longer than 300 characters', () => {
    const hostile = shape('all', w, {
      ...answers,
      pages: rows([{ value: HOSTILE.path }, { value: `/${'x'.repeat(5000)}` }], 'requestPath'),
      sources: rows([{ value: HOSTILE.referrer }], 'referrerHostname'),
      campaigns: rows([{ value: HOSTILE.campaign }], 'utmSource'),
    }) as ReturnType<typeof stats>;
    expect(hostile.pages.rows[0]).toEqual({ path: HOSTILE.path, name: null, group: 'other', visitors: 1, views: 1 });
    expect(hostile.pages.rows[1].path).toHaveLength(300);
    expect(hostile.sources.rows[0].value).toBe(HOSTILE.referrer);
    expect(hostile.campaigns.rows[0].value).toBe(HOSTILE.campaign);
  });

  it('sorts the pages into tools, guides and the rest, and counts an address with and without its slash as one', () => {
    const { pages } = shape('all', w, {
      ...answers,
      pages: rows(
        [
          { value: '/', visitors: 9 },
          { value: '/compare-xer-files', visitors: 8 },
          { value: '/batch-replace', visitors: 3, views: 4 },
          { value: '/batch-replace/', visitors: 2, views: 2 },
          { value: '/404', visitors: 1 },
          { value: '/toString' },
          { value: null },
        ],
        'requestPath',
      ),
    }) as ReturnType<typeof stats>;
    expect(pages.rows.map(({ path, name, group, visitors }) => [path, name, group, visitors])).toEqual([
      ['/', 'Home', 'other', 9],
      ['/compare-xer-files', 'Compare two .xer files', 'guides', 8],
      ['/batch-replace', 'Batch Replace', 'tools', 5],
      ['(no address)', null, 'other', 1],
      ['/404', 'Addresses that do not exist', 'other', 1],
      ['/toString', null, 'other', 1],
    ]);
  });

  it('says when a list was cut', () => {
    const cut = shape('all', w, { ...answers, countries: { summary: [], pagination: { hasMore: true } } }) as ReturnType<typeof stats>;
    expect(cut.countries.more).toBe(true);
  });
});
