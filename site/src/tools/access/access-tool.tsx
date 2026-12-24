import { useEffect, useMemo } from 'preact/hooks';
import { OpenPanel } from './open-panel';
import { createAccessStore } from './store';
import { Workspace } from './workspace';
import './access.css';

export interface AccessToolProps {
  /** Names what the tool takes, on the drop panel. From the page's copy. */
  prompt: string;
  /** Said where the free part of the export ends. From the page's copy. */
  unlockPrompt: string;
}

/**
 * The Access to Excel screen: a drop panel that gives way to the tables of the database, a table
 * to look through, and the export. On the server and until it mounts it draws the drop panel.
 */
export function AccessTool({ prompt, unlockPrompt }: AccessToolProps) {
  const store = useMemo(createAccessStore, []);
  useEffect(() => {
    // Now, not when the first file arrives: the visitor may have gone offline by then.
    store.start();
    return () => store.dispose();
  }, [store]);

  const stage = store.stage.value;
  return stage.kind === 'open' ? (
    <Workspace store={store} stage={stage} unlockPrompt={unlockPrompt} />
  ) : (
    <OpenPanel store={store} stage={stage} prompt={prompt} />
  );
}
