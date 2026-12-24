import { describe, expect, it } from 'vitest';
import { exportFileName } from './file-names';

describe('exportFileName', () => {
  it('keeps the name of the schedule file and changes its ending', () => {
    expect(exportFileName('Hotel Project.xer', 'HP-01', 1, 'xlsx')).toBe('Hotel Project.xlsx');
    expect(exportFileName('update.2026.03.XER', 'HP-01', 1, 'pdf')).toBe('update.2026.03.pdf');
  });

  it('adds the Project ID when the file holds several projects', () => {
    expect(exportFileName('site.xer', 'DEPOT', 2, 'xlsx')).toBe('site DEPOT.xlsx');
  });

  it('writes a Project ID that a file name cannot hold with underscores', () => {
    expect(exportFileName('site.xer', 'A/B:C', 3, 'xlsx')).toBe('site A_B_C.xlsx');
  });

  it('copes with a name that has no ending', () => {
    expect(exportFileName('schedule', 'P', 1, 'xlsx')).toBe('schedule.xlsx');
    expect(exportFileName('.xer', 'P', 1, 'xlsx')).toBe('.xer.xlsx');
  });
});
