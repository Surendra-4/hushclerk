import { pickFiles } from '@odt/app-kit';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { Button, counted, FileTypeTag, Notice, PageDropTarget } from '../../ui';
import { ExportPanel } from './export-panel';
import { ACCEPT, DROP_LABEL } from './open-panel';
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

  // The tables are where the visitor goes on, so the keyboard starts there. On a narrow screen
  // the list is not drawn and the drop-down stands in for it.
  useEffect(() => {
    const list = workspace.current?.querySelector<HTMLElement>('[role="listbox"]') ?? null;
    const pick = workspace.current?.querySelector<HTMLElement>('select') ?? null;
    const drawn = list !== null && list.offsetParent !== null;
    (drawn ? list : pick)?.focus({ preventScroll: true });
  }, [database]);

  const openAnother = async (): Promise<void> => {
    const [picked] = await pickFiles({ accept: ACCEPT.join(',') });
    if (picked !== undefined) store.openFile(picked.file);
  };

  return (
    <div ref={workspace} class="workspace">
      <PageDropTarget accept={ACCEPT} label={DROP_LABEL} onFiles={store.takeFiles} />
      <section class="workspace-main" aria-label={file.name}>
        <div class="workspace-bar">
          <FileTypeTag fileName={file.name} />
          <h2 class="access-bar-name" title={file.name}>
            {file.name}
          </h2>
          <span class="access-bar-facts">
            {database.format}, {tableTally(database)}
          </span>
          <span class="toolbar-spacer" />
          <Button size="sm" icon="folder" onClick={() => void openAnother()}>
            Open another file
          </Button>
        </div>
        {leftOut > 0 && (
          <div class="access-note">
            <Notice>
              One database opens at a time, so {counted(leftOut, 'other file was', 'other files were')} left out.
            </Notice>
          </div>
        )}
        <div class="access-panes">
          <TableList entries={entries} selected={selected} onSelect={store.showTable} />
          <TableView store={store} entries={entries} entry={entries.find((entry) => entry.name === selected)} />
        </div>
      </section>
      <ExportPanel store={store} database={database} file={file} unlockPrompt={unlockPrompt} />
    </div>
  );
}
