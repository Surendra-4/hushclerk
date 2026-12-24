import type { EngineOptions } from '@odt/replace';
import { Switch } from '../../ui/check';
import { Icon } from '../../ui/icon';
import { options, setOption } from './store';

interface OptionText {
  name: keyof EngineOptions;
  label: string;
  /** What the option does, in an example or a few words. */
  hint: string;
}

const OPTIONS: readonly OptionText[] = [
  {
    name: 'keepAllCaps',
    label: 'Keep capitals',
    hint: 'A match written in capitals is replaced in capitals: ACME becomes NOVA.',
  },
  {
    name: 'looseTypography',
    label: 'Treat look-alike characters as the same',
    hint: 'Curly and straight quotes, ordinary and non-breaking spaces, and a phrase broken across two lines.',
  },
  {
    name: 'notesAndComments',
    label: 'Include footnotes, comments and speaker notes',
    hint: 'As well as the main text, headers and footers.',
  },
  {
    name: 'documentProperties',
    label: 'Include document properties',
    hint: 'Such as the title and the company, which Office shows under File, Info.',
  },
  {
    name: 'linkTargets',
    label: 'Include link addresses',
    hint: 'The address a link opens. The text of a link is always included.',
  },
];

/** The options that apply to every change, folded away until they are wanted. */
export function OptionsPanel() {
  const current = options.value;
  return (
    <details class="side-section replace-options">
      <summary>
        <h3>Options</h3>
        <Icon name="chevron-down" />
      </summary>
      <div class="replace-option-list">
        {OPTIONS.map(({ name, label, hint }) => (
          <Switch
            key={name}
            checked={current[name]}
            onChange={(event) => setOption(name, event.currentTarget.checked)}
          >
            <span class="replace-option">
              {label}
              <small>{hint}</small>
            </span>
          </Switch>
        ))}
      </div>
    </details>
  );
}
