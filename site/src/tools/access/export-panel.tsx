import type { DatabaseInfo, TableInfo } from '@odt/access';
import { useEffect, useId, useRef } from 'preact/hooks';
import { Button, Check, formatCount, Notice, Progress, Segmented, UnlockPanel, useLicence } from '../../ui';
import {
  downloadLabel,
  FREE_ROWS_PER_TABLE,
  limitedDownloadLabel,
  limitFacts,
  planExport,
  rowsWritten,
  tablesOverLimit,
  tablesToExport,
} from './export-plan';
import type { ExportFormat, ExportScope } from './export-plan';
import type { AccessStore, ExportState, SourceFile } from './store';
import { exportCount, exportSize, exportStep, exportSummary, exportTarget, formatHint } from './words';

const SCOPES: readonly { value: ExportScope; label: string }[] = [
  { value: 'current', label: 'This table' },
  { value: 'all', label: 'All tables' },
  { value: 'chosen', label: 'Chosen tables' },
];

const FORMATS: readonly { value: ExportFormat; label: string }[] = [
  { value: 'xlsx', label: 'Excel workbook' },
  { value: 'csv', label: 'CSV' },
];

interface ChosenTablesProps {
  store: AccessStore;
  tables: readonly TableInfo[];
}

/** The tables as a list to tick, for an export of some of them. */
function ChosenTables({ store, tables }: ChosenTablesProps) {
  const chosen = store.chosen.value;
  return (
    <div class="access-choose">
      <div class="toolbar">
        <Button
          size="sm"
          onClick={() => {
            store.chosen.value = new Set(tables.map((table) => table.name));
          }}
        >
          Tick all
        </Button>
        <Button
          size="sm"
          onClick={() => {
            store.chosen.value = new Set();
          }}
        >
          Untick all
        </Button>
        <span class="toolbar-spacer" />
        <span class="side-note">
          {formatCount(chosen.size)} of {formatCount(tables.length)} ticked
        </span>
      </div>
      <ul class="access-choose-list scroll">
        {tables.map((table) => (
          <li key={table.name}>
            <Check
              checked={chosen.has(table.name)}
              onChange={(event) => store.choose(table.name, event.currentTarget.checked)}
            >
              <span class="access-table-name">{table.name}</span>
              <span class="access-table-count">
                {formatCount(table.rowCount)}
                <span class="sr-only"> rows</span>
              </span>
            </Check>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface RunningProps {
  store: AccessStore;
  state: Extract<ExportState, { kind: 'running' }>;
}

/** An export under way: what it is writing, how many rows so far, and a way to stop it. */
function Running({ store, state }: RunningProps) {
  const { plan, progress } = state;
  const step = exportStep(plan, progress);
  return (
    <>
      {/* Read out when the step changes, which is once a table, and not on every count. */}
      <p class="sr-only" role="status">
        {step}
      </p>
      <Progress
        label={step}
        value={progress === undefined ? 0 : rowsWritten(plan, progress)}
        // A bar cannot be measured against nothing, and an export of empty tables has no rows.
        max={Math.max(plan.rows, 1)}
        count={progress === undefined ? undefined : exportCount(plan, progress)}
      />
      <p class="side-note">{exportTarget(plan, progress)}</p>
      <Button block onClick={store.cancelExport}>
        Cancel
      </Button>
    </>
  );
}

interface ResultProps {
  store: AccessStore;
  state: Extract<ExportState, { kind: 'done' | 'failed' }>;
  database: DatabaseInfo;
}

/** How the last export ended: the file that was downloaded and what it holds, or why there is none. */
function Result({ store, state, database }: ResultProps) {
  if (state.kind === 'failed') {
    return (
      <Notice tone="danger" title={state.problem.message}>
        <p>{state.problem.advice}</p>
      </Notice>
    );
  }
  const { whole, sentences } = exportSummary(state.plan, state.file, database);
  return (
    <Notice tone={whole ? 'success' : 'warning'} title={`${state.plan.fileName} was downloaded`}>
      <p>{sentences.join(' ')}</p>
      <div class="access-result-actions">
        <Button size="sm" icon="download" onClick={store.downloadAgain}>
          Download again
        </Button>
      </div>
    </Notice>
  );
}

/** Why there is nothing to export yet, under a button that cannot be pressed. */
function nothingToExport(scope: ExportScope, tableCount: number, selected: string | undefined): string {
  if (tableCount === 0) return 'This database has no tables with rows in this file.';
  if (scope === 'chosen') return 'Tick the tables to export.';
  return selected === undefined ? 'Open a table to export it.' : `${selected} has no rows in this file to export.`;
}

export interface ExportPanelProps {
  store: AccessStore;
  database: DatabaseInfo;
  file: SourceFile;
  /** Said where the free part of the export ends. From the page's copy. */
  unlockPrompt: string;
}

/**
 * The side panel: which tables to export and as what, and the one action that says exactly what
 * it will download. Where the export is larger than the free limit allows and there is no
 * licence, the action is the unlock panel with a download of the first rows.
 */
export function ExportPanel({ store, database, file, unlockPrompt }: ExportPanelProps) {
  const { unlocked } = useLicence('access');
  const scope = store.scope.value;
  const format = store.format.value;
  const selected = store.selected.value;
  const state = store.exporting.value;
  const titleId = useId();
  const actions = useRef<HTMLDivElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const settled = useRef(false);

  const tables = tablesToExport(database.tables, scope, selected, store.chosen.value);
  const over = unlocked ? [] : tablesOverLimit(tables);
  const plan = planExport(file.name, tables, format);
  const label = downloadLabel(plan);

  useEffect(() => {
    if (!settled.current) {
      settled.current = true;
      return;
    }
    // How the export ended is said at the foot of the settings, which may be scrolled out of view.
    result.current?.scrollIntoView({ block: 'nearest' });
    // The button that was pressed gives way to another when an export starts or ends, and the
    // focus it held would be lost: the button that took its place gets it.
    if (document.activeElement === document.body) actions.current?.querySelector<HTMLElement>('button, a')?.focus();
  }, [state.kind]);

  const chooseScope = (next: ExportScope): void => {
    // The list starts with the open table ticked, which shows what ticking does.
    if (next === 'chosen' && store.chosen.value.size === 0 && selected !== undefined) store.choose(selected, true);
    store.scope.value = next;
  };

  return (
    <aside class="workspace-side access-export" aria-labelledby={titleId}>
      <div class="side-scroll">
        <section class="side-section">
          <h3 id={titleId}>Export</h3>
          <div class="field">
            <span class="field-label">Tables</span>
            <Segmented label="Tables to export" value={scope} options={SCOPES} onChange={chooseScope} />
          </div>
          {scope === 'chosen' && <ChosenTables store={store} tables={database.tables} />}
          <div class="field">
            <span class="field-label">Format</span>
            <Segmented
              label="File format"
              value={format}
              options={FORMATS}
              onChange={(next) => {
                store.format.value = next;
              }}
            />
            <p class="field-hint">{formatHint(format, tables.length)}</p>
          </div>
        </section>
        {(state.kind === 'done' || state.kind === 'failed') && (
          <div ref={result} class="access-result">
            <Result store={store} state={state} database={database} />
          </div>
        )}
      </div>
      <div ref={actions} class="side-actions">
        {state.kind === 'running' ? (
          <Running store={store} state={state} />
        ) : (
          <>
            {tables.length === 0 && (
              <>
                <Button variant="primary" size="lg" block icon="download" disabled>
                  Download
                </Button>
                <p class="side-note">{nothingToExport(scope, database.tables.length, selected)}</p>
              </>
            )}
            {tables.length > 0 && over.length > 0 && (
              <UnlockPanel
                product="access"
                title="Export every row"
                text={`${unlockPrompt} ${limitFacts(over)}`}
                action={{
                  label: limitedDownloadLabel(tables.length),
                  onSelect: () => void store.runExport(planExport(file.name, tables, format, FREE_ROWS_PER_TABLE)),
                }}
              />
            )}
            {tables.length > 0 && over.length === 0 && (
              <>
                {/* The whole label as a tooltip too: a long file name is cut off inside the button. */}
                <Button
                  variant="primary"
                  size="lg"
                  block
                  icon="download"
                  title={label}
                  onClick={() => void store.runExport(plan)}
                >
                  <span class="access-action-label">{label}</span>
                </Button>
                <p class="side-note">{exportSize(plan)}</p>
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
