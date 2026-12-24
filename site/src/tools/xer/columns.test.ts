import { describe, expect, it } from 'vitest';
import { NARROWEST_PANE, arrowInset, clampTableWidth, idInset, startingTableWidth, tableColumns } from './columns';

describe('the indent of a row', () => {
  it('begins each level of bands further in', () => {
    expect(arrowInset(0)).toBe(0.25);
    expect(arrowInset(1)).toBe(1);
    expect(arrowInset(3)).toBe(2.5);
  });

  it('begins an Activity ID under the name of its band, which comes after the band\u2019s arrow', () => {
    const arrowAndGap = 1.5;
    for (const bandLevel of [0, 1, 4]) {
      expect(idInset(bandLevel + 1)).toBe(arrowInset(bandLevel) + arrowAndGap);
    }
  });

  it('begins an activity that has no band at the edge of its cell', () => {
    expect(idInset(0)).toBe(0.5);
  });
});

describe('tableColumns', () => {
  it('lists P6\u2019s columns in P6\u2019s order', () => {
    expect(tableColumns(3, 5).map((column) => column.header)).toEqual([
      'Activity ID',
      'Activity Name',
      'Original Duration',
      'Remaining Duration',
      'Start',
      'Finish',
      'Total Float',
      '% Complete',
    ]);
  });

  it('makes the first column wide enough for the deepest indent and the longest Activity ID', () => {
    const widthOfId = (depth: number, longestId: number): number => {
      const { width } = tableColumns(depth, longestId)[0];
      return typeof width === 'number' ? width : width.min;
    };
    expect(widthOfId(1, 5)).toBe(5.5);
    expect(widthOfId(3, 5)).toBe(7);
    expect(widthOfId(3, 14)).toBeGreaterThan(widthOfId(3, 5));
    expect(widthOfId(9, 5)).toBeGreaterThan(widthOfId(3, 5));
    // An ID of a few characters and a runaway one are both given a sensible room.
    expect(widthOfId(1, 1)).toBe(widthOfId(1, 6));
    expect(widthOfId(1, 500)).toBe(widthOfId(1, 28));
  });

  it('lets the name take the room that is left', () => {
    expect(tableColumns(3, 5)[1].width).toEqual({ min: 9 });
  });
});

describe('startingTableWidth', () => {
  // With a 7 rem first column the columns end at 112, 256, 324, 404, 516, 628, 688 and 764 pixels.
  const columns = tableColumns(3, 5);

  it('shows the columns up to Finish beside the chart in a wide view', () => {
    expect(startingTableWidth(columns, 928, 16)).toBe(628);
  });

  it('shows the dates of a WBS one level deeper in the same view', () => {
    expect(startingTableWidth(tableColumns(4, 5), 928, 16)).toBe(640);
  });

  it('shows every column when the chart still has room', () => {
    expect(startingTableWidth(columns, 1200, 16)).toBe(764);
  });

  it('never ends between Start and Finish', () => {
    expect(startingTableWidth(columns, 812, 16)).toBe(404);
  });

  it('ends after the name in a narrower view', () => {
    expect(startingTableWidth(columns, 592, 16)).toBe(256);
  });

  it('gives each pane half of a view too narrow for two columns and a chart', () => {
    expect(startingTableWidth(columns, 358, 16)).toBe(179);
  });

  it('follows the size of the text', () => {
    // At 20 pixels to the rem the columns up to Finish are 785 pixels wide, and no longer fit.
    expect(startingTableWidth(columns, 928, 20)).toBe(505);
  });
});

describe('clampTableWidth', () => {
  it('keeps both panes at least as wide as a column', () => {
    expect(clampTableWidth(10, 900, 7)).toBe(NARROWEST_PANE);
    expect(clampTableWidth(880, 900, 7)).toBe(900 - 7 - NARROWEST_PANE);
    expect(clampTableWidth(400, 900, 7)).toBe(400);
  });

  it('does not ask for less than the narrowest pane in a view that cannot hold two', () => {
    expect(clampTableWidth(400, 150, 7)).toBe(NARROWEST_PANE);
  });
});
