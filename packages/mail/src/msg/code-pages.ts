/*
 * Windows code page numbers, as MAPI properties and RTF give them, and the names browsers know
 * the same encodings by (the labels of the WHATWG Encoding Standard, which TextDecoder takes).
 */
const ENCODINGS = new Map<number, string>([
  [866, 'ibm866'],
  [874, 'windows-874'],
  [932, 'shift_jis'],
  [936, 'gbk'],
  [949, 'euc-kr'],
  [950, 'big5'],
  [1200, 'utf-16le'],
  [1201, 'utf-16be'],
  [1250, 'windows-1250'],
  [1251, 'windows-1251'],
  [1252, 'windows-1252'],
  [1253, 'windows-1253'],
  [1254, 'windows-1254'],
  [1255, 'windows-1255'],
  [1256, 'windows-1256'],
  [1257, 'windows-1257'],
  [1258, 'windows-1258'],
  [10000, 'macintosh'],
  [10007, 'x-mac-cyrillic'],
  [20127, 'windows-1252'],
  [20866, 'koi8-r'],
  [20932, 'euc-jp'],
  [21866, 'koi8-u'],
  [28591, 'windows-1252'],
  [28592, 'iso-8859-2'],
  [28593, 'iso-8859-3'],
  [28594, 'iso-8859-4'],
  [28595, 'iso-8859-5'],
  [28596, 'iso-8859-6'],
  [28597, 'iso-8859-7'],
  [28598, 'iso-8859-8'],
  [28599, 'windows-1254'],
  [28603, 'iso-8859-13'],
  [28605, 'iso-8859-15'],
  [38598, 'iso-8859-8-i'],
  [50220, 'iso-2022-jp'],
  [50221, 'iso-2022-jp'],
  [50222, 'iso-2022-jp'],
  [51932, 'euc-jp'],
  [51936, 'gbk'],
  [51949, 'euc-kr'],
  [54936, 'gb18030'],
  [65001, 'utf-8'],
]);

/** The code page of an RTF font's `\fcharset`. Charsets 0 to 2 name no code page of their own. */
const FONT_CHARSETS = new Map<number, number>([
  [77, 10000],
  [128, 932],
  [129, 949],
  [134, 936],
  [136, 950],
  [161, 1253],
  [162, 1254],
  [163, 1258],
  [177, 1255],
  [178, 1256],
  [186, 1257],
  [204, 1251],
  [222, 874],
  [238, 1250],
]);

/**
 * The Windows code page of each language that does not write in Windows-1252, by the primary
 * language of a locale id (its low ten bits). Messages older than Unicode keep their text in the
 * code page of the language of the Outlook that wrote them.
 */
const LANGUAGE_CODE_PAGES = new Map<number, number>([
  [0x01, 1256], // Arabic
  [0x02, 1251], // Bulgarian
  [0x05, 1250], // Czech
  [0x08, 1253], // Greek
  [0x0d, 1255], // Hebrew
  [0x0e, 1250], // Hungarian
  [0x11, 932], // Japanese
  [0x12, 949], // Korean
  [0x15, 1250], // Polish
  [0x18, 1250], // Romanian
  [0x19, 1251], // Russian
  [0x1a, 1250], // Croatian, Serbian in Latin script
  [0x1b, 1250], // Slovak
  [0x1c, 1250], // Albanian
  [0x1e, 874], // Thai
  [0x1f, 1254], // Turkish
  [0x20, 1256], // Urdu
  [0x22, 1251], // Ukrainian
  [0x23, 1251], // Belarusian
  [0x24, 1250], // Slovenian
  [0x25, 1257], // Estonian
  [0x26, 1257], // Latvian
  [0x27, 1257], // Lithuanian
  [0x29, 1256], // Persian
  [0x2a, 1258], // Vietnamese
  [0x2c, 1254], // Azerbaijani in Latin script
  [0x2f, 1251], // Macedonian
  [0x3f, 1251], // Kazakh
  [0x40, 1251], // Kyrgyz
  [0x43, 1254], // Uzbek in Latin script
  [0x44, 1251], // Tatar
  [0x50, 1251], // Mongolian
]);

/** Locales whose code page their primary language does not settle: the script or the region does. */
const LOCALE_CODE_PAGES = new Map<number, number>([
  [0x0404, 950], // Chinese, Taiwan
  [0x0804, 936], // Chinese, PRC
  [0x0c04, 950], // Chinese, Hong Kong
  [0x1004, 936], // Chinese, Singapore
  [0x1404, 950], // Chinese, Macao
  [0x0c1a, 1251], // Serbian in Cyrillic script
  [0x1c1a, 1251], // Serbian in Cyrillic script, Bosnia
  [0x082c, 1251], // Azerbaijani in Cyrillic script
  [0x0843, 1251], // Uzbek in Cyrillic script
]);

export const WESTERN_CODE_PAGE = 1252;

/** The Windows code page that text of a Windows locale (an LCID) is written in. */
export function codePageOfLocale(locale: number): number {
  return LOCALE_CODE_PAGES.get(locale) ?? LANGUAGE_CODE_PAGES.get(locale & 0x3ff) ?? WESTERN_CODE_PAGE;
}

const decoders = new Map<string, TextDecoder>();

/**
 * Decodes bytes in a Windows code page. A code page browsers have no decoder for (the DOS ones,
 * mostly) is read as Windows-1252, which at least gets its ASCII right.
 */
export function decodeCodePage(bytes: Uint8Array, codePage: number): string {
  const encoding = ENCODINGS.get(codePage) ?? 'windows-1252';
  let decoder = decoders.get(encoding);
  if (decoder === undefined) {
    decoder = new TextDecoder(encoding);
    decoders.set(encoding, decoder);
  }
  return decoder.decode(bytes);
}

/** The code page of the text a font with this `\fcharset` is used for; null when the charset names none. */
export function codePageOfFontCharset(charset: number): number | null {
  return FONT_CHARSETS.get(charset) ?? null;
}
