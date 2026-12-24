import { describe, expect, it } from 'vitest';
import { compileRules } from '../../src/core/matcher';
import { createFileSession, type FileSession } from '../../src/core/session';
import type { MatchLocation, Rule } from '../../src/types';
import { apply, options, rule, scan, scopeTexts, walk } from './helpers';

const RENAME = [rule('Acme Pvt Ltd', 'Nova Technologies')];
const ACME = [rule('Acme', 'Nova')];
const REGEX = { regex: true };
const BODY: MatchLocation = { kind: 'body', label: 'Body' };

function fileSession(rules: Rule[], excluded: readonly number[] = []): FileSession {
  return createFileSession(compileRules(rules, options()), options(), (id) => !excluded.includes(id));
}

describe('a phrase stored in pieces', () => {
  it('is written whole into the slot that held its first character', () => {
    const src = '<doc><p><r><b/><t>Acme</t></r><r><t> Pvt Ltd</t></r></p></doc>';
    const result = apply(src, RENAME);
    expect(result.src).toBe('<doc><p><r><b/><t>Nova Technologies</t></r><r><t></t></r></p></doc>');
    expect(result.applied).toBe(1);
    expect(result.matches).toEqual([
      {
        id: 0,
        rule: 0,
        part: 'part.xml',
        where: { kind: 'body', label: 'Paragraph 1' },
        before: '',
        found: 'Acme Pvt Ltd',
        after: '',
        replacement: 'Nova Technologies',
        mixedFormatting: true,
        occurrences: 1,
      },
    ]);
  });

  it.each([
    [['Acme', ' Pvt Ltd']],
    [['Ac', 'me Pvt', ' Ltd']],
    [['A', 'cme', ' Pvt ', 'Ltd']],
    [['Acme', ' ', 'Pvt', ' ', 'Ltd']],
    [['', 'Acme Pvt', '', ' Lt', 'd']],
  ])('is found and replaced when split as %j', (pieces) => {
    const run = (text: string): string => `<r><i/><t>${text}</t></r>`;
    const result = apply(`<p>${pieces.map(run).join('')}</p>`, RENAME);
    const first = pieces.findIndex((piece) => piece !== '');
    const written = pieces.map((_piece, index) => (index === first ? 'Nova Technologies' : ''));
    expect(result.src).toBe(`<p>${written.map(run).join('')}</p>`);
    expect(result.matches.map((match) => match.mixedFormatting)).toEqual([true]);
  });

  it('keeps the unmatched text of every slot it touches', () => {
    const result = apply('<p><t>We are Ac</t><b/><t>me Pvt</t><i/><t> Ltd now</t></p>', RENAME);
    expect(result.src).toBe(
      '<p><t>We are Nova Technologies</t><b/><t></t><i/><t xml:space="preserve"> now</t></p>',
    );
    expect(result.matches[0]).toMatchObject({ before: 'We are ', after: ' now', mixedFormatting: true });
  });

  it('does not call a match inside one slot mixed', () => {
    const result = apply('<p><t>Acme Pvt Ltd</t><t> and friends</t></p>', RENAME);
    expect(result.matches[0].mixedFormatting).toBe(false);
    expect(result.src).toBe('<p><t>Nova Technologies</t><t> and friends</t></p>');
  });

  it('leaves an empty slot inside the match as it is', () => {
    expect(apply('<p><t>Ac</t><t></t><t>me</t></p>', ACME).src).toBe('<p><t>Nova</t><t></t><t></t></p>');
  });

  it('never writes into a slot that holds no character, even when it comes first in the match', () => {
    const src = '<p><tab/><t></t><t>Acme</t></p>';
    const part = fileSession([rule('\\tAcme', 'Nova', REGEX)]).open('part.xml', src);
    const scope = part.scope(BODY);
    scope.char(3, 9, '\t');
    scope.text({ start: 12, end: 12, text: '' });
    scope.text({ start: 19, end: 23, text: 'Acme' });
    scope.close();
    const result = part.finish();
    expect(result.src).toBe('<p><t></t><t>Nova</t></p>');
    expect(result.matches[0].mixedFormatting).toBe(false);
  });

  it('removes the matched text when the replacement is empty', () => {
    expect(apply('<p><t>Acme </t><t>Pvt Ltd</t></p>', [rule('Acme Pvt ', '')]).src).toBe(
      '<p><t></t><t>Ltd</t></p>',
    );
  });
});

describe('several matches', () => {
  it('rewrites a slot once however many matches touch it', () => {
    const result = apply('<p><t>Acme, Acme and Ac</t><t>me</t></p>', ACME);
    expect(result.src).toBe('<p><t>Nova, Nova and Nova</t><t></t></p>');
    expect(result.matches.map((match) => [match.id, match.mixedFormatting])).toEqual([
      [0, false],
      [1, false],
      [2, true],
    ]);
    expect(result.applied).toBe(3);
  });

  it('handles a slot that ends one match and starts the next', () => {
    expect(apply('<p><t>Ac</t><t>me Ac</t><t>me</t></p>', ACME).src).toBe(
      '<p><t>Nova</t><t xml:space="preserve"> Nova</t><t></t></p>',
    );
  });

  it('writes only the matches that are not excluded', () => {
    const src = '<p><t>Acme, Acme and Ac</t><t>me</t></p>';
    expect(apply(src, ACME, {}, [1]).src).toBe('<p><t>Nova, Acme and Nova</t><t></t></p>');
    expect(apply(src, ACME, {}, [0, 2]).src).toBe('<p><t>Acme, Nova and Ac</t><t>me</t></p>');
    const none = apply(src, ACME, {}, [0, 1, 2]);
    expect(none.src).toBe(src);
    expect(none.applied).toBe(0);
    expect(none.matches).toHaveLength(3);
  });

  it('applies rules of different kinds to one paragraph', () => {
    const rules = [rule('Acme', 'Nova'), rule('\\d{4}', '2027', REGEX), rule('Bob', 'Alice')];
    const result = apply('<p><t>Bob joined Ac</t><t>me in 20</t><t>19</t></p>', rules);
    expect(result.src).toBe('<p><t>Alice joined Nova</t><t xml:space="preserve"> in 2027</t><t></t></p>');
    expect(result.matches.map((match) => match.rule)).toEqual([2, 0, 1]);
  });
});

describe('one-character elements', () => {
  it('removes an element inside a match', () => {
    const result = apply('<p><t>Acme</t><tab/><t>Ltd</t></p>', [rule('Acme\\s+Ltd', 'Nova', REGEX)]);
    expect(result.src).toBe('<p><t>Nova</t><t></t></p>');
    expect(result.matches[0]).toMatchObject({ found: 'Acme\tLtd', mixedFormatting: true });
  });

  it('removes elements at both edges of a match, and writes into the first slot', () => {
    const result = apply('<p><t>a</t><tab/><t>Acme</t><br/><t>b</t></p>', [rule('\\tAcme\\n', 'Nova', REGEX)]);
    expect(result.src).toBe('<p><t>a</t><t>Nova</t><t>b</t></p>');
    expect(result.matches[0]).toMatchObject({ before: 'a', found: '\tAcme\n', after: 'b', mixedFormatting: false });
  });

  it('matches an element by the character it stands for', () => {
    const result = apply('<p><t>Acme</t><nbh/><t>Nova</t></p>', [rule('Acme\u2011Nova', 'Merged')]);
    expect(result.src).toBe('<p><t>Merged</t><t></t></p>');
  });

  it('drops a match that covers no slot character', () => {
    const src = '<p><t>a</t><tab/><tab/><t>b</t><br/></p>';
    const result = apply(src, [rule('\\s+', ' ', REGEX)]);
    expect(result.matches).toEqual([]);
    expect(result.src).toBe(src);
  });

  it('keeps an element the match does not cover', () => {
    expect(apply('<p><tab/><t>Acme</t><br/><t>Acme</t><tab/></p>', ACME).src).toBe(
      '<p><tab/><t>Nova</t><br/><t>Nova</t><tab/></p>',
    );
  });
});

describe('elements that show nothing', () => {
  it('removes one strictly inside a match', () => {
    const result = apply('<p><t>co</t><soft/><t>operate</t></p>', [rule('cooperate', 'collaborate')]);
    expect(result.src).toBe('<p><t>collaborate</t><t></t></p>');
    expect(result.matches[0].found).toBe('cooperate');
  });

  it('keeps one at either edge of a match', () => {
    expect(apply('<p><soft/><t>Acme</t><soft/><t> x</t></p>', ACME).src).toBe(
      '<p><soft/><t>Nova</t><soft/><t> x</t></p>',
    );
    expect(apply('<p><t>x </t><soft/><t>Ac</t><soft/><t>me</t><soft/></p>', ACME).src).toBe(
      '<p><t>x </t><soft/><t>Nova</t><t></t><soft/></p>',
    );
  });

  it('removes several in a row inside a match, and keeps one after the last match', () => {
    expect(apply('<p><t>Ac</t><soft/><soft/><t>me and Acme</t><soft/></p>', ACME).src).toBe(
      '<p><t>Nova</t><t xml:space="preserve"> and Nova</t><soft/></p>',
    );
  });
});

describe('boundaries', () => {
  it('lets no match cross one, and cuts the context there', () => {
    const src = '<p><t>Acme</t><pic/><t> Pvt Ltd and Acme Pvt Ltd here</t><pic/><t>after</t></p>';
    const result = apply(src, RENAME);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0]).toMatchObject({ before: ' Pvt Ltd and ', found: 'Acme Pvt Ltd', after: ' here' });
    expect(result.src).toBe(
      '<p><t>Acme</t><pic/><t xml:space="preserve"> Pvt Ltd and Nova Technologies here</t><pic/><t>after</t></p>',
    );
  });
});

describe('xml:space', () => {
  const spaced = [rule('Acme', 'Nova ')];

  it('is added to an unprefixed tag whose new text ends in white space', () => {
    expect(apply('<p><t>Acme</t><t>Ltd</t></p>', spaced).src).toBe(
      '<p><t xml:space="preserve">Nova </t><t>Ltd</t></p>',
    );
  });

  it('is added to a prefixed tag, before its other attributes', () => {
    expect(apply('<w:p><w:r><w:t>Acme</w:t></w:r></w:p>', spaced).src).toBe(
      '<w:p><w:r><w:t xml:space="preserve">Nova </w:t></w:r></w:p>',
    );
    expect(apply('<w:p><w:t w:id="1" >Acme</w:t></w:p>', spaced).src).toBe(
      '<w:p><w:t xml:space="preserve" w:id="1" >Nova </w:t></w:p>',
    );
  });

  it('is added for white space at the start, and for a tab or line break', () => {
    expect(apply('<p><t>Acme</t></p>', [rule('Acme', ' Nova')]).src).toBe(
      '<p><t xml:space="preserve"> Nova</t></p>',
    );
    expect(apply('<p><t>Acme</t></p>', [rule('Acme', 'Nova\t')]).src).toBe(
      '<p><t xml:space="preserve">Nova\t</t></p>',
    );
  });

  it('is not added when the tag already has it', () => {
    expect(apply('<p><t xml:space="preserve">Acme</t></p>', spaced).src).toBe(
      '<p><t xml:space="preserve">Nova </t></p>',
    );
    expect(apply("<p><t a='1' xml:space = 'preserve'>Acme</t></p>", spaced).src).toBe(
      "<p><t a='1' xml:space = 'preserve'>Nova </t></p>",
    );
  });

  it('is not added when the new text has no white space at its ends', () => {
    expect(apply('<p><t>Acme Ltd</t></p>', [rule('Acme', 'Nova Tech')]).src).toBe('<p><t>Nova Tech Ltd</t></p>');
    expect(apply('<p><t>Acme</t></p>', [rule('Acme', '\u00A0Nova\u00A0')]).src).toBe(
      '<p><t>\u00A0Nova\u00A0</t></p>',
    );
  });

  it('is added once to a tag whose text is in two slots', () => {
    expect(apply('<p><t>Acme <!-- note -->Acme</t></p>', [rule('Acme', ' Nova ')]).src).toBe(
      '<p><t xml:space="preserve"> Nova  <!-- note --> Nova </t></p>',
    );
  });
});

describe('writing text back', () => {
  it('escapes the replacement for element content', () => {
    expect(apply('<p><t>Acme &amp; Co</t></p>', [rule('Acme & Co', 'A<B & C>D')]).src).toBe(
      '<p><t>A&lt;B &amp; C&gt;D</t></p>',
    );
  });

  it('does not rewrite a slot no match touches, however its text is written', () => {
    const src = '<p><t>&#65;cme&apos;s &#x4c;td</t><t>Beta</t><t>&#65;cme</t></p>';
    expect(apply(src, [rule('Beta', 'Gamma')]).src).toBe(
      '<p><t>&#65;cme&apos;s &#x4c;td</t><t>Gamma</t><t>&#65;cme</t></p>',
    );
    expect(apply(src, [rule("cme's", 'CME')]).src).toBe('<p><t>ACME Ltd</t><t>Beta</t><t>&#65;cme</t></p>');
  });

  it('uses the encoder a slot brings, as for an attribute value', () => {
    const src = '<doc><a id="1" href="https://acme.example/?a=1&amp;b=&quot;x&quot;" rel="x"/></doc>';
    const result = apply(src, [rule('acme.example', 'no"va<>.example')]);
    expect(result.src).toBe(
      '<doc><a id="1" href="https://no&quot;va&lt;&gt;.example/?a=1&amp;b=&quot;x&quot;" rel="x"/></doc>',
    );
    expect(result.matches[0]).toMatchObject({ where: { kind: 'link', label: 'Link' }, before: 'https://' });
  });

  it('accepts slots whose reading order is not their source order', () => {
    const src = '<x><t>Pvt Ltd</t><t>Acme </t></x>';
    const part = fileSession(RENAME).open('part.xml', src);
    const scope = part.scope(BODY);
    scope.text({ start: 20, end: 25, text: 'Acme ' });
    scope.text({ start: 6, end: 13, text: 'Pvt Ltd' });
    scope.close();
    expect(part.finish().src).toBe('<x><t></t><t>Nova Technologies</t></x>');
  });
});

describe('reported matches', () => {
  it('carry up to 60 characters of context on each side', () => {
    const result = scan(`<p><t>${'a'.repeat(70)}Acme${'b'.repeat(70)}</t></p>`, ACME);
    expect(result.matches[0]).toMatchObject({ before: 'a'.repeat(60), found: 'Acme', after: 'b'.repeat(60) });
  });

  it('show tabs and line breaks in the context as single spaces, and the found text as it is', () => {
    const src = '<p><t>one</t><tab/><t>two&#13;&#10;</t><br/><t>Acme</t><tab/><t>Ltd</t><br/><t>three</t></p>';
    const result = scan(src, [rule('Acme\\tLtd', 'Nova', REGEX)]);
    expect(result.matches[0]).toMatchObject({ before: 'one two  ', found: 'Acme\tLtd', after: ' three' });
  });

  it('never start or end the context on half a surrogate pair', () => {
    const before = scan(`<p><t>😀${'a'.repeat(59)}Acme</t></p>`, ACME);
    expect(before.matches[0].before).toBe('a'.repeat(59));
    const after = scan(`<p><t>Acme${'a'.repeat(59)}😀</t></p>`, ACME);
    expect(after.matches[0].after).toBe('a'.repeat(59));
    const whole = scan(`<p><t>😀${'a'.repeat(58)}Acme${'a'.repeat(58)}😀</t></p>`, ACME);
    expect(whole.matches[0]).toMatchObject({ before: `😀${'a'.repeat(58)}`, after: `${'a'.repeat(58)}😀` });
  });

  it('keep the location their scope was closed with, even if the walker reuses the object', () => {
    const src = '<x><t>Acme</t><t>Acme</t></x>';
    const part = fileSession(ACME).open('part.xml', src);
    const where: MatchLocation = { kind: 'cell', label: 'Sheet1!A1' };
    const first = part.scope(where);
    first.text({ start: 6, end: 10, text: 'Acme' });
    first.close();
    where.label = 'Sheet1!A2';
    const second = part.scope(where);
    second.text({ start: 17, end: 21, text: 'Acme' });
    second.close();
    expect(part.finish().matches.map((match) => match.where.label)).toEqual(['Sheet1!A1', 'Sheet1!A2']);
  });

  it('carry the occurrences of their scope', () => {
    const result = scan('<doc><p n="3"><t>Acme</t></p><p><t>Acme</t></p></doc>', ACME);
    expect(result.matches.map((match) => match.occurrences)).toEqual([3, 1]);
  });

  it('are numbered by the order their scopes close, then by position', () => {
    const src = '<doc><p><t>Acme outer, Acme again</t><p><t>Acme inner</t></p></p><p><t>Acme last</t></p></doc>';
    const result = scan(src, ACME);
    expect(result.matches.map((match) => [match.id, match.where.label, match.after])).toEqual([
      [0, 'Paragraph 2', ' inner'],
      [1, 'Paragraph 1', ' outer, Acme again'],
      [2, 'Paragraph 1', ' again'],
      [3, 'Paragraph 3', ' last'],
    ]);
  });

  it('are the same when scanning and when applying', () => {
    const src = '<doc><p><t>Acme and Ac</t><t>me</t></p><alt><p><t>Acme</t></p><fallback><p><t>Acme</t></p></fallback></alt></doc>';
    const scanned = scan(src, ACME);
    expect(scanned.src).toBe(src);
    expect(scanned.applied).toBe(0);
    expect(apply(src, ACME).matches).toEqual(scanned.matches);
    expect(apply(src, ACME, {}, [1]).matches).toEqual(scanned.matches);
  });

  it('continue their numbering from one part to the next', () => {
    const file = fileSession(ACME, [2]);
    const first = file.open('a.xml', '<p><t>Acme Acme</t></p>');
    walk(first);
    expect(first.finish().matches.map((match) => [match.id, match.part])).toEqual([
      [0, 'a.xml'],
      [1, 'a.xml'],
    ]);
    const second = file.open('b.xml', '<p><t>Acme Acme</t></p>');
    walk(second);
    const result = second.finish();
    expect(result.matches.map((match) => [match.id, match.part])).toEqual([
      [2, 'b.xml'],
      [3, 'b.xml'],
    ]);
    expect(result.src).toBe('<p><t>Acme Nova</t></p>');
  });

  it('leave out a match that would change nothing, which still shields its text from other rules', () => {
    const fixCase = apply('<p><t>Acme, acme and AC</t><t>ME</t></p>', [rule('acme', 'Acme')]);
    expect(fixCase.matches.map((match) => match.found)).toEqual(['acme', 'ACME']);
    expect(fixCase.src).toBe('<p><t>Acme, Acme and Acme</t><t></t></p>');

    const shielded = apply('<p><b/><t>Acme</t><t> Pvt Ltd and Acme</t></p>', [
      rule('Acme Pvt Ltd', 'Acme Pvt Ltd'),
      rule('Acme', 'Nova'),
    ]);
    expect(shielded.matches.map((match) => match.id)).toEqual([0]);
    expect(shielded.src).toBe('<p><b/><t>Acme</t><t xml:space="preserve"> Pvt Ltd and Nova</t></p>');
  });
});

describe('alternates', () => {
  const mirrored =
    '<doc><p><t>About Acme Ltd</t><alt><choice><p><t>Acme Ltd</t></p></choice>' +
    '<fallback><p><r><t>Acme</t></r><r><t> Ltd</t></r></p></fallback></alt></p></doc>';
  const rules = [rule('Acme Ltd', 'Nova')];

  it('report a fallback that holds the same text once, with the preferred branch', () => {
    const result = scan(mirrored, rules);
    expect(result.matches.map((match) => [match.id, match.where.label])).toEqual([
      [0, 'Paragraph 2'],
      [1, 'Paragraph 1'],
    ]);
  });

  it('replace the fallback in step with the preferred branch', () => {
    expect(apply(mirrored, rules).src).toBe(
      '<doc><p><t>About Nova</t><alt><choice><p><t>Nova</t></p></choice>' +
        '<fallback><p><r><t>Nova</t></r><r><t></t></r></p></fallback></alt></p></doc>',
    );
    expect(apply(mirrored, rules).applied).toBe(2);
    expect(apply(mirrored, rules, {}, [0]).src).toBe(mirrored.replace('About Acme Ltd', 'About Nova'));
    expect(apply(mirrored, rules, {}, [1]).src).toBe(
      '<doc><p><t>About Acme Ltd</t><alt><choice><p><t>Nova</t></p></choice>' +
        '<fallback><p><r><t>Nova</t></r><r><t></t></r></p></fallback></alt></p></doc>',
    );
  });

  it('pair the scopes of the two branches in order', () => {
    const src =
      '<alt><choice><p><t>Acme</t></p><p><t>none</t></p><p><t>Beta Acme</t></p></choice>' +
      '<fallback><p><t>Acme</t></p><p><t>none</t></p><p><t>Beta Acme</t></p></fallback></alt>';
    expect(scan(src, ACME).matches.map((match) => match.id)).toEqual([0, 1]);
    expect(scopeTexts(apply(src, ACME, {}, [0]).src)).toEqual([
      'Acme',
      'none',
      'Beta Nova',
      'Acme',
      'none',
      'Beta Nova',
    ]);
  });

  it.each([
    ['another text', '<p><t>Acme Ltd</t></p>', '<p><t>Acme Ltd.</t></p>'],
    ['more scopes', '<p><t>Acme Ltd</t></p>', '<p><t>Acme Ltd</t></p><p><t>x</t></p>'],
    ['the same texts in another order', '<p><t>Acme Ltd</t></p><p><t>x</t></p>', '<p><t>x</t></p><p><t>Acme Ltd</t></p>'],
  ])('treat a fallback with %s as content of its own', (_what, preferred, fallback) => {
    const src = `<alt><choice>${preferred}</choice><fallback>${fallback}</fallback></alt>`;
    const result = apply(src, rules, {}, [0]);
    expect(result.matches.map((match) => match.id)).toEqual([0, 1]);
    expect(result.src).toBe(`<alt><choice>${preferred}</choice><fallback>${fallback.replace('Acme Ltd', 'Nova')}</fallback></alt>`);
  });

  it('treat alternates without a fallback as ordinary content', () => {
    const src = '<alt><choice><p><t>Acme</t></p></choice></alt>';
    expect(apply(src, ACME).src).toBe('<alt><choice><p><t>Nova</t></p></choice></alt>');
  });

  it('nest: a mirrored inner fallback does not count as content of the outer branch', () => {
    const src =
      '<alt><choice><p><t>Acme one</t></p>' +
      '<alt><choice><p><t>Acme two</t></p></choice><fallback><p><t>Acme two</t></p></fallback></alt></choice>' +
      '<fallback><p><t>Acme one</t></p><p><t>Acme two</t></p></fallback></alt>';
    expect(scan(src, ACME).matches.map((match) => [match.id, match.after])).toEqual([
      [0, ' one'],
      [1, ' two'],
    ]);
    expect(scopeTexts(apply(src, ACME).src)).toEqual(['Nova one', 'Nova two', 'Nova two', 'Nova one', 'Nova two']);
    expect(scopeTexts(apply(src, ACME, {}, [1]).src)).toEqual([
      'Nova one',
      'Acme two',
      'Acme two',
      'Nova one',
      'Acme two',
    ]);
  });

  it('nest: an inner fallback of its own makes the outer branches differ', () => {
    const src =
      '<alt><choice><p><t>Acme one</t></p>' +
      '<alt><choice><p><t>Acme two</t></p></choice><fallback><p><t>Acme 2</t></p></fallback></alt></choice>' +
      '<fallback><p><t>Acme one</t></p><p><t>Acme two</t></p></fallback></alt>';
    expect(scan(src, ACME).matches.map((match) => [match.id, match.after])).toEqual([
      [0, ' one'],
      [1, ' two'],
      [2, ' 2'],
      [3, ' one'],
      [4, ' two'],
    ]);
  });

  it('nest: a fallback that mirrors follows its counterpart through an inner mirror', () => {
    const src =
      '<alt><choice><p><t>Acme</t></p></choice>' +
      '<fallback><alt><choice><p><t>Acme</t></p></choice><fallback><p><t>Acme</t></p></fallback></alt></fallback></alt>';
    expect(scan(src, ACME).matches).toHaveLength(1);
    expect(scopeTexts(apply(src, ACME).src)).toEqual(['Nova', 'Nova', 'Nova']);
    expect(apply(src, ACME, {}, [0]).src).toBe(src);
  });

  it('refuse a fallback or an end that no alternates were begun for', () => {
    const part = fileSession(ACME).open('part.xml', '');
    expect(() => part.fallbackBranch()).toThrow();
    expect(() => part.endAlternates()).toThrow();
  });
});

describe('echoes', () => {
  it('replace a cached copy in step with the scope it copies, and do not report it', () => {
    const src =
      '<doc><p group="cells"><t>Acme</t></p><p group="cells"><t>Beta</t></p>' +
      '<p echoes="cells"><t>Ac</t><t>me</t></p><p echoes="cells"><t>Gamma Acme</t></p></doc>';
    const scanned = scan(src, ACME);
    expect(scanned.matches.map((match) => [match.id, match.where.label])).toEqual([
      [0, 'Paragraph 1'],
      [1, 'Paragraph 4'],
    ]);
    expect(scopeTexts(apply(src, ACME).src)).toEqual(['Nova', 'Beta', 'Nova', 'Gamma Nova']);
    expect(apply(src, ACME).applied).toBe(2);
    expect(scopeTexts(apply(src, ACME, {}, [0]).src)).toEqual(['Acme', 'Beta', 'Acme', 'Gamma Nova']);
  });

  it('pair equal texts off in order, and share the first when there are more echoes than scopes', () => {
    const src =
      '<doc><p group="g"><t>Acme</t></p><p group="g"><t>Acme</t></p>' +
      '<p echoes="g"><t>Acme</t></p><p echoes="g"><t>Acme</t></p><p echoes="g"><t>Acme</t></p></doc>';
    expect(scan(src, ACME).matches.map((match) => match.id)).toEqual([0, 1]);
    expect(scopeTexts(apply(src, ACME, {}, [0]).src)).toEqual(['Acme', 'Nova', 'Acme', 'Nova', 'Acme']);
    expect(scopeTexts(apply(src, ACME, {}, [1]).src)).toEqual(['Nova', 'Acme', 'Nova', 'Acme', 'Nova']);
  });

  it('give a scope that closed after the first echoes to the next echo', () => {
    const src =
      '<doc><p group="g"><t>Acme</t></p><p echoes="g"><t>Acme</t></p><p echoes="g"><t>Acme</t></p>' +
      '<p group="g"><t>Acme</t></p><p echoes="g"><t>Acme</t></p></doc>';
    expect(scopeTexts(apply(src, ACME, {}, [0]).src)).toEqual(['Acme', 'Acme', 'Acme', 'Nova', 'Nova']);
  });

  it('treat an echo with nothing to copy as an ordinary scope', () => {
    const src =
      '<doc><p echoes="g"><t>Acme</t></p><p group="g"><t>Acme</t></p>' +
      '<p echoes="other"><t>Acme</t></p><p group="g"><t>Acme Ltd</t></p><p echoes="g"><t>Acme Inc</t></p></doc>';
    expect(scan(src, ACME).matches.map((match) => match.where.label)).toEqual([
      'Paragraph 1',
      'Paragraph 2',
      'Paragraph 3',
      'Paragraph 4',
      'Paragraph 5',
    ]);
  });

  it('give way to the preferred branch for a fallback that mirrors it', () => {
    const src =
      '<doc><p group="g"><t>Acme</t></p>' +
      '<alt><choice><p><t>Acme</t></p></choice><fallback><p echoes="g"><t>Acme</t></p></fallback></alt></doc>';
    expect(scan(src, ACME).matches.map((match) => match.where.label)).toEqual(['Paragraph 1', 'Paragraph 2']);
    expect(scopeTexts(apply(src, ACME, {}, [0]).src)).toEqual(['Acme', 'Nova', 'Nova']);
    expect(scopeTexts(apply(src, ACME, {}, [1]).src)).toEqual(['Nova', 'Acme', 'Acme']);
  });

  it('copy a scope of an earlier part', () => {
    const file = fileSession(ACME, [1]);
    const data = file.open('data.xml', '<doc><p group="g"><t>Acme one</t></p><p group="g"><t>Acme two</t></p></doc>');
    walk(data);
    expect(data.finish().src).toBe('<doc><p group="g"><t>Nova one</t></p><p group="g"><t>Acme two</t></p></doc>');
    const cache = file.open('cache.xml', '<doc><p echoes="g"><t>Acme two</t></p><p echoes="g"><t>Acme one</t></p></doc>');
    walk(cache);
    const result = cache.finish();
    expect(result.matches).toEqual([]);
    expect(result.applied).toBe(0);
    expect(result.src).toBe('<doc><p echoes="g"><t>Acme two</t></p><p echoes="g"><t>Nova one</t></p></doc>');
  });

  it('leave a copy alone where the copied match cannot be written', () => {
    const src = '<doc><p group="g"><t>a</t><tab/><t>b</t></p><p echoes="g"><t>a\tb</t></p></doc>';
    const result = apply(src, [rule('\\t', ' ', REGEX)]);
    expect(result.matches).toEqual([]);
    expect(result.src).toBe(src);
  });

  it('leave a copy alone where it has no slot for a match that the copied scope could write', () => {
    const src = '<doc><p group="g"><t>a\tb</t></p><p echoes="g"><t>a</t><tab/><t>b</t></p></doc>';
    const result = apply(src, [rule('\\t', ' ', REGEX)]);
    expect(result.matches.map((match) => match.where.label)).toEqual(['Paragraph 1']);
    expect(result.src).toBe('<doc><p group="g"><t>a b</t></p><p echoes="g"><t>a</t><tab/><t>b</t></p></doc>');
  });
});

describe('text left unchanged', () => {
  const keep = '<doc><keep label="Sheet1!B2" reason="it is a table header that formulas refer to by name">Acme Revenue</keep></doc>';

  it('becomes a warning when a rule matches it', () => {
    expect(scan(keep, ACME).issues).toEqual([
      {
        code: 'left-unchanged',
        severity: 'warning',
        message: '"Acme" in Sheet1!B2 was left unchanged: it is a table header that formulas refer to by name.',
        part: 'part.xml',
      },
    ]);
    expect(scan(keep, ACME).matches).toEqual([]);
    expect(apply(keep, ACME).src).toBe(keep);
  });

  it('is not mentioned when no rule matches it, or the rule would change nothing', () => {
    expect(scan(keep, [rule('Beta', 'Nova')]).issues).toEqual([]);
    expect(scan(keep, [rule('acme', 'Acme')]).issues).toEqual([]);
  });
});

describe('misuse', () => {
  it('refuses text for a scope that is closed, and takes a second close as nothing', () => {
    const part = fileSession(ACME).open('part.xml', '<t>Acme</t>');
    const scope = part.scope(BODY);
    scope.text({ start: 3, end: 7, text: 'Acme' });
    scope.close();
    scope.close();
    expect(() => scope.text({ start: 3, end: 7, text: 'Acme' })).toThrow();
    expect(() => scope.boundary()).toThrow();
    expect(part.finish().matches).toHaveLength(1);
  });

  it('ignores a scope that is never closed', () => {
    const part = fileSession(ACME).open('part.xml', '<t>Acme</t>');
    part.scope(BODY).text({ start: 3, end: 7, text: 'Acme' });
    expect(part.finish()).toMatchObject({ matches: [], src: '<t>Acme</t>' });
  });

  it('refuses to write when two scopes claim the same text, and then leaves its echoes alone too', () => {
    const file = fileSession(ACME);
    const part = file.open('part.xml', '<t>Acme</t>');
    for (let twice = 0; twice < 2; twice++) {
      const scope = part.scope(BODY, { group: 'g' });
      scope.text({ start: 3, end: 7, text: 'Acme' });
      scope.close();
    }
    expect(() => part.finish()).toThrow(/collide/);

    const later = file.open('later.xml', '<doc><p echoes="g"><t>Acme</t></p><p><t>Acme</t></p></doc>');
    walk(later);
    const result = later.finish();
    expect(result.src).toBe('<doc><p echoes="g"><t>Acme</t></p><p><t>Nova</t></p></doc>');
    expect(result.matches.map((match) => match.id)).toEqual([2]);
  });

  it('refuses a slot that reaches outside the source, or a space tag that is not a tag', () => {
    const outside = fileSession(ACME).open('part.xml', '<t>Acme</t>');
    const scope = outside.scope(BODY);
    scope.text({ start: 3, end: 70, text: 'Acme' });
    scope.close();
    expect(() => outside.finish()).toThrow();

    const untagged = fileSession([rule('Acme', 'Nova ')]).open('part.xml', '<t>Acme</t>');
    const other = untagged.scope(BODY);
    other.text({ start: 3, end: 7, text: 'Acme', spaceTag: { start: 3, end: 7 } });
    other.close();
    expect(() => untagged.finish()).toThrow();
  });
});
