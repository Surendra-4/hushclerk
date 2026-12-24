import { defaultOptions } from '@odt/replace';
import type { Rule } from '@odt/replace';
import { describe, expect, it } from 'vitest';
import { parseSettings, serialiseSettings } from './settings';

const ACME: Rule = { find: 'Acme Pvt Ltd', replace: 'Nova Technologies', matchCase: false, wholeWord: true, regex: false };
const BLANK: Rule = { find: '', replace: '', matchCase: false, wholeWord: false, regex: false };

describe('remembered settings', () => {
  it('come back as they were kept', () => {
    const options = { ...defaultOptions, keepAllCaps: false, linkTargets: true };
    expect(parseSettings(serialiseSettings({ rules: [ACME], options }))).toEqual({ rules: [ACME], options });
  });

  it('do not keep rules with nothing typed', () => {
    expect(parseSettings(serialiseSettings({ rules: [BLANK, ACME, BLANK], options: defaultOptions })).rules).toEqual([ACME]);
  });

  it('are the defaults on a first visit', () => {
    expect(parseSettings(null)).toEqual({ rules: [], options: defaultOptions });
  });

  it('fall back to the defaults when what was kept cannot be read', () => {
    for (const kept of ['', 'not json', '42', 'null', '[]', '{"rules":7,"options":"all"}']) {
      expect(parseSettings(kept)).toEqual({ rules: [], options: defaultOptions });
    }
  });

  it('take what is sound from a partly unreadable record', () => {
    const kept = JSON.stringify({
      rules: [{ find: 'Acme', replace: 'Nova', matchCase: 'yes' }, { find: 12, replace: 'x' }, null, 'Acme'],
      options: { keepAllCaps: false, looseTypography: 'sometimes', unknown: true },
    });
    expect(parseSettings(kept)).toEqual({
      rules: [{ find: 'Acme', replace: 'Nova', matchCase: false, wholeWord: false, regex: false }],
      options: { ...defaultOptions, keepAllCaps: false },
    });
  });
});
