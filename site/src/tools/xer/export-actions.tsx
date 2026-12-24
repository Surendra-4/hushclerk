import { Button } from '../../ui/button';
import { useLicence } from '../../ui/licence-store';
import { Notice } from '../../ui/notice';
import { Segmented } from '../../ui/segmented';
import { LockBadge } from './lock-badge';
import { askToUnlock, chooseExportFormat, comparison, exportFormat, exportSchedule, exporting, paperSize } from './store';
import type { ExportFormat, PaperSize } from './store';

const FORMATS: readonly { value: ExportFormat; label: string }[] = [
  { value: 'xlsx', label: 'Excel workbook' },
  { value: 'pdf', label: 'PDF' },
];

const PAPERS: readonly { value: PaperSize; label: string }[] = [
  { value: 'a4', label: 'A4' },
  { value: 'a3', label: 'A3' },
];

/**
 * What each kind of export holds, and what the PDF does not: said here, beside the choice, so
 * that nobody learns it from the file. The fonts a PDF is written with decide which scripts it
 * can print.
 */
function contents(format: ExportFormat, comparing: boolean): string[] {
  if (format === 'pdf') {
    return [
      'The table and the chart on landscape pages. The whole schedule is fitted to the width of the page, so a long one has thin bars; A3 gives them more room.',
      'Relationship lines and a comparison are not drawn.',
      'Names in Latin, Cyrillic, Greek, Vietnamese and Devanagari letters are printed as written; names in other scripts come out as placeholder marks.',
    ];
  }
  return comparing
    ? [
        'Activities, relationships and WBS, each on its own sheet, and three sheets for the comparison: a summary, the activities that changed with the largest slip first, and the changes of logic.',
      ]
    : ['Activities, relationships and WBS, each on its own sheet.'];
}

/** The part of the side panel that says what the export will be: which kind of file, and what goes into it. */
export function ExportSection() {
  const { unlocked } = useLicence('xer');
  const format = exportFormat.value;

  return (
    <section class="side-section">
      <div class="xer-section-head">
        <h3>Export</h3>
        {!unlocked && <LockBadge />}
      </div>
      <div class="xer-export">
        <Segmented label="Export as" value={format} options={FORMATS} onChange={chooseExportFormat} />
        {format === 'pdf' && (
          <Segmented
            label="Paper size"
            value={paperSize.value}
            options={PAPERS}
            onChange={(value) => {
              paperSize.value = value;
            }}
          />
        )}
      </div>
      {contents(format, comparison.value.kind === 'done').map((sentence) => (
        <p key={sentence} class="side-note">
          {sentence}
        </p>
      ))}
    </section>
  );
}

/** The one action pinned under the side panel: the schedule as a file to keep. It needs a licence. */
export function ExportActions() {
  const { unlocked } = useLicence('xer');
  const state = exporting.value;

  return (
    <div class="side-actions">
      <Button
        variant="primary"
        block
        icon={unlocked ? 'download' : 'lock'}
        busy={state.kind === 'running'}
        onClick={() => (unlocked ? void exportSchedule() : askToUnlock('export'))}
      >
        {exportFormat.value === 'pdf' ? 'Download PDF' : 'Download Excel workbook'}
      </Button>
      <p class="side-note" role="status">
        {state.kind === 'done' ? `Downloaded ${state.fileName}.` : ''}
      </p>
      {state.kind === 'failed' && (
        <Notice tone="danger" title={state.problem.message}>
          <p>{state.problem.advice}</p>
        </Notice>
      )}
    </div>
  );
}
