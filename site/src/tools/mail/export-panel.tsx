import type { MailFolder } from '@odt/mail/model';
import { useEffect, useId, useRef } from 'preact/hooks';
import { Button, Field, Notice, Progress, Segmented, Select, Switch, UnlockPanel, formatCount, useLicence } from '../../ui';
import { freeAllowance, scopeCount } from './export-plan';
import type { ExportFormat, ExportScope } from './export-plan';
import type { OpenedMail } from './mail.worker';
import type { ExportState, MailStore } from './store';
import { FORMAT_WORDS, exportCount, exportLabel, exportSummary, limitFacts, messages } from './words';

const FORMATS: readonly ExportFormat[] = ['eml', 'mbox', 'pdf', 'index', 'attachments'];

interface RunningProps {
  store: MailStore;
  state: Extract<ExportState, { kind: 'running' }>;
}

/** An export under way: how many messages so far, and a way to stop it. */
function Running({ store, state }: RunningProps) {
  const { done, total } = state;
  return (
    <>
      {/* Read out once, not on every count. */}
      <p class="sr-only" role="status">
        Exporting
      </p>
      <Progress
        label={total === 0 ? 'Getting ready' : 'Exporting'}
        value={done}
        max={Math.max(total, 1)}
        count={total === 0 ? undefined : exportCount(done, total)}
      />
      <Button block onClick={store.cancelExport}>
        Cancel
      </Button>
    </>
  );
}

interface DoneProps {
  store: MailStore;
  state: Extract<ExportState, { kind: 'done' }>;
}

/** An export that has finished: what the ZIP holds, what it does not, and the ZIP itself once more. */
function Done({ store, state }: DoneProps) {
  return (
    <>
      <Notice tone={state.failed === 0 ? 'success' : 'warning'} title={`${state.fileName} was downloaded`}>
        <p>{exportSummary(state.format, state.exported, state.failed)}</p>
      </Notice>
      <Button variant="primary" size="lg" block icon="download" onClick={store.downloadAgain}>
        Download ZIP
      </Button>
      <p class="side-note">Change anything above to set up another export.</p>
    </>
  );
}

/** What a scope takes, said under the choice. */
function scopeFacts(scope: ExportScope, count: number, folder: MailFolder | undefined, mail: OpenedMail): string {
  if (scope === 'ticked') {
    return count === 0 ? 'No messages are ticked yet. Tick them in the list.' : `${messages(count)} ticked in the list.`;
  }
  if (scope === 'folder') return `${folder?.name ?? 'This folder'}: ${messages(count)}.`;
  return mail.folders.length > 1 ? `${messages(count)} in ${formatCount(mail.folders.length)} folders.` : `${messages(count)}.`;
}

export interface ExportPanelProps {
  store: MailStore;
  mail: OpenedMail;
  /** Said where the free part of an export ends. From the page's copy. */
  unlockPrompt: string;
}

/**
 * The side panel: which messages to export and as what, and the one action that says exactly
 * what it will do. Where the export is larger than the free limit and there is no licence, the
 * action is the unlock panel with an export of the first messages.
 */
export function ExportPanel({ store, mail, unlockPrompt }: ExportPanelProps) {
  const { unlocked } = useLicence('mail');
  const scope = store.scope.value;
  const format = store.format.value;
  const state = store.exporting.value;
  const folder = mail.folders.find((candidate) => candidate.id === store.folderId.value);
  const flat = mail.folders.length === 1;
  // Read so that the count is drawn again when a message is ticked.
  const ticked = store.ticksChanged.value >= 0 ? store.tickedCount() : 0;
  const count = scopeCount(scope, { ticked, folder: folder?.messageCount ?? 0, mailbox: mail.messageCount });
  const { locked, free } = freeAllowance(count, unlocked);
  const titleId = useId();
  const actions = useRef<HTMLDivElement>(null);
  const settled = useRef(false);

  // The button that was pressed gives way to another when an export starts or ends, and the focus
  // it held would be lost: the button that took its place gets it.
  useEffect(() => {
    if (!settled.current) {
      settled.current = true;
      return;
    }
    if (document.activeElement === document.body) actions.current?.querySelector<HTMLElement>('button, a')?.focus();
  }, [state.kind]);

  const scopes: { value: ExportScope; label: string }[] = flat
    ? [
        { value: 'ticked', label: 'Ticked' },
        { value: 'mailbox', label: 'All messages' },
      ]
    : [
        { value: 'ticked', label: 'Ticked' },
        { value: 'folder', label: 'This folder' },
        { value: 'mailbox', label: 'Whole mailbox' },
      ];

  return (
    <aside class="workspace-side mail-export" aria-labelledby={titleId}>
      <div class="side-scroll">
        <section class="side-section">
          <h3 id={titleId}>Export</h3>
          <div class="field">
            <span class="field-label">Messages</span>
            <Segmented label="Messages to export" value={scope} options={scopes} onChange={(next) => store.choose({ scope: next })} />
            <p class="field-hint">{scopeFacts(scope, count, folder, mail)}</p>
          </div>
          <Field label="Export as" hint={FORMAT_WORDS[format].hint}>
            <Select
              value={format}
              onChange={(event) => {
                const next = FORMATS.find((candidate) => candidate === event.currentTarget.value);
                if (next !== undefined) store.choose({ format: next });
              }}
            >
              {FORMATS.map((value) => (
                <option key={value} value={value}>
                  {FORMAT_WORDS[value].label}
                </option>
              ))}
            </Select>
          </Field>
          {format === 'pdf' && (
            <Switch
              checked={store.attachments.value}
              onChange={(event) => store.choose({ attachments: event.currentTarget.checked })}
            >
              Save attachments beside each PDF
            </Switch>
          )}
          {format !== 'index' && (
            <Switch checked={store.index.value} onChange={(event) => store.choose({ index: event.currentTarget.checked })}>
              Include a spreadsheet listing every message
            </Switch>
          )}
        </section>
      </div>
      <div ref={actions} class="side-actions">
        {state.kind === 'running' && <Running store={store} state={state} />}
        {state.kind === 'done' && <Done store={store} state={state} />}
        {(state.kind === 'idle' || state.kind === 'failed') && (
          <>
            {state.kind === 'failed' && (
              <Notice tone="danger" title={state.problem.message}>
                <p>{state.problem.advice}</p>
              </Notice>
            )}
            {count === 0 && (
              <>
                <Button variant="primary" size="lg" block icon="download" disabled>
                  Export
                </Button>
                <p class="side-note">
                  {scope === 'ticked' ? 'Tick messages in the list, or choose a folder or the whole mailbox.' : 'There are no messages here to export.'}
                </p>
              </>
            )}
            {count > 0 && locked && (
              <UnlockPanel
                product="mail"
                title={`Export all ${messages(count)}`}
                text={`${unlockPrompt} ${limitFacts(count)}`}
                action={{ label: `Export the first ${free}`, onSelect: () => void store.runExport(free) }}
              />
            )}
            {count > 0 && !locked && (
              <>
                <Button
                  variant="primary"
                  size="lg"
                  block
                  icon="download"
                  title={exportLabel(format, count)}
                  onClick={() => void store.runExport(null)}
                >
                  <span class="mail-action-label">{exportLabel(format, count)}</span>
                </Button>
                <p class="side-note">You get one ZIP, with a report inside that names anything left out and why.</p>
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
