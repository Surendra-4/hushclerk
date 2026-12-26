import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { kept } from '../../content/kept';
import { SavedDataView } from './saved-data';
import type { SavedDataViewProps } from './saved-data';

const nothing = (): void => {};

/** The words of the list and its foot, each element's on a line of its own. */
function drawn(state: Partial<SavedDataViewProps>): string[] {
  const html = renderToString(
    h(SavedDataView, {
      saved: [],
      planRunning: false,
      asking: false,
      removed: [],
      onAsk: nothing,
      onKeep: nothing,
      onRemove: nothing,
      ...state,
    }),
  );
  return html
    .replace(/<svg.*?<\/svg>/gs, '')
    .split(/<[^>]*>/)
    .filter((words) => words !== '');
}

const [licenceKey] = kept;
if (licenceKey?.key !== 'odt.license') throw new Error('The licence key is not the first thing on the list');

describe('the list of what is saved in the browser', () => {
  it('names each thing and why it is kept, before the browser can say which of them it has', () => {
    const words = drawn({ saved: undefined });
    for (const { why } of kept) expect(words).toContain(why);
    expect(words.filter((word) => /^(?:Not saved|Saved)$/.test(word))).toEqual([]);
    expect(words.at(-1)).toBe('Remove all of it');
  });

  it('marks what is saved and what is not', () => {
    const words = drawn({ saved: [licenceKey] });
    expect(words.filter((word) => /^(?:Not saved|Saved)$/.test(word))).toEqual(['Saved', 'Not saved', 'Not saved', 'Not saved']);
  });

  it('offers nothing to remove where nothing is saved', () => {
    const words = drawn({});
    expect(words.at(-1)).toBe('Nothing is saved in this browser now.');
    expect(words).not.toContain('Remove all of it');
  });

  it('warns before the paid part goes, and only when there is one to lose', () => {
    const paidPart = /^The paid part of the tools ends/;
    expect(drawn({ saved: [licenceKey], asking: true, planRunning: true }).some((word) => paidPart.test(word))).toBe(true);
    expect(drawn({ saved: [licenceKey], asking: true }).some((word) => paidPart.test(word))).toBe(false);
  });

  it('says what was removed', () => {
    expect(drawn({ removed: kept }).join('')).toContain(
      'Removed: your licence key, your Batch Replace list and options, the currency you chose and the country you are in.',
    );
  });
});
