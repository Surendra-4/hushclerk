import { createNsScanner } from '@odt/xml';
import { walkPlainText } from './common/scopes';
import type { FormatPlanner, PartJob, PartSession } from './core/contract';
import { damaged } from './core/issues';
import { canonicalNs, NS_PRESENTATION, relationshipId } from './core/namespaces';
import { walkRichText } from './richtext';
import { graphicJobs, type GraphicOwner } from './richtext/graphics';
import { oncePerPart, PlanReader, relationshipType } from './richtext/parts';
import type { MatchLocation } from './types';

const SLIDE_LAYOUT = relationshipType('slideLayout');
const NOTES_SLIDE = relationshipType('notesSlide');
const NOTES_MASTER = relationshipType('notesMaster');
const HANDOUT_MASTER = relationshipType('handoutMaster');
const LEGACY_COMMENTS = relationshipType('comments');
/** The threaded comments of PowerPoint 365, whose text is DrawingML paragraphs. */
const MODERN_COMMENTS = 'http://schemas.microsoft.com/office/2018/10/relationships/comments';

/**
 * Plans a presentation: the slides in the order they are shown, each followed by its notes page
 * when notes and comments are included, then the comments, the slide layouts, the masters, and
 * the charts and SmartArt on slides, layouts and masters.
 */
export const powerpointPlanner: FormatPlanner = async (pkg, options) => {
  const reader = new PlanReader(pkg, 'powerpoint');
  const presentation = await reader.mainPart();
  const src = presentation === undefined ? undefined : await reader.xml(presentation);
  if (presentation === undefined || src === undefined) return { jobs: [], issues: [damaged('powerpoint')] };

  const jobs: PartJob[] = [];
  const comments: PartJob[] = [];
  const owners: GraphicOwner[] = [];
  const slides = await listedParts(reader, presentation, src, 'sldIdLst');
  for (const [index, slide] of slides.entries()) {
    const label = `Slide ${index + 1}`;
    jobs.push(richText(slide, { kind: 'slide', label }));
    owners.push(graphicOwner(slide, label));
    if (!options.notesAndComments) continue;
    for (const notes of await reader.related(slide, NOTES_SLIDE)) {
      jobs.push(richText(notes, { kind: 'notes', label: `${label} notes` }));
    }
    const where: MatchLocation = { kind: 'comment', label: `${label} comment` };
    for (const part of await reader.related(slide, LEGACY_COMMENTS)) {
      comments.push({ part, run: (session) => walkLegacyComments(session, where) });
    }
    for (const part of await reader.related(slide, MODERN_COMMENTS)) comments.push(richText(part, where));
  }
  jobs.push(...comments);

  const masters = await listedParts(reader, presentation, src, 'sldMasterIdLst');
  for (const master of masters) {
    for (const layout of await layoutsOf(reader, master)) {
      jobs.push({ part: layout, run: walkLayout });
      owners.push(graphicOwner(layout, 'Layout'));
    }
  }
  for (const master of masters) {
    jobs.push(richText(master, { kind: 'master', label: 'Master' }));
    owners.push(graphicOwner(master, 'Master'));
  }
  for (const part of await reader.related(presentation, NOTES_MASTER)) {
    jobs.push(richText(part, { kind: 'master', label: 'Notes master' }));
  }
  for (const part of await reader.related(presentation, HANDOUT_MASTER)) {
    jobs.push(richText(part, { kind: 'master', label: 'Handout master' }));
  }

  jobs.push(...(await graphicJobs(reader, owners, 'PowerPoint')));
  return { jobs: oncePerPart(jobs), issues: reader.issues };
};

function richText(part: string, where: MatchLocation): PartJob {
  return { part, run: (session) => walkRichText(session, where) };
}

function graphicOwner(part: string, label: string): GraphicOwner {
  return {
    part,
    chart: { kind: 'chart', label: `${label} chart` },
    diagram: { kind: 'diagram', label: `${label} SmartArt` },
  };
}

/**
 * The parts that a list in `src` names, in the list's order: p:sldIdLst for the slides as they are
 * shown, whatever their file names say. Each child of the list gives a relationship id of `part`.
 */
async function listedParts(reader: PlanReader, part: string, src: string, list: string): Promise<string[]> {
  const relationships = await reader.relationships(part);
  const parts = new Set<string>();
  const scanner = createNsScanner(src);
  let listDepth = 0;
  while (scanner.next()) {
    const starts = scanner.kind === 'open' || scanner.kind === 'empty';
    if (listDepth === 0) {
      if (starts && scanner.local === list && canonicalNs(scanner.ns) === NS_PRESENTATION) {
        if (scanner.kind === 'empty') break;
        listDepth = scanner.depth;
      }
    } else if (starts && scanner.depth === listDepth + 1) {
      const id = relationshipId(scanner);
      const target = id === undefined ? undefined : relationships.get(id)?.target;
      if (target !== undefined) parts.add(target);
    } else if (scanner.kind === 'close' && scanner.depth === listDepth) {
      break;
    }
  }
  return [...parts];
}

/**
 * The layouts of a master, in the order of its layout gallery. When the master itself cannot be
 * read they are taken from its relationships instead, so that its layouts are still processed;
 * the master's own job then reports it.
 */
async function layoutsOf(reader: PlanReader, master: string): Promise<string[]> {
  const src = await reader.xml(master);
  if (src !== undefined) {
    try {
      return await listedParts(reader, master, src, 'sldLayoutIdLst');
    } catch {
      // Not well-formed: fall through to the relationships.
    }
  }
  return reader.related(master, SLIDE_LAYOUT);
}

function walkLayout(session: PartSession): void {
  const name = layoutName(session.src);
  walkRichText(session, { kind: 'layout', label: name === undefined || name === '' ? 'Layout' : `Layout: ${name}` });
}

/** The name PowerPoint shows for a layout: the name attribute of its p:cSld. */
function layoutName(src: string): string | undefined {
  const scanner = createNsScanner(src);
  while (scanner.next()) {
    if (scanner.kind !== 'close' && scanner.local === 'cSld' && canonicalNs(scanner.ns) === NS_PRESENTATION) {
      return scanner.attr('name');
    }
  }
  return undefined;
}

/** Comments in the format older than PowerPoint 365 are plain text, one p:text element each. */
function walkLegacyComments(session: PartSession, where: MatchLocation): void {
  const scanner = createNsScanner(session.src);
  while (scanner.next()) {
    if (scanner.kind === 'open' && scanner.local === 'text' && canonicalNs(scanner.ns) === NS_PRESENTATION) {
      walkPlainText(session, where, scanner);
    }
  }
}
