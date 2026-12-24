/**
 * Throughput of the scanners on large generated Office XML.
 *
 *   npx tsx packages/xml/scripts/bench.ts [megabytes=50] [rounds=7]
 *
 * Prints, for each document and scanner, the best and median rate over the rounds in megabytes
 * (10^6 bytes) of UTF-8 per second, and how much the scan allocated: bytes of heap growth and the
 * number of garbage collections it triggered.
 */
import { PerformanceObserver, performance } from 'node:perf_hooks';
import { createNsScanner, createScanner, type XmlScanner } from '../src/index';

const megabytes = Number(process.argv[2] ?? 50);
const rounds = Number(process.argv[3] ?? 7);

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const S = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

const WORDS = [
  'the', 'quarterly', 'report', 'shows', 'revenue', 'growth', 'of', 'twelve', 'percent', 'across',
  'all', 'regions', 'and', 'a', 'steady', 'decline', 'in', 'operating', 'costs', 'R&D', 'spend',
  '<draft>', 'pending', 'approval', 'by', 'board', 'members', 'before', 'publication', 'date',
];

function sentence(seed: number, words: number, extra: string): string {
  let out = '';
  for (let i = 0; i < words; i++) {
    const word = WORDS[(seed * 7 + i * 13) % WORDS.length];
    out += (i === 0 ? '' : ' ') + word.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;');
  }
  return out + extra;
}

function wordRun(seed: number, extra: string): string {
  const bold = seed % 5 === 0 ? '<w:b/><w:bCs/>' : '';
  const props =
    seed % 3 === 0
      ? `<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>${bold}<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB"/></w:rPr>`
      : '';
  const space = seed % 2 === 0 ? ' xml:space="preserve"' : '';
  const rsid = seed % 4 === 0 ? ` w:rsidRPr="00${(seed * 2654435761 >>> 8).toString(16).toUpperCase().padStart(6, '0')}"` : '';
  return `<w:r${rsid}>${props}<w:t${space}>${sentence(seed, 3 + (seed % 9), extra)}</w:t></w:r>`;
}

function wordParagraph(index: number, extra: string): string {
  const id = (index * 2654435761 >>> 0).toString(16).toUpperCase().padStart(8, '0');
  let out =
    `<w:p w14:paraId="${id}" w14:textId="77777777" w:rsidR="00A12345" w:rsidRDefault="00A12345">` +
    `<w:pPr><w:pStyle w:val="${index % 7 === 0 ? 'Heading2' : 'BodyText'}"/><w:spacing w:before="120" w:after="120"/><w:jc w:val="both"/></w:pPr>`;
  if (index % 11 === 0) out += `<w:bookmarkStart w:id="${index}" w:name="_Ref${index}"/>`;
  const runs = 2 + (index % 6);
  for (let r = 0; r < runs; r++) {
    out += wordRun(index * 31 + r, extra);
    if (r % 3 === 1) out += '<w:proofErr w:type="spellStart"/>';
  }
  if (index % 11 === 0) out += `<w:bookmarkEnd w:id="${index}"/>`;
  if (index % 40 === 0) {
    out +=
      '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="5486400" cy="3200400"/>' +
      '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="rId${index}"/></pic:blipFill></pic:pic>` +
      '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
  }
  return `${out}</w:p>`;
}

function wordTable(index: number, extra: string): string {
  let out = '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="3005"/><w:gridCol w:w="3005"/><w:gridCol w:w="3006"/></w:tblGrid>';
  for (let row = 0; row < 4; row++) {
    out += '<w:tr w:rsidR="00A12345">';
    for (let cell = 0; cell < 3; cell++) {
      out += `<w:tc><w:tcPr><w:tcW w:w="3005" w:type="dxa"/></w:tcPr>${wordParagraph(index * 12 + row * 3 + cell + 1, extra)}</w:tc>`;
    }
    out += '</w:tr>';
  }
  return `${out}</w:tbl>`;
}

/** A WordprocessingML body of at least `bytes` UTF-8 bytes. `extra` is appended to every text run. */
function wordDocument(bytes: number, extra: string): string {
  const parts = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
      `<w:document xmlns:wpc="http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:w10="urn:schemas-microsoft-com:office:word" xmlns:w="${W}" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" mc:Ignorable="w14"><w:body>`,
  ];
  let size = 0;
  for (let index = 1; size < bytes; index++) {
    const part = index % 25 === 0 ? wordTable(index, extra) : wordParagraph(index, extra);
    parts.push(part);
    size += Buffer.byteLength(part);
  }
  parts.push('<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>');
  return parts.join('');
}

function columnName(column: number): string {
  let name = '';
  for (let c = column + 1; c > 0; c = Math.floor((c - 1) / 26)) {
    name = String.fromCharCode(65 + ((c - 1) % 26)) + name;
  }
  return name;
}

/** A SpreadsheetML worksheet of at least `bytes` UTF-8 bytes. */
function worksheet(bytes: number): string {
  const parts = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
      `<worksheet xmlns="${S}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:x14ac="http://schemas.microsoft.com/office/spreadsheetml/2009/9/ac"><dimension ref="A1:L1048576"/><sheetData>`,
  ];
  let size = 0;
  for (let row = 1; size < bytes; row++) {
    let out = `<row r="${row}" spans="1:12" x14ac:dyDescent="0.25">`;
    for (let column = 0; column < 12; column++) {
      const ref = `${columnName(column)}${row}`;
      if (column % 4 === 0) out += `<c r="${ref}" s="3" t="s"><v>${(row * 12 + column) % 5000}</v></c>`;
      else if (column % 4 === 1) out += `<c r="${ref}" s="4"><v>${(row * 1.37 + column).toFixed(4)}</v></c>`;
      else if (column % 4 === 2) out += `<c r="${ref}"><f>SUM(A${row}:B${row})</f><v>${row + column}</v></c>`;
      else out += `<c r="${ref}" t="inlineStr"><is><t>item ${row} &amp; ${column}</t></is></c>`;
    }
    out += '</row>';
    parts.push(out);
    size += Buffer.byteLength(out);
  }
  parts.push('</sheetData><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>');
  return parts.join('');
}

interface Pass {
  label: string;
  run(src: string): number;
}

function tokenCount(scanner: XmlScanner): number {
  let count = 0;
  while (scanner.next()) count++;
  return count;
}

const passes: Pass[] = [
  {
    // The least any scanner over a string can do, to show how fast this machine is right now.
    label: 'for comparison: charCodeAt of every character',
    run: (src) => {
      let sum = 0;
      for (let i = 0; i < src.length; i++) sum += src.charCodeAt(i);
      return sum;
    },
  },
  { label: 'createScanner, every token', run: (src) => tokenCount(createScanner(src)) },
  { label: 'createNsScanner, every token', run: (src) => tokenCount(createNsScanner(src)) },
  {
    // What a walker does: match elements by namespace, read a few attributes, decode the text.
    label: 'createNsScanner + attrNs + text()',
    run: (src) => {
      const scanner = createNsScanner(src);
      let chars = 0;
      let inText = false;
      while (scanner.next()) {
        const kind = scanner.kind;
        if (kind === 'text') {
          if (inText) chars += scanner.text().length;
        } else if (kind === 'open') {
          inText = scanner.local === 't' && (scanner.ns === W || scanner.ns === S);
          if (scanner.local === 'c' && scanner.ns === S) chars += scanner.attr('r')?.length ?? 0;
        } else if (kind === 'empty') {
          if (scanner.local === 'pStyle' && scanner.ns === W) chars += scanner.attrNs(W, 'val')?.length ?? 0;
        } else {
          inText = false;
        }
      }
      return chars;
    },
  },
];

interface GcEntry {
  start: number;
  end: number;
}

const collections: GcEntry[] = [];
const observer = new PerformanceObserver((list) => {
  for (const entry of list.getEntries()) {
    collections.push({ start: entry.startTime, end: entry.startTime + entry.duration });
  }
});
observer.observe({ entryTypes: ['gc'] });

interface Sample {
  seconds: number;
  heapGrowth: number;
  start: number;
  end: number;
}

async function measure(title: string, src: string): Promise<void> {
  const megabytesOfUtf8 = Buffer.byteLength(src) / 1e6;
  const tokens = tokenCount(createScanner(src));
  console.log(
    `\n${title}: ${megabytesOfUtf8.toFixed(1)} MB as UTF-8, ${(src.length / 1e6).toFixed(1)}M characters, ` +
      `${(tokens / 1e6).toFixed(2)}M tokens`,
  );
  for (const pass of passes) {
    const samples: Sample[] = [];
    pass.run(src);
    for (let round = 0; round < rounds; round++) {
      const heapBefore = process.memoryUsage().heapUsed;
      const start = performance.now();
      pass.run(src);
      const end = performance.now();
      samples.push({
        seconds: (end - start) / 1000,
        heapGrowth: process.memoryUsage().heapUsed - heapBefore,
        start,
        end,
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    const during = collections.filter((gc) =>
      samples.some((sample) => gc.start < sample.end && gc.end > sample.start),
    ).length;
    const byTime = [...samples].sort((a, b) => a.seconds - b.seconds);
    const best = megabytesOfUtf8 / byTime[0].seconds;
    const median = megabytesOfUtf8 / byTime[Math.floor(byTime.length / 2)].seconds;
    const growth = Math.max(...samples.map((sample) => sample.heapGrowth));
    console.log(
      `  ${pass.label.padEnd(46)} best ${best.toFixed(0).padStart(4)} MB/s  median ${median.toFixed(0).padStart(4)} MB/s` +
        `  heap growth per scan <= ${(growth / 1024).toFixed(0)} KiB  collections in ${rounds} scans: ${during}`,
    );
  }
}

const bytes = megabytes * 1e6;
await measure('Word document, Latin-1 text (one-byte string)', wordDocument(bytes, ''));
await measure('Word document, text with “curly quotes” and 日本語 (two-byte string)', wordDocument(bytes, ' “日本語”'));
await measure('Excel worksheet', worksheet(bytes));
observer.disconnect();
