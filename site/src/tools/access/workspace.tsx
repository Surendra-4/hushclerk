import { useEffect, useMemo, useRef } from 'preact/hooks';
import { Button, counted, focusWithRing, Notice, PageDropTarget, WorkspaceBar } from '../../ui';
import { ExportPanel } from './export-panel';
import { ACCEPT, DROP_LABEL, openAnother } from './open-panel';
import type { AccessStore, Stage } from './store';
import { tableEntries } from './table-entries';
import { TableList } from './table-list';
import { TableView } from './table-view';
import { tableTally } from './words';

export interface WorkspaceProps {
  store: AccessStore;
  stage: Extract<Stage, { kind: 'open' }>;
  /** Said where the free part of the export ends. From the page's copy. */
  unlockPrompt: string;
}

/** An open database: what it is, its tables, the open table, and the export beside them. */
export function Workspace({ store, stage, unlockPrompt }: WorkspaceProps) {
  const { file, database, leftOut } = stage;
  const entries = useMemo(() => tableEntries(database), [database]);
  const selected = store.selected.value;
  const workspace = useRef<HTMLDivElement>(null);

  // The tables are where the visitor goes on, so the keyboard starts there, unless they have gone
  // on by now. On a narrow screen the list is not drawn and the drop-down stands in for it.
  useEffect(() => {
    if (!stage.mayFocus()) return;
    const list = workspace.current?.querySelector<HTMLElement>('[role="listbox"]') ?? null;
    if (list !== null && list.offsetParent !== null) list.focus({ preventScroll: true });
    else focusWithRing(workspace.current?.querySelector('select'));
  }, [database]);

  return (
    <div ref={workspace} class="workspace">
      <PageDropTarget accept={ACCEPT} label={DROP_LABEL} onFiles={store.takeFiles} />
      <section class="workspace-main" aria-label={file.name}>
        <WorkspaceBar fileName={file.name} title={file.name} facts={`${database.format},`} moreFacts={tableTally(database)}>
          <Button size="sm" icon="folder" onClick={() => void openAnother(store)}>
            Open another file
          </Button>
        </WorkspaceBar>
        {leftOut > 0 && (
          <div class="workspace-note">
            <Notice tone="warning" title={`${counted(leftOut, 'file was', 'files were')} left out`}>
              <p>One database opens at a time.</p>
            </Notice>
          </div>
        )}
        <div class="workspace-panes access-panes">
          <TableList entries={entries} selected={selected} onSelect={store.showTable} />
          <TableView store={store} entries={entries} entry={entries.find((entry) => entry.name === selected)} />
        </div>
      </section>
      <ExportPanel store={store} database={database} file={file} unlockPrompt={unlockPrompt} />
    </div>
  );
}
