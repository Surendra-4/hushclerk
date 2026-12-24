import { Select } from '../../ui/field';
import { chooseEncoding, opened, replacing } from './store';

export interface EncodingSelectProps {
  /** Names the list for screen readers. */
  label: string;
}

/**
 * The encodings the open file can be read with. Choosing one reads the file again. P6 does not
 * write down which encoding it used, so when names show the wrong letters this is the way to put
 * them right.
 */
export function EncodingSelect({ label }: EncodingSelectProps) {
  const current = opened.value;
  if (current === null) return null;
  const { encoding, encodings } = current.schedule;
  return (
    <Select
      size="sm"
      aria-label={label}
      value={encoding}
      disabled={replacing.value !== null}
      onChange={(event) => {
        const choice = encodings.find((candidate) => candidate.encoding === event.currentTarget.value);
        if (choice !== undefined) chooseEncoding(choice.encoding);
      }}
    >
      {encodings.map((choice) => (
        <option key={choice.encoding} value={choice.encoding}>
          {choice.script} ({choice.encoding})
        </option>
      ))}
    </Select>
  );
}
