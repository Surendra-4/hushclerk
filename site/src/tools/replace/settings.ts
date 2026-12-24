import { defaultOptions } from '@odt/replace';
import type { EngineOptions, Rule } from '@odt/replace';
import { isBlank, MAX_RULES } from './rules';

/** What is remembered between visits: the list of changes and the options. Files never are. */
export interface Settings {
  rules: readonly Rule[];
  options: EngineOptions;
}

const STORAGE_KEY = 'odt.replace.settings';

const OPTION_NAMES: readonly (keyof EngineOptions)[] = [
  'keepAllCaps',
  'looseTypography',
  'notesAndComments',
  'documentProperties',
  'linkTargets',
];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function ruleFrom(value: unknown): Rule | undefined {
  if (!isRecord(value)) return undefined;
  const { find, replace, matchCase, wholeWord, regex } = value;
  if (typeof find !== 'string' || typeof replace !== 'string') return undefined;
  return { find, replace, matchCase: matchCase === true, wholeWord: wholeWord === true, regex: regex === true };
}

function optionsFrom(value: unknown): EngineOptions {
  const options = { ...defaultOptions };
  if (!isRecord(value)) return options;
  for (const name of OPTION_NAMES) {
    const stored = value[name];
    if (typeof stored === 'boolean') options[name] = stored;
  }
  return options;
}

/**
 * Reads what `serialiseSettings` wrote. The text has sat in the browser since an earlier visit,
 * perhaps an earlier version of the site, so anything missing or of the wrong shape gives way to
 * the default instead of being trusted.
 */
export function parseSettings(text: string | null): Settings {
  let stored: unknown;
  try {
    stored = text === null ? undefined : JSON.parse(text);
  } catch {
    stored = undefined;
  }
  const record = isRecord(stored) ? stored : {};
  const rules = Array.isArray(record.rules) ? record.rules.flatMap((entry) => ruleFrom(entry) ?? []) : [];
  return { rules: rules.slice(0, MAX_RULES), options: optionsFrom(record.options) };
}

/** The settings as text to keep. Rules with nothing typed are not worth remembering. */
export function serialiseSettings({ rules, options }: Settings): string {
  const kept = rules
    .filter((rule) => !isBlank(rule))
    .map(({ find, replace, matchCase, wholeWord, regex }) => ({ find, replace, matchCase, wholeWord, regex }));
  return JSON.stringify({ rules: kept, options });
}

/** The settings of the last visit, or the defaults where the browser keeps no site data. */
export function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(STORAGE_KEY));
  } catch {
    return parseSettings(null);
  }
}

/** Keeps the settings for the next visit. Where the browser blocks site data they last until the page is closed. */
export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, serialiseSettings(settings));
  } catch {
    // Storage is blocked or full: the visit goes on without it.
  }
}
