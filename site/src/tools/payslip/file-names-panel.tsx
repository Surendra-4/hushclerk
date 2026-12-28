import { Fragment } from 'preact';
import { useRef } from 'preact/hooks';
import { Button } from '../../ui/button';
import { Field, TextInput } from '../../ui/field';
import {
  employeeList,
  exampleName,
  job,
  naming,
  offeredFields,
  pattern,
  pdfReady,
  period,
  setPattern,
  setPeriod,
  suggestedPeriod,
} from './store';
import { patternFaultSentence } from './words';

/** The fields every pattern can use, offered before there is a list to take the others from. */
const STANDARD_FIELDS: readonly string[] = ['name', 'id', 'period'];
/** A wide list would bury the panel under buttons, so this many fields are offered. The others can be typed. */
const OFFERED_FIELDS = 9;

/** The settings for how the files are named: the pattern, the pay period, and an example of the result. */
export function FileNamesPanel() {
  // Where the visitor last had the cursor in the pattern, which is where a field button puts its field.
  const cursor = useRef<{ start: number; end: number } | null>(null);
  const list = employeeList.value;
  const fields = offeredFields.value ?? STANDARD_FIELDS;
  const fault = naming.value?.fault ?? null;
  const example = exampleName.value;
  const several = job.value.files.length > 1;
  const suggested = suggestedPeriod.value;
  const periodHint =
    pdfReady.value && suggested === null && period.value.trim() === ''
      ? `The ${several ? 'PDFs name' : 'PDF names'} no pay period. Type one, such as Nov2026: it fills {period} in the names.`
      : suggested === null
        ? 'Fills {period} in the names.'
        : `Fills {period} in the names. Read from the ${several ? 'PDFs' : 'PDF'}.`;

  const insert = (field: string): void => {
    const text = pattern.value;
    // With no place chosen the field goes at the end of the name, before its extension.
    const end = /\.pdf$/i.exec(text)?.index ?? text.length;
    const at = cursor.current ?? { start: end, end };
    const start = Math.min(at.start, text.length);
    const written = `{${field}}`;
    setPattern(text.slice(0, start) + written + text.slice(Math.min(at.end, text.length)));
    cursor.current = { start: start + written.length, end: start + written.length };
  };

  return (
    <section class="side-section">
      <h3>File names</h3>
      <Field label="Pattern" error={fault === null ? undefined : patternFaultSentence(fault)}>
        <TextInput
          value={pattern.value}
          spellcheck={false}
          autocomplete="off"
          onInput={(event) => setPattern(event.currentTarget.value)}
          onBlur={({ currentTarget: input }) => {
            cursor.current = { start: input.selectionStart ?? input.value.length, end: input.selectionEnd ?? input.value.length };
          }}
        />
      </Field>
      <div class="payslip-fields" role="group" aria-label="Fields to put into the pattern">
        {fields.slice(0, OFFERED_FIELDS).map((field) => (
          <Button key={field} size="sm" onClick={() => insert(field)}>{`{${field}}`}</Button>
        ))}
      </div>
      {fields.length > OFFERED_FIELDS && (
        <p class="side-note">Any other column works too: type its heading between braces.</p>
      )}
      <Field label="Pay period" hint={periodHint}>
        <TextInput value={period.value} autocomplete="off" onInput={(event) => setPeriod(event.currentTarget.value)} />
      </Field>
      <p class="payslip-example" aria-live="polite">
        {example !== null ? (
          <>
            For example{' '}
            <strong>
              {example.split('_').map((part, index) => (
                <Fragment key={index}>
                  {/* Where the line has no more room it breaks after an underscore, and not inside a word. */}
                  {index > 0 && '_'}
                  {index > 0 && <wbr />}
                  {part}
                </Fragment>
              ))}
            </strong>
          </>
        ) : list === null ? (
          'An example appears once the employee list is added.'
        ) : null}
      </p>
    </section>
  );
}
