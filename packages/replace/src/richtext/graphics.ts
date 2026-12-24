import { createNsScanner } from '@odt/xml';
import type { PartJob } from '../core/contract';
import type { MatchLocation } from '../types';
import { walkChart, type ChartDataSheet } from './chart';
import { relationshipType, type PlanReader } from './parts';
import { walkParagraphs } from './walker';

/** Charts, and the chart types Office 2016 added, which may be related under a type of their own. */
const CHARTS = [relationshipType('chart'), 'http://schemas.microsoft.com/office/2014/relationships/chartEx'];
const CHART_SHAPES = relationshipType('chartUserShapes');
/** How a chart relates the workbook that is stored with it and holds its data. */
const CHART_DATA = relationshipType('package');
const DIAGRAM_DATA = relationshipType('diagramData');
const DIAGRAM_DRAWING = 'http://schemas.microsoft.com/office/2007/relationships/diagramDrawing';
/** Namespace of the extension in which a diagram's data part names its cached drawing. */
const NS_DIAGRAM_DRAWING = 'http://schemas.microsoft.com/office/drawing/2008/diagram';

/** A part that can show charts and SmartArt, with the locations their text is reported under. */
export interface GraphicOwner {
  part: string;
  chart: MatchLocation;
  diagram: MatchLocation;
}

/**
 * Jobs for the charts, and then the SmartArt graphics, that `owners` show. `application` is the
 * program the file belongs to, as a visitor knows it: 'Word' or 'PowerPoint'.
 *
 * A chart in a document or a presentation keeps its data in a workbook stored with it. That
 * workbook is not processed: the chart's labels change, and its data sheet is reported as keeping
 * the old text.
 *
 * A SmartArt graphic is stored twice: as the data Office edits, and as the drawing Office made of
 * it, which is what other applications show. The data's scopes form a group and the drawing's
 * echo it, so the two stay in step and the text is counted once.
 */
export async function graphicJobs(
  reader: PlanReader,
  owners: readonly GraphicOwner[],
  application: string,
): Promise<PartJob[]> {
  const charts: PartJob[] = [];
  const diagrams: PartJob[] = [];
  for (const owner of owners) {
    for (const type of CHARTS) {
      for (const chart of await reader.related(owner.part, type)) {
        const stored = (await reader.related(chart, CHART_DATA)).length > 0;
        const dataSheet = stored ? dataSheetOf(owner, application) : undefined;
        charts.push({ part: chart, run: (session) => walkChart(session, owner.chart, { dataSheet }) });
        // Text boxes drawn on top of the chart.
        for (const shapes of await reader.related(chart, CHART_SHAPES)) {
          charts.push({ part: shapes, run: (session) => walkParagraphs(session, owner.chart, {}) });
        }
      }
    }
    for (const data of await reader.related(owner.part, DIAGRAM_DATA)) {
      const group = `diagram:${data}`;
      diagrams.push({ part: data, run: (session) => walkParagraphs(session, owner.diagram, { scope: { group } }) });
      const drawing = await cachedDrawing(reader, owner.part, data);
      if (drawing === undefined) continue;
      diagrams.push({
        part: drawing,
        run: (session) => walkParagraphs(session, owner.diagram, { scope: { echoes: group } }),
      });
    }
  }
  return [...charts, ...diagrams];
}

/** Where the data sheet of an owner's chart is, and what to tell a visitor whose rule matches the names taken from it. */
function dataSheetOf(owner: GraphicOwner, application: string): ChartDataSheet {
  return {
    where: { kind: 'chart', label: `${owner.chart.label} data sheet` },
    reason: `the data sheet stored inside the chart keeps the old text; edit the chart's data in ${application} to change it there too`,
  };
}

/** The drawing cached for a diagram. Its data part names it by the id the owning part relates it with. */
async function cachedDrawing(reader: PlanReader, owner: string, data: string): Promise<string | undefined> {
  const src = await reader.xml(data);
  const id = src === undefined ? undefined : drawingRelationshipId(src);
  if (id === undefined) return undefined;
  const rel = (await reader.relationships(owner)).get(id);
  return rel?.type === DIAGRAM_DRAWING ? rel.target : undefined;
}

function drawingRelationshipId(data: string): string | undefined {
  try {
    const scanner = createNsScanner(data);
    while (scanner.next()) {
      if (scanner.kind !== 'close' && scanner.local === 'dataModelExt' && scanner.ns === NS_DIAGRAM_DRAWING) {
        return scanner.attr('relId');
      }
    }
  } catch {
    // A data part that is not well-formed fails in its own job. Here it only means no drawing is known.
  }
  return undefined;
}
