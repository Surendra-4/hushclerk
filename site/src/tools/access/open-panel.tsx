import { pickFiles } from '@odt/app-kit';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { Button, Dropzone, Icon, OpeningPanel, PageDropTarget, ProblemNotice, ToolStart } from '../../ui';
import type { AccessStore, Stage } from './store';
import { SAMPLE } from './words';

/** How the name of an Access database ends. A database saved under another name opens all the same. */
export const ACCEPT: readonly string[] = ['.accdb', '.mdb'];

/** Said over the page while a file is held above it. */
export const DROP_LABEL = 'Drop a database to open it';

/** Asks for a database and opens it in place of the one on screen or the one that waits for its password. */
export async function openAnother(store: AccessStore): Promise<void> {
  const [picked] = await pickFiles({ accept: ACCEPT.join(',') });
  if (picked !== undefined) store.openFile(picked.file);
}

interface PasswordFormProps {
  store: AccessStore;
  stage: Extract<Stage, { kind: 'password' }>;
}

/** The panel when the database has a password: a field for it, in place. */
function PasswordForm({ store, stage }: PasswordFormProps) {
  const { file, wrong, checking } = stage;
  const [password, setPassword] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const id = useId();

  // The field is where the visitor goes on: when the form appears, and again after a wrong password.
  // Not for one who has gone elsewhere while the file or the password was tried.
  useEffect(() => {
    if (checking || !stage.mayFocus(form.current)) return;
    const field = form.current?.querySelector('input');
    field?.focus();
    field?.select();
  }, [checking]);

  return (
    <form
      ref={form}
      class="dropzone"
      data-layout="hero"
      onSubmit={(event) => {
        event.preventDefault();
        if (password !== '') store.tryPassword(password);
      }}
    >
      <Icon name="lock" size={32} />
      <h2 class="dropzone-title" id={`${id}-title`}>
        {file.name} has a password
      </h2>
      <p class="dropzone-hint">Enter it to open the database. It is checked on this computer and is not sent anywhere.</p>
      <div class="access-password-row">
        {/* The kit's text box is for text and searches; a password takes the browser's own field. */}
        <input
          class="input"
          type="password"
          aria-label="Password"
          autocomplete="off"
          value={password}
          aria-invalid={wrong && !checking ? 'true' : undefined}
          aria-describedby={wrong && !checking ? `${id}-wrong` : `${id}-title`}
          onInput={(event) => setPassword(event.currentTarget.value)}
        />
        <Button type="submit" variant="inverse" busy={checking}>
          Open
        </Button>
      </div>
      {wrong && !checking && (
        <p class="access-password-wrong" id={`${id}-wrong`} role="alert">
          <Icon name="alert" />
          That password does not open this database. Check it and try again.
        </p>
      )}
      <button type="button" class="on-accent-link" onClick={() => void openAnother(store)}>
        Open another file
      </button>
    </form>
  );
}

export interface OpenPanelProps {
  store: AccessStore;
  stage: Exclude<Stage, { kind: 'open' }>;
  /** Names what the tool takes. */
  prompt: string;
}

/**
 * The hero panel in each of its states: waiting for a file, with the reason when the last one
 * did not open; reading one; asking for its password.
 */
export function OpenPanel({ store, stage, prompt }: OpenPanelProps) {
  return (
    <ToolStart
      waiting={stage.kind === 'empty'}
      notice={stage.kind === 'empty' && stage.problem !== undefined && <ProblemNotice problem={stage.problem} />}
    >
      {stage.kind === 'empty' && (
        <Dropzone layout="hero" accept={ACCEPT} prompt={prompt} sample={SAMPLE} onFiles={store.takeFiles} />
      )}
      {stage.kind === 'opening' && (
        <OpeningPanel
          icon="database"
          name={stage.file.name}
          size={stage.file.size}
          step={stage.phase === 'reading' ? 'Reading the database' : 'Unlocking the database'}
          progress={{ value: stage.done, max: stage.total, count: `${Math.floor((stage.done / stage.total) * 100)}%` }}
          onCancel={store.giveUp}
        />
      )}
      {stage.kind === 'password' && <PasswordForm store={store} stage={stage} />}
      {/* A file dropped anywhere while one is being read or is waiting for its password takes its place. */}
      {stage.kind !== 'empty' && <PageDropTarget accept={ACCEPT} label={DROP_LABEL} onFiles={store.takeFiles} />}
    </ToolStart>
  );
}
