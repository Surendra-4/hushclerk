import { formatBytes } from '@odt/app-kit';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { Button, Dropzone, Icon, Notice, PageDropTarget, Progress } from '../../ui';
import type { AccessStore, Stage } from './store';

/** How the name of an Access database ends. A database saved under another name opens all the same. */
export const ACCEPT: readonly string[] = ['.accdb', '.mdb'];

/** Said over the page while a file is held above it. */
export const DROP_LABEL = 'Drop a database to open it';

interface OpeningProps {
  store: AccessStore;
  stage: Extract<Stage, { kind: 'opening' }>;
}

/** The panel while a file is read: which file, how large, how far along, and a way out. */
function Opening({ store, stage }: OpeningProps) {
  const { file, phase, done, total } = stage;
  return (
    <div class="dropzone" data-layout="hero" aria-busy="true">
      <Icon name="database" size={32} />
      <h2 class="dropzone-title">{file.name}</h2>
      <p class="dropzone-size">{formatBytes(file.size)}</p>
      <p class="sr-only" role="status">
        Reading {file.name}
      </p>
      <Progress
        label={phase === 'reading' ? 'Reading the database' : 'Unlocking the database'}
        value={done}
        max={total}
        count={`${Math.floor((done / total) * 100)}%`}
      />
      <button type="button" class="on-accent-link" onClick={store.giveUp}>
        Cancel
      </button>
    </div>
  );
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
  const wrongId = useId();

  // The field is where the visitor goes on: when the form appears, and again after a wrong password.
  useEffect(() => {
    if (checking) return;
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
      <h2 class="dropzone-title">{file.name} has a password</h2>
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
          aria-describedby={wrong && !checking ? wrongId : undefined}
          onInput={(event) => setPassword(event.currentTarget.value)}
        />
        <Button type="submit" variant="inverse" busy={checking}>
          Open
        </Button>
      </div>
      {wrong && !checking && (
        <p class="access-password-wrong" id={wrongId} role="alert">
          <Icon name="alert" />
          That password does not open this database. Check it and try again.
        </p>
      )}
      <button type="button" class="on-accent-link" onClick={store.giveUp}>
        Choose another file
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
  const panel = useRef<HTMLDivElement>(null);
  const before = useRef(stage.kind);

  // Back at the start after a file was given up or did not open: the button that adds one is where to go on.
  useEffect(() => {
    if (stage.kind === 'empty' && before.current !== 'empty') panel.current?.querySelector('button')?.focus();
    before.current = stage.kind;
  }, [stage.kind]);

  return (
    <div ref={panel} class="tool-start">
      {stage.kind === 'empty' && stage.problem !== undefined && (
        <Notice tone="danger" title={stage.problem.message}>
          <p>{stage.problem.advice}</p>
        </Notice>
      )}
      {stage.kind === 'empty' && <Dropzone layout="hero" accept={ACCEPT} prompt={prompt} onFiles={store.takeFiles} />}
      {stage.kind === 'opening' && <Opening store={store} stage={stage} />}
      {stage.kind === 'password' && <PasswordForm store={store} stage={stage} />}
      {/* A file dropped anywhere while one is being read or is waiting for its password takes its place. */}
      {stage.kind !== 'empty' && <PageDropTarget accept={ACCEPT} label={DROP_LABEL} onFiles={store.takeFiles} />}
    </div>
  );
}
