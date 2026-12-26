import { useEffect, useMemo } from 'preact/hooks';
import type { MailKind } from './engine/open-files';
import type { ExportFormat } from './export-plan';
import { Inbox } from './inbox';
import { OpenPanel } from './open-panel';
import { createMailStore } from './store';
import './mail.css';

export interface MailToolProps {
  /**
   * What the page opens: 'olm' for Outlook for Mac archives, 'mbox' for mbox files such as a
   * Google Takeout backup, 'messages' for loose Outlook .msg and .eml files.
   */
  kind: MailKind;
  /** Names what the page takes, on the drop panel. From the page's copy. */
  prompt: string;
  /** Said where the free part of an export ends. From the page's copy. */
  unlockPrompt: string;
  /** The format an export starts on, for a page about one of them. Default: PDF for loose files, EML for the rest. */
  startFormat?: ExportFormat;
}

/**
 * The mail screen of every mail page: a drop panel that gives way to the mail laid out as
 * an inbox, with the export beside it. On the server and until it mounts it draws the drop panel.
 */
export function MailTool({ kind, prompt, unlockPrompt, startFormat }: MailToolProps) {
  const store = useMemo(() => createMailStore(kind, startFormat), [kind, startFormat]);
  useEffect(() => {
    // Now, not when the first file arrives: the visitor may have gone offline by then.
    store.start();
    return () => store.dispose();
  }, [store]);

  const stage = store.stage.value;
  return stage.kind === 'open' ? (
    <Inbox store={store} stage={stage} unlockPrompt={unlockPrompt} />
  ) : (
    <OpenPanel store={store} stage={stage} prompt={prompt} />
  );
}
