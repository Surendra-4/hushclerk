import { useLicence } from '../../ui/licence-store';
import { LockBadge } from '../../ui/lock-badge';
import { MainAction } from '../../ui/main-action';
import { DownloadedNotice, Outcome, OutcomeArea } from '../../ui/outcome';
import { ProblemNotice } from '../../ui/problem-notice';
import { SegmentedField } from '../../ui/segmented';
import {
  askToUnlock,
  chooseExportFormat,
  comparison,
  downloadAgain,
  exportFormat,
  exportSchedule,
  exporting,
  paperSize,
  unlockAsked,
} from './store';
import type { ExportFormat, PaperSize } from './store';
import { UnlockSlot } from './unlock-slot';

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
      <div class="side-head">
        <h3>Export</h3>
        {!unlocked && <LockBadge />}
      </div>
      <SegmentedField
        caption="Format"
        label="File format"
        value={format}
        options={FORMATS}
        onChange={chooseExportFormat}
      />
      {format === 'pdf' && (
        <SegmentedField
          caption="Paper"
          label="Paper size"
          value={paperSize.value}
          options={PAPERS}
          onChange={(value) => {
            paperSize.value = value;
          }}
        />
      )}
      {contents(format, comparison.value.kind === 'done').map((sentence) => (
        <p key={sentence} class="side-note">
          {sentence}
        </p>
      ))}
    </section>
  );
}

/** How the last export ended: the file that was downloaded and what it holds, or why there is none. */
export function ExportOutcome() {
  const state = exporting.value;
  return (
    <>
      <OutcomeArea>
        {state.kind === 'done' && (
          <Outcome key="done">
            <DownloadedNotice fileName={state.fileName} text={state.holds} onAgain={downloadAgain} />
          </Outcome>
        )}
      </OutcomeArea>
      {state.kind === 'failed' && (
        <Outcome key="failure">
          <ProblemNotice problem={state.problem} />
        </Outcome>
      )}
    </>
  );
}

export interface ExportActionsProps {
  /** Said in the unlock panel: what is free and what a plan covers. */
  unlockPrompt: string;
}

/**
 * The one action pinned under the side panel: the schedule as a file to keep. It needs a licence:
 * pressed without one, it gives way to the unlock panel until another format is chosen.
 */
export function ExportActions({ unlockPrompt }: ExportActionsProps) {
  const { unlocked } = useLicence('xer');

  return (
    <div class="side-actions">
      {!unlocked && unlockAsked.value === 'export' ? (
        <UnlockSlot control="export" text={unlockPrompt} />
      ) : (
        <MainAction
          icon={unlocked ? 'download' : 'lock'}
          label={exportFormat.value === 'pdf' ? 'Download PDF' : 'Download Excel workbook'}
          busy={exporting.value.kind === 'running'}
          onPress={() => (unlocked ? void exportSchedule() : askToUnlock('export'))}
        />
      )}
    </div>
  );
}
