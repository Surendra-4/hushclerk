import { formatBytes, pickFiles } from '@odt/app-kit';
import { useEffect, useRef } from 'preact/hooks';
import { Button, counted, Notice, PageDropTarget, WorkspaceBar } from '../../ui';
import { markAccepted } from '../../ui/intake';
import { ExportPanel } from './export-panel';
import { FolderPick, FolderTree } from './folder-tree';
import { KINDS } from './kinds';
import { MessageList } from './message-list';
import { MessagePane } from './message-pane';
import { LeftOut } from './open-panel';
import type { MailStore, Stage } from './store';
import { messages } from './words';

export interface InboxProps {
  store: MailStore;
  stage: Extract<Stage, { kind: 'open' }>;
  /** Said where the free part of an export ends. From the page's copy. */
  unlockPrompt: string;
}

/**
 * Open mail, laid out as an inbox: the folders, the messages of one folder, the message that is
 * open, and the export beside them. A mailbox of one list has no folders to show.
 */
export function Inbox({ store, stage, unlockPrompt }: InboxProps) {
  const { source, mail, leftOut, mayFocus } = stage;
  const kind = KINDS[store.kind];
  const flat = mail.folders.length === 1;
  const folderId = store.folderId.value;
  const folder = mail.folders.find((candidate) => candidate.id === folderId);
  const reading = store.reading.value;
  const workspace = useRef<HTMLDivElement>(null);

  // The list is where the visitor goes on, so the keyboard starts there, unless they have gone on by now.
  useEffect(() => {
    if (mayFocus()) workspace.current?.querySelector<HTMLElement>('[role="grid"]')?.focus({ preventScroll: true });
  }, [mail]);

  // On a narrow screen the message takes the place of the list, and the focus goes with it.
  useEffect(() => {
    if (reading.kind !== 'shown') return;
    const list = workspace.current?.querySelector<HTMLElement>('.mail-list');
    // Unless the visitor has meanwhile left the list it was opened from.
    if (list?.offsetParent === null && reading.mayFocus(list)) {
      workspace.current?.querySelector<HTMLElement>('.mail-subject')?.focus({ preventScroll: true });
    }
  }, [reading]);

  const backToList = (): void => {
    store.closeMessage();
    // Once the list has been drawn in the message's place, the keyboard goes back to it.
    setTimeout(() => workspace.current?.querySelector<HTMLElement>('[role="grid"]')?.focus({ preventScroll: true }));
  };

  const openAnother = async (): Promise<void> => {
    const picked = await pickFiles({ mode: kind.multiple ? 'multiple' : 'single', accept: kind.accept.join(',') });
    if (picked.length > 0) store.takeFiles(markAccepted(picked, kind.accept), []);
  };

  return (
    <div ref={workspace} class="workspace mail-workspace" data-view={reading.kind === 'none' ? 'list' : 'message'}>
      <PageDropTarget accept={kind.accept} label={kind.dropLabel} onFiles={store.takeFiles} />
      <section class="workspace-main" aria-label={source.name}>
        <WorkspaceBar
          // Several files have no one name to read a type from.
          fileName={/\.[a-z0-9]+$/i.test(source.name) ? source.name : undefined}
          title={source.name}
          facts={`${formatBytes(source.size)}, ${messages(mail.messageCount)}`}
        >
          <Button size="sm" icon="folder" onClick={() => void openAnother()}>
            {kind.openAnother}
          </Button>
        </WorkspaceBar>
        {leftOut.length > 0 && (
          <div class="workspace-note">
            <Notice tone="warning" title={`${counted(leftOut.length, 'file was', 'files were')} left out`}>
              <LeftOut files={leftOut} />
            </Notice>
          </div>
        )}
        <div class="workspace-panes mail-panes" data-folders={flat ? 'none' : undefined}>
          {!flat && <FolderTree folders={mail.folders} current={folderId} onChoose={store.showFolder} />}
          {!flat && <FolderPick folders={mail.folders} current={folderId} onChoose={store.showFolder} />}
          <MessageList store={store} folderCount={folder?.messageCount ?? 0} />
          <MessagePane store={store} reading={reading} onBack={backToList} />
        </div>
      </section>
      <ExportPanel store={store} mail={mail} unlockPrompt={unlockPrompt} />
    </div>
  );
}
