import { formatBytes, pickFiles } from '@odt/app-kit';
import { Button } from '../../ui/button';
import { counted } from '../../ui/format-count';
import { ProblemNotice } from '../../ui/problem-notice';
import { Progress } from '../../ui/progress';
import { StepFile } from './step-file';
import { Step } from './step';
import { activity, addFiles, pdf, PDF_TYPES, pdfReady } from './store';
import { progressCount, scanProblem } from './words';

/** Step one: the payroll PDF, what a first reading found in it, and the way to choose another. */
export function PdfStep() {
  const current = pdf.value;
  if (current === null) return null;
  const { file, facts, failure } = current;
  const size = formatBytes(file.size);
  const reading = activity.value?.name === 'reading' ? activity.value : null;

  const openAnother = async (): Promise<void> => {
    const picked = await pickFiles({ accept: PDF_TYPES.join(',') });
    if (picked.length > 0) addFiles(picked);
  };

  return (
    <Step number={1} title="Payroll PDF" state={pdfReady.value ? 'done' : 'open'}>
      <StepFile name={file.name} facts={facts === null ? size : `${size}, ${counted(facts.pageCount, 'page')}`}>
        <Button size="sm" icon="folder" onClick={() => void openAnother()}>
          Open another PDF
        </Button>
      </StepFile>
      {facts === null && failure === null && (
        <div aria-live="polite">
          <Progress
            label="Reading the PDF"
            value={reading?.done ?? 0}
            max={Math.max(reading?.total ?? 0, 1)}
            count={reading === null || reading.total === 0 ? undefined : progressCount(reading.done, reading.total, 'page')}
          />
        </div>
      )}
      {failure !== null && <ProblemNotice problem={failure} />}
      {facts !== null && facts.textless.length > 0 && (
        <ProblemNotice
          tone={pdfReady.value ? 'warning' : 'danger'}
          problem={scanProblem(file.name, facts.textless.length, facts.pageCount)}
        />
      )}
    </Step>
  );
}
