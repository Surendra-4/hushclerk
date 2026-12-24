import { formatBytes, pickFiles } from '@odt/app-kit';
import { Button } from '../../ui/button';
import { FileTypeTag } from '../../ui/file-type-tag';
import { counted } from '../../ui/format-count';
import { Notice } from '../../ui/notice';
import { Progress } from '../../ui/progress';
import { Step } from './step';
import { activity, addFiles, pdf, PDF_TYPES, pdfReady } from './store';
import { progressCount, scannedSentence } from './words';

/** Step one: the payroll PDF, what a first reading found in it, and the way to choose another. */
export function PdfStep() {
  const current = pdf.value;
  if (current === null) return null;
  const { file, facts, failure } = current;
  const reading = activity.value?.name === 'reading' ? activity.value : null;

  const chooseAnother = async (): Promise<void> => {
    const picked = await pickFiles({ accept: PDF_TYPES.join(',') });
    if (picked.length > 0) addFiles(picked);
  };

  return (
    <Step number={1} title="Payroll PDF" state={pdfReady.value ? 'done' : 'open'}>
      <div class="payslip-file">
        <FileTypeTag fileName={file.name} />
        <span class="file-name">{file.name}</span>
        <span class="file-meta">
          {formatBytes(file.size)}
          {facts !== null && `, ${counted(facts.pageCount, 'page')}`}
        </span>
        <Button size="sm" onClick={() => void chooseAnother()}>
          Choose another PDF
        </Button>
      </div>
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
      {failure !== null && <Notice tone="danger">{failure}</Notice>}
      {facts !== null && facts.textless.length > 0 && (
        <Notice tone={pdfReady.value ? 'warning' : 'danger'}>
          {scannedSentence(facts.textless.length, facts.pageCount)}
        </Notice>
      )}
    </Step>
  );
}
