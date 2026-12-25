import { Check, Switch } from '../../ui/check';
import { Field, Select } from '../../ui/field';
import { counted, listed } from '../../ui/format-count';
import { LockBadge } from '../../ui/lock-badge';
import { Notice } from '../../ui/notice';
import { UnlockPanel } from '../../ui/unlock-panel';
import { ColumnSelect } from './column-select';
import { DATE_FORMS } from './passwords';
import type { Encryption } from './passwords';
import {
  columns,
  dateForm,
  encryption,
  label,
  leaveUnlocked,
  licensed,
  passwordExample,
  passwordProblems,
  table,
  wantsPasswords,
} from './store';
import { unusablePasswordSentence } from './words';

export interface PasswordsPanelProps {
  /** The page's sentence for where the free part ends. */
  unlockPrompt: string;
}

/** Passwords that cannot be used are named one by one up to this many. A list with more has one cause. */
const NAMED_AT_MOST = 5;

const STRENGTHS: readonly { value: Encryption; label: string }[] = [
  { value: 'aes-256', label: 'Strongest (AES-256)' },
  { value: 'aes-128', label: 'Works in older apps (AES-128)' },
];

/** Which column holds the passwords, and how a password that is a date is written out. */
function PasswordColumn() {
  const example = passwordExample.value;
  const chosen = columns.value.password !== undefined;
  const who = example === null ? '' : label(example.employee);
  return (
    <>
      <Field
        label="Password column"
        hint={
          table.value === null
            ? 'Add the employee list to choose its password column.'
            : example !== null && !example.dated
              ? `For ${who} the password is ${example.masked}.`
              : undefined
        }
        error={table.value !== null && !chosen ? 'Choose the column that holds each employee’s password.' : undefined}
      >
        <ColumnSelect kind="password" />
      </Field>
      {example?.dated === true && (
        <Field
          label="A date is written as"
          hint={`This is the password each employee must type, whatever way Excel shows the date. For ${who} it is ${example.masked}.`}
        >
          <Select
            value={dateForm.value}
            onChange={(event) => {
              const form = DATE_FORMS.find((candidate) => candidate === event.currentTarget.value);
              if (form !== undefined) dateForm.value = form;
            }}
          >
            {DATE_FORMS.map((form) => (
              <option key={form} value={form}>
                {form}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </>
  );
}

/** The two strengths, as the browser's own radio buttons. */
function Strength() {
  return (
    <fieldset class="payslip-choice">
      <legend>Strength</legend>
      {STRENGTHS.map((strength) => (
        <label key={strength.value} class="check">
          <input
            type="radio"
            name="payslip-strength"
            checked={encryption.value === strength.value}
            onChange={() => {
              encryption.value = strength.value;
            }}
          />
          {strength.label}
        </label>
      ))}
      <p class="field-hint">
        Some PDF apps on phones cannot open the strongest setting. Send yourself one payslip as a test before you send
        them all.
      </p>
    </fieldset>
  );
}

/**
 * The employees whose payslip cannot be locked as things stand: those with no password, and those
 * whose password cannot be used, a sentence each. One decision covers them all.
 */
function Gaps() {
  const { missing, unusable } = passwordProblems.value;
  const all = [...missing, ...unusable.map(({ employee }) => employee)];
  const count = all.length;
  if (count === 0) return null;
  // The choice stands for the employees named here when it was made. Someone new in the list unticks it.
  const agreed = all.every((employee) => leaveUnlocked.value.includes(employee));
  return (
    <Notice tone="warning" title={`${counted(count, 'payslip')} cannot be locked as the list stands`}>
      {missing.length > 0 && (
        <p>
          {listed(missing.map(label))} {missing.length === 1 ? 'has' : 'have'} no password in the list.
        </p>
      )}
      {unusable.slice(0, NAMED_AT_MOST).map(({ employee, reason }) => (
        <p key={employee}>{unusablePasswordSentence(label(employee), reason)}</p>
      ))}
      {unusable.length > NAMED_AT_MOST && (
        <p>The same goes for the passwords of {counted(unusable.length - NAMED_AT_MOST, 'more employee')}.</p>
      )}
      <p>
        Put this right in the list and add the list again. Or leave {count === 1 ? 'this payslip' : 'these payslips'}{' '}
        unlocked on purpose:
      </p>
      <Check
        checked={agreed}
        onChange={(event) => {
          leaveUnlocked.value = event.currentTarget.checked ? all : [];
        }}
      >
        {count === 1 ? 'Leave this payslip unlocked' : `Leave these ${count} payslips unlocked`}
      </Check>
    </Notice>
  );
}

/** The paid part: a password on each payslip. Without a licence the switch shows what a plan adds. */
export function PasswordsPanel({ unlockPrompt }: PasswordsPanelProps) {
  const wanted = wantsPasswords.value;
  return (
    <section class="side-section">
      <div class="side-head">
        <h3>Passwords</h3>
        {!licensed.value && <LockBadge />}
      </div>
      <Switch
        checked={wanted}
        onChange={(event) => {
          wantsPasswords.value = event.currentTarget.checked;
        }}
      >
        Lock each payslip with the employee’s own password
      </Switch>
      {wanted && !licensed.value && (
        <UnlockPanel product="payslip" title="A password on every payslip" text={unlockPrompt} arrival="view" />
      )}
      {wanted && licensed.value && (
        <>
          <Gaps />
          <PasswordColumn />
          <Strength />
        </>
      )}
    </section>
  );
}
