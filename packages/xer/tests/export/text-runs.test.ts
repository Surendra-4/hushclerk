import { describe, expect, it } from 'vitest';
import { cleanText, createFontStack, textRuns, type FontCoverage } from '../../src/export/pdf/text-runs';

/** Stand-ins for a text font with the replacement character, an Arabic font and a Chinese one. */
const latin: FontCoverage = { has: (codePoint) => codePoint < 0x370 || codePoint === 0x2026 || codePoint === 0xfffd };
const arabic: FontCoverage = { has: (codePoint) => codePoint >= 0x600 && codePoint <= 0x6ff };
const chinese: FontCoverage = { has: (codePoint) => codePoint >= 0x4e00 && codePoint <= 0x9fff };
const stack = createFontStack([latin, arabic, chinese]);

describe('cleanText', () => {
  it('composes characters, drops invisible ones and makes one space of any white space', () => {
    expect(cleanText('  Cafe\u0301\u00ad \t\n zone\u200b 2\u00a0A  ')).toBe('Caf\u00e9 zone 2 A');
  });
});

describe('textRuns', () => {
  it('draws plain text as one run of the first font', () => {
    expect(textRuns('Pour slab, level 2', stack)).toEqual([{ font: 0, text: 'Pour slab, level 2', shaped: false }]);
  });

  it('draws each character with the first font that has it', () => {
    expect(textRuns('Pour \u57fa\u790e slab', stack)).toEqual([
      { font: 0, text: 'Pour ', shaped: false },
      { font: 2, text: '\u57fa\u790e', shaped: false },
      { font: 0, text: ' slab', shaped: false },
    ]);
  });

  it('draws a placeholder for a character that no font has', () => {
    expect(textRuns('Zone \u2603\u2603 east', stack)).toEqual([{ font: 0, text: 'Zone \ufffd\ufffd east', shaped: false }]);
  });

  it('falls back to a question mark when no font has the replacement character, and to nothing without that', () => {
    const plain: FontCoverage = { has: (codePoint) => codePoint < 0x80 };
    expect(textRuns('A\u2603B', createFontStack([plain]))).toEqual([{ font: 0, text: 'A?B', shaped: false }]);
    const digits: FontCoverage = { has: (codePoint) => codePoint >= 0x30 && codePoint <= 0x39 };
    expect(textRuns('A1B2', createFontStack([digits]))).toEqual([{ font: 0, text: '12', shaped: false }]);
  });

  it('has the shaping engine lay out a letter with a combining mark', () => {
    expect(textRuns('x\u0304', stack)).toEqual([{ font: 0, text: 'x\u0304', shaped: true }]);
  });

  it('puts right-to-left words in drawing order after left-to-right text', () => {
    // Written "Phase 2 <word one> <word two>"; drawn with word two to the left of word one.
    expect(textRuns('Phase 2 \u0645\u0631\u062d\u0644\u0629 \u0627\u0644\u0628\u0646\u0627\u0621', stack)).toEqual([
      { font: 0, text: 'Phase 2 ', shaped: false },
      { font: 1, text: '\u0627\u0644\u0628\u0646\u0627\u0621', shaped: true },
      { font: 0, text: ' ', shaped: false },
      { font: 1, text: '\u0645\u0631\u062d\u0644\u0629', shaped: true },
    ]);
  });

  it('orders a line that starts right to left from the right, keeps a number in order and mirrors brackets', () => {
    // Written: <word> 12 (<letter>). Drawn left to right: "(" letter ") 12 " word.
    expect(textRuns('\u0627\u0644\u0645\u0631\u062d\u0644\u0629 12 (\u0623)', stack)).toEqual([
      { font: 0, text: '(', shaped: false },
      { font: 1, text: '\u0623', shaped: true },
      { font: 0, text: ') 12 ', shaped: false },
      { font: 1, text: '\u0627\u0644\u0645\u0631\u062d\u0644\u0629', shaped: true },
    ]);
  });

  it('keeps the separators inside a number with its digits', () => {
    expect(textRuns('\u062a\u0627\u0631\u064a\u062e 12.5/3', stack)).toEqual([
      { font: 0, text: '12.5/3 ', shaped: false },
      { font: 1, text: '\u062a\u0627\u0631\u064a\u062e', shaped: true },
    ]);
  });

  it('ends a run of joined letters at a zero-width non-joiner', () => {
    expect(textRuns(cleanText('\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645'), stack)).toEqual([
      { font: 1, text: '\u062e\u0648\u0627\u0647\u0645', shaped: true },
      { font: 1, text: '\u0645\u06cc', shaped: true },
    ]);
  });

  it('reverses placeholders that stand for right-to-left letters like any other', () => {
    expect(textRuns('\u05e9\u05dc\u05d5\u05dd 7', stack)).toEqual([{ font: 0, text: '7 \ufffd\ufffd\ufffd\ufffd', shaped: false }]);
  });
});
