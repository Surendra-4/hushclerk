import { useState } from 'preact/hooks';
import { Button } from './button';
import { Field, TextArea } from './field';
import { removeLicenceKey, submitLicenceKey, useStoredLicence } from './licence-store';
import type { StoredLicence } from './licence-store';
import { licenceSentence, licencesUnavailable, refusalSentence } from './licence-words';
import { Notice } from './notice';
import './kit.css';

/** What the form last did, said above the field until the next attempt. */
type Report = 'accepted' | 'removed' | null;

export interface LicenceFormViewProps {
  stored: StoredLicence;
  /** The text in the key field. */
  entry: string;
  /** True while the key is being checked. */
  checking: boolean;
  /** Why the last key was turned down. */
  refusal: string | undefined;
  report: Report;
  /** Start with the cursor in the key field. */
  focusKey: boolean;
  /** How many lines of the key the field shows at once. 3 unless given. */
  rows?: number;
  onEntry: (text: string) => void;
  onSubmit: () => void;
  onRemove: () => void;
}

/** The licence form as a picture of its state. LicenceForm supplies the state. */
export function LicenceFormView({
  stored: { license, expired, available },
  entry,
  checking,
  refusal,
  report,
  focusKey,
  rows = 3,
  onEntry,
  onSubmit,
  onRemove,
}: LicenceFormViewProps) {
  if (!available) return <Notice>{licencesUnavailable}</Notice>;

  return (
    <div class="licence-form">
      {license !== null && (
        <Notice
          tone={expired ? 'warning' : 'success'}
          title={expired ? 'Licence expired' : report === 'accepted' ? 'Key accepted' : 'Licence active'}
        >
          <p>{licenceSentence(license, new Date())}</p>
          <p class="side-note">Key number {license.id}</p>
          <div class="notice-actions">
            <Button size="sm" variant="danger" icon="trash" onClick={onRemove}>
              Remove this key
            </Button>
          </div>
        </Notice>
      )}
      {license === null && report === 'removed' && (
        <Notice>
          The key was removed from this browser. Keep the message it came in: you can paste the key again at any
          time.
        </Notice>
      )}
      <Field
        label={license === null ? 'Licence key' : 'Use another key'}
        hint="Paste the key from the message you received when you bought it. Your browser checks it by itself, and nothing is sent anywhere."
        error={refusal}
      >
        <TextArea
          value={entry}
          rows={rows}
          autofocus={focusKey}
          spellcheck={false}
          autocomplete="off"
          autocapitalize="off"
          onInput={(event) => onEntry(event.currentTarget.value)}
        />
      </Field>
      <div class="toolbar">
        <Button variant="primary" busy={checking} disabled={entry.trim() === ''} onClick={onSubmit}>
          Use this key
        </Button>
      </div>
    </div>
  );
}

export interface LicenceFormProps {
  /** Start with the cursor in the key field, as a dialog opened for the purpose should. */
  focusKey?: boolean;
  /** How many lines of the key the field shows at once. 3 unless given. */
  rows?: number;
}

/**
 * Where a visitor enters, checks and removes a licence key. The key is checked in the browser
 * against the public key built into the site, and the form says at once what it unlocks.
 */
export function LicenceForm({ focusKey = false, rows }: LicenceFormProps) {
  const stored = useStoredLicence();
  const [entry, setEntry] = useState('');
  const [checking, setChecking] = useState(false);
  const [refusal, setRefusal] = useState<string | undefined>(undefined);
  const [report, setReport] = useState<Report>(null);

  const submit = async (): Promise<void> => {
    setChecking(true);
    setRefusal(undefined);
    setReport(null);
    const result = await submitLicenceKey(entry);
    setChecking(false);
    if (result.outcome === 'refused') setRefusal(refusalSentence(result.reason, result.license));
    if (result.outcome !== 'accepted') return;
    setEntry('');
    setReport('accepted');
  };

  const remove = (): void => {
    removeLicenceKey();
    setRefusal(undefined);
    setReport('removed');
  };

  return (
    <LicenceFormView
      stored={stored}
      entry={entry}
      checking={checking}
      refusal={refusal}
      report={report}
      focusKey={focusKey}
      rows={rows}
      onEntry={setEntry}
      onSubmit={() => void submit()}
      onRemove={remove}
    />
  );
}
