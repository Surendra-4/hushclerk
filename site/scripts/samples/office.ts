/**
 * The sample files for Batch Replace: a Word agreement, a PowerPoint review and an Excel price list of
 * one made-up company, with its old name and an old year in each. Written part by part, so that nothing
 * in them comes from anyone's template.
 */
import { writeXlsx } from '@odt/sheets';
import { createZip } from '@odt/zip';
import { dated, WRITTEN } from './dated';

const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const RELATIONSHIPS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CORE = 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties';
const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const SLIDES = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/main';

type Relationship = readonly [type: string, target: string];

/** A .rels part. The relationships are named rId1, rId2 and so on, in order. */
function rels(relationships: readonly Relationship[]): string {
  const list = relationships.map(([type, target], index) => `<Relationship Id="rId${index + 1}" Type="${type}" Target="${target}"/>`);
  return `<Relationships xmlns="${RELATIONSHIPS}">${list.join('')}</Relationships>`;
}

function coreProperties(title: string, author: string): string {
  return (
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
    `<dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><cp:lastModifiedBy>${author}</cp:lastModifiedBy>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${WRITTEN}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${WRITTEN}</dcterms:modified>` +
    '</cp:coreProperties>'
  );
}

/** An Office file from its parts. `types` gives the content type of each part that is not a relationship list. */
function officeFile(parts: Readonly<Record<string, string>>, types: (name: string) => string): Promise<Blob> {
  const overrides = Object.keys(parts)
    .filter((name) => !name.endsWith('.rels'))
    .map((name) => `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-${types(name)}+xml"/>`);
  const contentTypes =
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    `<Default Extension="xml" ContentType="application/xml"/>${overrides.join('')}</Types>`;
  return createZip(
    Object.entries({ '[Content_Types].xml': contentTypes, ...parts }).map(([name, xml]) => ({
      name,
      data: new TextEncoder().encode(DECLARATION + xml),
      modified: new Date(WRITTEN),
      compress: true,
    })),
  );
}

// ---- Word

const wordRun = (text: string, props = ''): string =>
  `<w:r>${props === '' ? '' : `<w:rPr>${props}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const wordParagraph = (style: string, ...runs: string[]): string =>
  `<w:p>${style === '' ? '' : `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}${runs.join('')}</w:p>`;
const wordText = (text: string): string => wordParagraph('', wordRun(text));
const wordHeading = (text: string): string => wordParagraph('Heading1', wordRun(text));

function wordTable(rows: readonly (readonly string[])[]): string {
  const width = 3000;
  const edges = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(
    (edge) => `<w:${edge} w:val="single" w:sz="4" w:space="0" w:color="BFC5D0"/>`,
  );
  const cell = (text: string, head: boolean): string =>
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="EDF0F5"/>' : ''}</w:tcPr>` +
    `<w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr>${wordRun(text, head ? '<w:b/>' : '')}</w:p></w:tc>`;
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${width * rows[0].length}" w:type="dxa"/><w:tblBorders>${edges.join('')}</w:tblBorders></w:tblPr>` +
    `<w:tblGrid>${rows[0].map(() => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>` +
    `${rows.map((row, index) => `<w:tr>${row.map((text) => cell(text, index === 0)).join('')}</w:tr>`).join('')}</w:tbl>`
  );
}

const WORD_STYLES =
  `<w:styles xmlns:w="${WORD}"><w:docDefaults>` +
  '<w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault>' +
  '<w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="80"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="right" w:pos="9026"/></w:tabs></w:pPr><w:rPr><w:color w:val="465066"/><w:sz w:val="18"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Header"/></w:style></w:styles>';

/** A two-party agreement. In its first sentence only half of the company's name is bold, as people do. */
export function agreement(): Promise<Blob> {
  const body = [
    wordParagraph('Title', wordRun('Supply agreement')),
    wordText('Acme Pvt Ltd and Example Traders, FY 2025-26'),
    wordHeading('1. The two sides'),
    wordParagraph(
      '',
      wordRun('This agreement is between '),
      wordRun('Acme', '<w:b/>'),
      wordRun(' Pvt Ltd, which supplies the goods, and Example Traders, which buys them.'),
    ),
    wordHeading('2. What is supplied'),
    wordTable([
      ['Item', 'Quantity', 'Delivered by'],
      ['Office chairs', '40', 'Acme Pvt Ltd'],
      ['Standing desks', '20', 'Acme Pvt Ltd'],
      ['Filing cabinets', '12', 'Example Traders'],
    ]),
    wordHeading('3. Prices'),
    wordText('The prices are those of the FY 2025-26 price list. Acme Pvt Ltd sends a new list one month before the year ends.'),
    wordHeading('4. How long it lasts'),
    wordText('The agreement covers every order placed in FY 2025-26. Either side can end it with 30 days’ notice in writing.'),
    wordHeading('5. Signed'),
    wordText('For ACME PVT LTD: Asha Kurian, Operations'),
    wordText('For Example Traders: Nina Okoro, Purchasing'),
    '<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:footerReference w:type="default" r:id="rId3"/>' +
      '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>',
  ];
  const kinds: Record<string, string> = {
    'docProps/core.xml': 'package.core-properties',
    'word/document.xml': 'officedocument.wordprocessingml.document.main',
    'word/styles.xml': 'officedocument.wordprocessingml.styles',
    'word/header1.xml': 'officedocument.wordprocessingml.header',
    'word/footer1.xml': 'officedocument.wordprocessingml.footer',
  };
  return officeFile(
    {
      '_rels/.rels': rels([
        [`${OFFICE}/officeDocument`, 'word/document.xml'],
        [CORE, 'docProps/core.xml'],
      ]),
      'word/document.xml': `<w:document xmlns:w="${WORD}" xmlns:r="${OFFICE}"><w:body>${body.join('')}</w:body></w:document>`,
      'word/_rels/document.xml.rels': rels([
        [`${OFFICE}/styles`, 'styles.xml'],
        [`${OFFICE}/header`, 'header1.xml'],
        [`${OFFICE}/footer`, 'footer1.xml'],
      ]),
      'word/styles.xml': WORD_STYLES,
      'word/header1.xml': `<w:hdr xmlns:w="${WORD}">${wordParagraph('Header', wordRun('Acme Pvt Ltd'), '<w:r><w:tab/></w:r>', wordRun('Supply agreement'))}</w:hdr>`,
      'word/footer1.xml': `<w:ftr xmlns:w="${WORD}">${wordParagraph('Footer', wordRun('A made-up agreement, for trying the tool'))}</w:ftr>`,
      'docProps/core.xml': coreProperties('Supply agreement', 'Asha Kurian'),
    },
    (name) => kinds[name],
  );
}

// ---- PowerPoint

/** In EMU, of which there are 914,400 to the inch: a 13.33 by 7.5 inch slide. */
const SLIDE = { width: 12_192_000, height: 6_858_000 };

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const TITLE_SLIDE = {
  title: { x: 914_400, y: 2_286_000, width: 10_363_200, height: 1_143_000 },
  text: { x: 914_400, y: 3_505_200, width: 10_363_200, height: 914_400 },
};
const CONTENT_SLIDE = {
  title: { x: 914_400, y: 685_800, width: 10_363_200, height: 990_600 },
  text: { x: 914_400, y: 1_905_000, width: 10_363_200, height: 3_962_400 },
};

const position = ({ x, y, width, height }: Box): string =>
  `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm>`;

/** A text box of a slide, a layout or the master. On a slide it takes its place from the layout. */
function placeholder(id: number, type: string, paragraphs: readonly string[], box?: Box): string {
  const text = paragraphs.map((words) => `<a:p><a:r><a:rPr lang="en-GB"/><a:t>${words}</a:t></a:r></a:p>`).join('');
  const shape = box === undefined ? '<p:spPr/>' : `<p:spPr>${position(box)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>`;
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${type === 'title' || type === 'ctrTitle' ? 'Title' : 'Text'} ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>` +
    `<p:nvPr><p:ph type="${type}"${type === 'body' || type === 'subTitle' ? ' idx="1"' : ''}/></p:nvPr></p:nvSpPr>${shape}<p:txBody><a:bodyPr/><a:lstStyle/>${text}</p:txBody></p:sp>`
  );
}

const shapes = (...content: string[]): string =>
  '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>' +
  `<a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${content.join('')}</p:spTree>`;

const NAMESPACES = `xmlns:a="${DRAWING}" xmlns:r="${OFFICE}" xmlns:p="${SLIDES}"`;
const SAME_COLOURS = '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>';

const layout = (type: string, name: string, titleType: string, textType: string, boxes: { title: Box; text: Box }): string =>
  `<p:sldLayout ${NAMESPACES} type="${type}" preserve="1"><p:cSld name="${name}">` +
  `${shapes(placeholder(2, titleType, ['Title'], boxes.title), placeholder(3, textType, ['Text'], boxes.text))}</p:cSld>${SAME_COLOURS}</p:sldLayout>`;

const slide = (titleType: string, textType: string, title: string, text: readonly string[]): string =>
  `<p:sld ${NAMESPACES}><p:cSld>${shapes(placeholder(2, titleType, [title]), placeholder(3, textType, text))}</p:cSld>${SAME_COLOURS}</p:sld>`;

function theme(): string {
  const colour = (name: string, value: string): string => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`;
  const colours = [
    ['dk1', '121826'],
    ['lt1', 'FFFFFF'],
    ['dk2', '465066'],
    ['lt2', 'EDF0F5'],
    ['accent1', '1F5EDC'],
    ['accent2', '12804A'],
    ['accent3', '6B46D9'],
    ['accent4', 'C4500A'],
    ['accent5', 'D42D4A'],
    ['accent6', '687186'],
    ['hlink', '1F5EDC'],
    ['folHlink', '6B46D9'],
  ].map(([name, value]) => colour(name, value));
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = (width: number): string => `<a:ln w="${width}">${fill}<a:prstDash val="solid"/></a:ln>`;
  const effect = '<a:effectStyle><a:effectLst/></a:effectStyle>';
  return (
    `<a:theme xmlns:a="${DRAWING}" name="Sample"><a:themeElements><a:clrScheme name="Sample">${colours.join('')}</a:clrScheme>` +
    `<a:fontScheme name="Sample"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="Sample"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line(6350)}${line(12_700)}${line(19_050)}</a:lnStyleLst>` +
    `<a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
  );
}

function slideMaster(): string {
  const ink = '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill>';
  const levels = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const bullets = levels.map(
    (level) =>
      `<a:lvl${level}pPr marL="${level * 342_900}" indent="-342900" algn="l"><a:spcBef><a:spcPts val="1200"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/>` +
      `<a:defRPr sz="2400">${ink}<a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${level}pPr>`,
  );
  const plain = levels.map((level) => `<a:lvl${level}pPr><a:defRPr sz="1800">${ink}<a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${level}pPr>`);
  return (
    `<p:sldMaster ${NAMESPACES}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
    `${shapes(placeholder(2, 'title', ['Title'], CONTENT_SLIDE.title), placeholder(3, 'body', ['Text'], CONTENT_SLIDE.text))}</p:cSld>` +
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst>' +
    `<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="4000" b="1">${ink}<a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>` +
    `<p:bodyStyle>${bullets.join('')}</p:bodyStyle><p:otherStyle>${plain.join('')}</p:otherStyle></p:txStyles></p:sldMaster>`
  );
}

/** A review of the year in three slides. */
export function presentation(): Promise<Blob> {
  const slides = [
    slide('ctrTitle', 'subTitle', 'Annual review, FY 2025-26', ['Acme Pvt Ltd']),
    slide('title', 'body', 'What we did in FY 2025-26', [
      'Acme Pvt Ltd opened a second depot',
      'Orders left the depot in two days, down from four',
      'Example Traders signed for another year',
    ]),
    slide('title', 'body', 'What comes next', [
      'The FY 2025-26 price list closes at the end of March',
      'Acme Pvt Ltd sends every customer the new one',
      'Questions go to Asha Kurian, asha@acme.example',
    ]),
  ];
  const slideType = (name: string): string => {
    if (name.startsWith('docProps/')) return 'package.core-properties';
    if (name.startsWith('ppt/theme/')) return 'officedocument.theme';
    const part = /^ppt\/(?:\w+\/)?([a-zA-Z]+)/.exec(name)?.[1] ?? '';
    return `officedocument.presentationml.${part === 'presentation' ? 'presentation.main' : part}`;
  };
  return officeFile(
    {
      '_rels/.rels': rels([
        [`${OFFICE}/officeDocument`, 'ppt/presentation.xml'],
        [CORE, 'docProps/core.xml'],
      ]),
      'ppt/presentation.xml':
        `<p:presentation ${NAMESPACES}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
        `<p:sldIdLst>${slides.map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 3}"/>`).join('')}</p:sldIdLst>` +
        `<p:sldSz cx="${SLIDE.width}" cy="${SLIDE.height}"/><p:notesSz cx="${SLIDE.height}" cy="9144000"/></p:presentation>`,
      'ppt/_rels/presentation.xml.rels': rels([
        [`${OFFICE}/slideMaster`, 'slideMasters/slideMaster1.xml'],
        [`${OFFICE}/theme`, 'theme/theme1.xml'],
        ...slides.map((_, index): Relationship => [`${OFFICE}/slide`, `slides/slide${index + 1}.xml`]),
      ]),
      'ppt/theme/theme1.xml': theme(),
      'ppt/slideMasters/slideMaster1.xml': slideMaster(),
      'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([
        [`${OFFICE}/slideLayout`, '../slideLayouts/slideLayout1.xml'],
        [`${OFFICE}/slideLayout`, '../slideLayouts/slideLayout2.xml'],
        [`${OFFICE}/theme`, '../theme/theme1.xml'],
      ]),
      'ppt/slideLayouts/slideLayout1.xml': layout('title', 'Title slide', 'ctrTitle', 'subTitle', TITLE_SLIDE),
      'ppt/slideLayouts/slideLayout2.xml': layout('tx', 'Title and text', 'title', 'body', CONTENT_SLIDE),
      ...Object.fromEntries(
        [1, 2].map((number) => [
          `ppt/slideLayouts/_rels/slideLayout${number}.xml.rels`,
          rels([[`${OFFICE}/slideMaster`, '../slideMasters/slideMaster1.xml']]),
        ]),
      ),
      ...Object.fromEntries(
        slides.flatMap((xml, index) => [
          [`ppt/slides/slide${index + 1}.xml`, xml],
          [
            `ppt/slides/_rels/slide${index + 1}.xml.rels`,
            rels([[`${OFFICE}/slideLayout`, `../slideLayouts/slideLayout${index === 0 ? 1 : 2}.xml`]]),
          ],
        ]),
      ),
      'docProps/core.xml': coreProperties('Annual review', 'Asha Kurian'),
    },
    slideType,
  );
}

// ---- Excel

/** A price list of two suppliers, with a sheet of notes. */
export async function priceList(): Promise<Blob> {
  const workbook = await writeXlsx([
    {
      name: 'Price list',
      columns: [
        { header: 'Code' },
        { header: 'Item', width: 22 },
        { header: 'Supplier', width: 18 },
        { header: 'Pack of', type: 'number' },
        { header: 'Price', type: 'number' },
      ],
      rows: [
        ['CH-101', 'Office chair', 'Acme Pvt Ltd', 1, 85],
        ['CH-102', 'Visitor chair', 'Acme Pvt Ltd', 2, 96],
        ['DK-201', 'Standing desk', 'Acme Pvt Ltd', 1, 240],
        ['CB-301', 'Filing cabinet', 'Example Traders', 1, 130],
        ['CB-302', 'Bookcase', 'Example Traders', 1, 110],
        ['LT-401', 'Desk lamp', 'Acme Pvt Ltd', 4, 72.5],
        ['PP-501', 'Printer paper', 'Example Traders', 5, 21.75],
      ],
    },
    {
      name: 'Notes',
      columns: [
        { header: 'Subject', width: 14 },
        { header: 'Note', width: 64 },
      ],
      rows: [
        ['Valid for', 'FY 2025-26'],
        ['Discounts', 'Acme Pvt Ltd takes 5 per cent off orders of ten or more.'],
        ['Next list', 'The list after FY 2025-26 goes out one month before the year ends.'],
      ],
    },
  ]);
  return dated(workbook);
}
