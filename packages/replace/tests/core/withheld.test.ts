import { describe, expect, it } from 'vitest';
import type { ScopeOptions } from '../../src/core/contract';
import { compileRules } from '../../src/core/matcher';
import { createFileSession, type FileSession, type PartResult } from '../../src/core/session';
import type { MatchLocation, Rule } from '../../src/types';
import { options, rule } from './helpers';

const BODY: MatchLocation = { kind: 'body', label: 'Body' };
const ACME = [rule('Acme', 'Nova')];

function fileSession(rules: Rule[], excluded: readonly number[] = []): FileSession {
  return createFileSession(compileRules(rules, options()), options(), (id) => !excluded.includes(id));
}

/** Runs one part whose whole source is the text of a single scope with the given options. */
function part(file: FileSession, src: string, scope: ScopeOptions): PartResult {
  const session = file.open('part.xml', src);
  const builder = session.scope(BODY, scope);
  builder.text({ start: 0, end: src.length, text: src });
  builder.close();
  return session.finish();
}

function messages(result: PartResult): string[] {
  return result.issues.map((issue) => `${issue.code}: ${issue.message}`);
}

describe('a fixed scope', () => {
  it('offers nothing and writes nothing, and says why once', () => {
    const result = part(fileSession(ACME), 'Acme and Acme', { fixed: 'it names a field' });
    expect(result.matches).toEqual([]);
    expect(result.src).toBe('Acme and Acme');
    expect(messages(result)).toEqual(['left-unchanged: "Acme" in Body was left unchanged: it names a field.']);
  });

  it('says nothing when no rule would change its text', () => {
    const result = part(fileSession([rule('Acme', 'Acme')]), 'Acme', { fixed: 'it names a field' });
    expect(result.issues).toEqual([]);
  });

  it('keeps the copy that echoes it as it is too, without a second report', () => {
    const file = fileSession(ACME);
    part(file, 'Acme', { group: 'cells', fixed: 'it names a field' });
    const copy = part(file, 'Acme', { echoes: 'cells' });
    expect(copy.src).toBe('Acme');
    expect(copy.matches).toEqual([]);
    expect(copy.issues).toEqual([]);
  });
});

describe('a scope with a limit on its length', () => {
  const noRoom = (length: number): ScopeOptions => ({ limit: { length, reason: 'there is no room for more' } });

  it('offers and writes a match that keeps the text within it', () => {
    const result = part(fileSession([rule('Acme', 'Nova1')]), 'Acme Ltd', noRoom(9));
    expect(result.src).toBe('Nova1 Ltd');
    expect(result.issues).toEqual([]);
  });

  it('holds back a match that would take the text past it, and reports it', () => {
    const result = part(fileSession([rule('Acme', 'Nova1')]), 'Acme Ltd', noRoom(8));
    expect(result.matches).toEqual([]);
    expect(result.src).toBe('Acme Ltd');
    expect(messages(result)).toEqual(['left-unchanged: "Acme" in Body was left unchanged: there is no room for more.']);
  });

  it('counts what the matches before it add', () => {
    // Nine characters, and room for three more: the first match takes two of them.
    const result = part(fileSession([rule('Acme', 'Nova12')]), 'Acme Acme', noRoom(12));
    expect(result.matches).toHaveLength(1);
    expect(result.src).toBe('Nova12 Acme');
    expect(result.issues).toHaveLength(1);
  });

  it('does not count on a match that shortens the text, which may not be kept', () => {
    // Both written would come to 18 characters, but the second alone to 23.
    const rules = [rule('Pvt Ltd', 'Co'), rule('Acme', 'Acme Group')];
    const result = part(fileSession(rules), 'Pvt Ltd then Acme', noRoom(18));
    expect(result.matches.map((match) => match.found)).toEqual(['Pvt Ltd']);
    expect(result.src).toBe('Co then Acme');
    expect(messages(result)).toEqual(['left-unchanged: "Acme" in Body was left unchanged: there is no room for more.']);
  });

  it('lets a text that is already too long get shorter, not longer', () => {
    const rules = [rule('Pvt Ltd', 'Co'), rule('Acme', 'Acme Group')];
    const result = part(fileSession(rules), 'Pvt Ltd then Acme', noRoom(10));
    expect(result.src).toBe('Co then Acme');
  });

  it('measures text the way the format says it is written', () => {
    // An ampersand counts twice, as in a page header that writes it "&&".
    const measure = (text: string): number => text.length + text.split('&').length - 1;
    const limit = { length: 4, reason: 'there is no room for more', measure };
    expect(part(fileSession([rule('Acme', 'A&B')]), 'Acme', { limit }).src).toBe('A&amp;B');
    expect(part(fileSession([rule('Acme', 'A&&B')]), 'Acme', { limit }).src).toBe('Acme');
  });
});
