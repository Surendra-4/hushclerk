import type { FormatPlanner, PartJob } from './core/contract';
import { damaged } from './core/issues';
import { walkRichText } from './richtext';
import { graphicJobs } from './richtext/graphics';
import { oncePerPart, PlanReader, relationshipType } from './richtext/parts';
import type { MatchLocation } from './types';

const BODY: MatchLocation = { kind: 'body', label: 'Body' };
const TABLE: MatchLocation = { kind: 'body', label: 'Table' };
const TEXT_BOX: MatchLocation = { kind: 'text-box', label: 'Text box' };
const WORD_ART: MatchLocation = { kind: 'text-box', label: 'WordArt' };
/** Word keeps a text watermark in the headers, as WordArt that lies behind the page. */
const WATERMARK: MatchLocation = { kind: 'text-box', label: 'Watermark' };
const CHART: MatchLocation = { kind: 'chart', label: 'Chart' };
const DIAGRAM: MatchLocation = { kind: 'diagram', label: 'SmartArt' };

interface Story {
  /** Relationship of the main document that leads to the part. */
  type: string;
  where: MatchLocation;
  /** Processed only when notes and comments are included. */
  optional?: true;
}

/** The parts that hold text besides the main document, in the order they are processed. */
const STORIES: readonly Story[] = [
  { type: relationshipType('header'), where: { kind: 'header', label: 'Header' } },
  { type: relationshipType('footer'), where: { kind: 'footer', label: 'Footer' } },
  { type: relationshipType('footnotes'), where: { kind: 'footnote', label: 'Footnote' }, optional: true },
  { type: relationshipType('endnotes'), where: { kind: 'endnote', label: 'Endnote' }, optional: true },
  { type: relationshipType('comments'), where: { kind: 'comment', label: 'Comment' }, optional: true },
  // Building blocks: AutoText, cover pages and the placeholder text of content controls.
  { type: relationshipType('glossaryDocument'), where: { kind: 'body', label: 'Building block' } },
];

/**
 * Plans a Word document: the main document, headers, footers, then footnotes, endnotes and
 * comments when they are included, the building blocks, and the charts and SmartArt all of
 * these show. Parts are found through relationships, whatever a producer names them.
 */
export const wordPlanner: FormatPlanner = async (pkg, options) => {
  const reader = new PlanReader(pkg, 'word');
  const main = await reader.mainPart();
  if (main === undefined) return { jobs: [], issues: [damaged('word')] };

  const jobs: PartJob[] = [
    {
      part: main,
      run: (session) => walkRichText(session, BODY, { table: TABLE, textBox: TEXT_BOX, wordArt: WORD_ART }),
    },
  ];
  for (const { type, where, optional } of STORIES) {
    if (optional && !options.notesAndComments) continue;
    const wordArt = where.kind === 'header' ? WATERMARK : WORD_ART;
    for (const part of await reader.related(main, type)) {
      jobs.push({ part, run: (session) => walkRichText(session, where, { wordArt }) });
    }
  }
  const owners = jobs.map(({ part }) => ({ part, chart: CHART, diagram: DIAGRAM }));
  jobs.push(...(await graphicJobs(reader, owners, 'Word')));
  return { jobs: oncePerPart(jobs), issues: reader.issues };
};
