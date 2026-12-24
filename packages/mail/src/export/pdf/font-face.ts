import * as fontkit from 'fontkit/core';
import { TTFFont } from 'fontkit/formats/TTFFont';
import { ArabicShaper } from 'fontkit/shapers/ArabicShaper';
import { HangulShaper } from 'fontkit/shapers/HangulShaper';
import { HebrewShaper } from 'fontkit/shapers/HebrewShaper';
import { IndicShaper } from 'fontkit/shapers/IndicShaper';
import { MyanmarShaper } from 'fontkit/shapers/MyanmarShaper';
import { ThaiShaper } from 'fontkit/shapers/ThaiShaper';
import { UniversalShaper } from 'fontkit/shapers/UniversalShaper';
import { MailExportError } from '../errors';

// Only what is registered here ends up in a bundle: the TrueType/OpenType reader, and the shapers
// that scripts with joining, reordering or stacking marks need. WOFF2 would add a Brotli decoder
// and still could not be subset.
fontkit.registerFormat(TTFFont);
const SHAPERS = [ArabicShaper, HangulShaper, HebrewShaper, IndicShaper, MyanmarShaper, ThaiShaper, UniversalShaper];
for (const shaper of SHAPERS) fontkit.registerShaper(shaper);

/** A parsed font file, shared by every PDF made with it. */
export interface FontFace {
  readonly kit: fontkit.Font;
  /** Turns font units into thousandths of the font size, the unit of PDF glyph metrics. */
  readonly scale: number;
  /** PostScript (CFF) outlines rather than TrueType ones; they are embedded differently. */
  readonly cff: boolean;
}

const SPACE = 0x20;
const faces = new WeakMap<Uint8Array, FontFace>();

/**
 * Parses a font file. The result is remembered for the byte array, so a font handed over again
 * and again is parsed once. Throws MailExportError `bad-font` unless the file is a TrueType or
 * OpenType font that can be subset.
 */
export function loadFontFace(bytes: Uint8Array): FontFace {
  const known = faces.get(bytes);
  if (known !== undefined) return known;
  let face: FontFace;
  try {
    const kit = fontkit.create(bytes);
    if (kit === null || kit.type !== 'TTF') throw new Error('not a single font');
    // A trial subset now turns a font that cannot be subset (CFF2 outlines, say) into one clear
    // error, instead of a failure in every message later.
    const trial = kit.createSubset();
    trial.includeGlyph(kit.glyphForCodePoint(SPACE));
    // A bare CFF table starts with its major version, 1; an sfnt wrapper never does.
    face = { kit, scale: 1000 / kit.unitsPerEm, cff: trial.encode()[0] === 1 };
  } catch (cause) {
    const problem = 'A font is not a TrueType or OpenType file (.ttf or .otf) that can be embedded';
    throw new MailExportError('bad-font', problem, { cause });
  }
  faces.set(bytes, face);
  return face;
}
