import type { TargetedClipboardEvent } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { Button } from '../../ui/button';
import { Chip } from '../../ui/chip';
import { Field, TextInput } from '../../ui/field';
import { focusNext } from '../../ui/focus-next';
import { counted } from '../../ui/format-count';
import { Notice } from '../../ui/notice';
import { isBlank, isListPaste, MAX_RULES, problemOf } from './rules';
import type { RuleDraft } from './rules';
import { addRule, clearRules, editRule, pasteLeftOut, pasteRules, removeRule, rules } from './store';

interface RuleRowProps {
  rule: RuleDraft;
  /** Its place in the list, counted from 1, which tells the rules apart for a screen reader. */
  number: number;
  removable: boolean;
}

function RuleRow({ rule, number, removable }: RuleRowProps) {
  const { id } = rule;

  const takePaste = (event: TargetedClipboardEvent<HTMLInputElement>): void => {
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (!isListPaste(text)) return;
    event.preventDefault();
    const field = event.currentTarget;
    const selection = { start: field.selectionStart ?? 0, end: field.selectionEnd ?? field.value.length };
    pasteRules(id, selection, text);
  };

  return (
    <li class="replace-rule" aria-label={`Change ${number}`}>
      <div class="replace-rule-tools">
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          icon="trash"
          aria-label={`Remove change ${number}`}
          disabled={!removable}
          onClick={({ currentTarget }) => {
            const list = currentTarget.closest('ol');
            removeRule(id);
            // The change that took its place, or the last one.
            focusNext(() => {
              const fields = list?.querySelectorAll<HTMLElement>('[data-find-of]') ?? [];
              return fields[Math.min(number, fields.length) - 1];
            });
          }}
        />
      </div>
      <Field label="Find" error={problemOf(rule)}>
        <TextInput
          value={rule.find}
          spellcheck={false}
          autocomplete="off"
          autocapitalize="off"
          data-find-of={id}
          onInput={(event) => editRule(id, { find: event.currentTarget.value })}
          onPaste={takePaste}
        />
      </Field>
      <Field
        label="Replace with"
        hint={rule.regex ? 'Write $1 for what the first pair of brackets found, $2 for the second.' : undefined}
      >
        <TextInput
          value={rule.replace}
          spellcheck={false}
          autocomplete="off"
          autocapitalize="off"
          onInput={(event) => editRule(id, { replace: event.currentTarget.value })}
        />
      </Field>
      <div class="replace-rule-switches">
        <Chip pressed={rule.matchCase} onClick={() => editRule(id, { matchCase: !rule.matchCase })}>
          Match case
        </Chip>
        <Chip pressed={rule.wholeWord} onClick={() => editRule(id, { wholeWord: !rule.wholeWord })}>
          Whole word
        </Chip>
        <Chip
          pressed={rule.regex}
          title="Read what is in Find as a pattern (a regular expression)"
          onClick={() => editRule(id, { regex: !rule.regex })}
        >
          Pattern
        </Chip>
      </div>
    </li>
  );
}

/** "Clear all", which asks once more before it empties a list of several changes. */
function ClearAll({ typed }: { typed: number }) {
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (typed === 0) return null;

  const clear = (): void => {
    clearRules();
    setAsking(false);
    focusNext(() => document.querySelector<HTMLElement>('[data-find-of]'));
  };

  if (!asking) {
    return (
      <Button
        ref={button}
        variant="ghost"
        size="sm"
        onClick={() => {
          if (typed === 1) {
            clear();
            return;
          }
          setAsking(true);
          // Not to "Remove": the key that asked, pressed twice, would then have removed them all.
          focusNext(() => button.current);
        }}
      >
        Clear all
      </Button>
    );
  }
  return (
    <div class="side-confirm" role="group" aria-label={`Remove all ${counted(typed, 'change')}?`}>
      <span>Remove all {typed}?</span>
      <Button variant="danger" size="sm" onClick={clear}>
        Remove
      </Button>
      <Button
        ref={button}
        variant="ghost"
        size="sm"
        onClick={() => {
          setAsking(false);
          focusNext(() => button.current);
        }}
      >
        Keep
      </Button>
    </div>
  );
}

/** The list of changes: what to find, what to put in its place, and how strictly to match. */
export function RulesPanel() {
  const list = rules.value;
  const section = useRef<HTMLElement>(null);
  const leftOut = pasteLeftOut.value;

  const add = (): void => {
    const id = addRule();
    // The new rule's field exists once the list has been drawn again.
    requestAnimationFrame(() => section.current?.querySelector<HTMLElement>(`[data-find-of="${id}"]`)?.focus());
  };

  return (
    <section ref={section} class="side-section" aria-labelledby="replace-changes">
      <div class="side-head">
        {/* The headings of the settings do not hang on the one over the files: on a narrow screen they come first. */}
        <h2 id="replace-changes" tabIndex={-1}>
          Changes
        </h2>
        <ClearAll typed={list.filter((rule) => !isBlank(rule)).length} />
      </div>
      <ol class="replace-rules">
        {list.map((rule, index) => (
          // The blank rule at the end is the one that is always there: removing it would only bring it back.
          <RuleRow
            key={rule.id}
            rule={rule}
            number={index + 1}
            removable={index < list.length - 1 || !isBlank(rule)}
          />
        ))}
      </ol>
      <div class="replace-add">
        <Button size="sm" icon="plus" disabled={list.length >= MAX_RULES} onClick={add}>
          Add a change
        </Button>
        <p class="field-hint">
          To add a whole list at once, paste two columns from Excel into a Find field: what to find, then what to
          replace it with.
        </p>
      </div>
      {leftOut > 0 && (
        <Notice tone="warning" title={`${counted(leftOut, 'line was', 'lines were')} left out`}>
          <p>What you pasted is longer than the list of changes, which holds {counted(MAX_RULES, 'change')}.</p>
        </Notice>
      )}
    </section>
  );
}
