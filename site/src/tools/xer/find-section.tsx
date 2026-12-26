import type { ActivityStatus } from '@odt/xer';
import { Button } from '../../ui/button';
import { Chip } from '../../ui/chip';
import { Field, TextInput } from '../../ui/field';
import { focusNext } from '../../ui/focus-next';
import { clearFilter, filtered, filtering, project, search, setSearch, statuses, toggleStatus, view } from './store';
import { STATUS_NAMES, listedSentence } from './words';

const STATUSES: readonly ActivityStatus[] = ['notStarted', 'inProgress', 'completed'];

/** Finds activities by their ID or name, and lists them by status. */
export function FindSection() {
  const shown = project.value;
  if (shown === null) return null;
  const listed = statuses.value;

  return (
    <section class="side-section">
      <h3>Find</h3>
      <Field label="Activity ID or name">
        <TextInput
          type="search"
          value={search.value}
          autocomplete="off"
          spellcheck={false}
          onInput={(event) => setSearch(event.currentTarget.value)}
        />
      </Field>
      <div class="xer-chips" role="group" aria-label="Status">
        {STATUSES.map((status) => (
          <Chip key={status} pressed={listed.includes(status)} onClick={() => toggleStatus(status)}>
            {STATUS_NAMES[status]}
          </Chip>
        ))}
      </div>
      <p class="side-note" role="status">
        {filtered.value ? `Showing ${listedSentence(view.value.matchCount, shown.activityCount)}.` : ''}
      </p>
      {filtering.value && (
        <Button
          size="sm"
          onClick={({ currentTarget }) => {
            const section = currentTarget.closest('section');
            clearFilter();
            focusNext(() => section?.querySelector('input'));
          }}
        >
          Show every activity
        </Button>
      )}
    </section>
  );
}
