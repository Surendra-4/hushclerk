import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { kept } from '../../content/kept';
import { SavedDataView } from './saved-data';
import type { SavedDataViewProps } from './saved-data';

const nothing = (): void => {};

function html(state: Partial<SavedDataViewProps>): string {
  return renderToString(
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
}

/** The words of the list and its foot, each element's on a line of its own. */
function drawn(state: Partial<SavedDataViewProps>): string[] {
  return html(state)
    .replace(/<svg.*?<\/svg>/gs, '')
    .split(/<[^>]*>/)
    .filter((words) => words !== '');
}

const [licenceKey] = kept;
if (licenceKey?.key !== 'odt.license') throw new Error('The licence key is not the first thing on the list');

describe('the list of what is saved in the browser', () => {
  it('offers to keep the choice not to be counted where the site counts, and lists it elsewhere only while it is there', () => {
    const choice = kept.find(({ key }) => key === 'odt.nocount');
    if (choice === undefined) throw new Error('The choice not to be counted is not on the list');
    expect(drawn({ counting: true })).toContain(choice.why);
    expect(drawn({ counting: false })).not.toContain(choice.why);
    // One left from when the site counted can still be seen and removed, and the list does not jump as it goes.
    expect(drawn({ counting: false, saved: [choice] })).toContain(choice.why);
    expect(drawn({ counting: false, removed: [choice] })).toContain(choice.why);
  });

  it('names each thing and why it is kept, before the browser can say which of them it has', () => {
    const words = drawn({ saved: undefined, counting: true });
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
    const paidPart = /^The paid part of the tools is closed in this browser until/;
    expect(drawn({ saved: [licenceKey], asking: true, planRunning: true }).some((word) => paidPart.test(word))).toBe(true);
    expect(drawn({ saved: [licenceKey], asking: true }).some((word) => paidPart.test(word))).toBe(false);
  });

  it('names the part that takes the focus by what it says, and by nothing while it holds the button alone', () => {
    const named = (state: Partial<SavedDataViewProps>): string | undefined => / role="group" aria-label="([^"]*)"/.exec(html(state))?.[1];
    expect(named({ saved: [licenceKey], asking: true })).toBe('Remove all of it from this browser?');
    expect(named({ removed: kept })).toBe('Nothing is saved in this browser now');
    expect(named({ saved: [licenceKey] })).toBeUndefined();
    expect(html({ saved: [licenceKey] })).not.toContain('role="group"');
  });

  it('says what was removed', () => {
    expect(drawn({ removed: kept }).join('')).toContain(
      'Removed: your licence key, your Batch Replace list and options, the currency you chose, the country you are in and your choice not to be counted.',
    );
  });
});
