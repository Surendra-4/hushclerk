import { pickFiles } from '@odt/app-kit';
import type { OfficeKind } from '@odt/replace';
import { Badge } from '../../ui/badge';
import { Button } from '../../ui/button';
import { FileTypeTag } from '../../ui/file-type-tag';
import { counted, formatCount } from '../../ui/format-count';
import { MenuButton } from '../../ui/menu-button';
import { ACCEPT, countByKind } from './files';
import { addFiles, files } from './store';

/** For each kind, a name in its main format, which gives the tag its letters, and the kind in words. */
const KINDS: Readonly<Record<OfficeKind, { sample: string; name: string }>> = {
  word: { sample: 'file.docx', name: 'Word' },
  powerpoint: { sample: 'file.pptx', name: 'PowerPoint' },
  excel: { sample: 'file.xlsx', name: 'Excel' },
};

export interface WorkspaceBarProps {
  onStartOver: () => void;
}

/** The top of the workspace: how many files there are of each kind, and the ways to change the list. */
export function WorkspaceBar({ onStartOver }: WorkspaceBarProps) {
  const listed = files.value;
  const add = async (mode: 'multiple' | 'folder'): Promise<void> => {
    addFiles(await pickFiles({ mode, accept: ACCEPT.join(',') }));
  };

  return (
    <div class="workspace-bar">
      <h2 aria-live="polite">{counted(listed.length, 'file')}</h2>
      <ul class="replace-kinds" aria-label="Files by type">
        {countByKind(listed).map(({ kind, count }) =>
          kind === null ? (
            <li key="other">
              <Badge>
                {formatCount(count)} other<span class="sr-only"> {count === 1 ? 'file' : 'files'}</span>
              </Badge>
            </li>
          ) : (
            <li key={kind}>
              <FileTypeTag fileName={KINDS[kind].sample} />
              {formatCount(count)}
              <span class="sr-only">
                {' '}
                {KINDS[kind].name} {count === 1 ? 'file' : 'files'}
              </span>
            </li>
          ),
        )}
      </ul>
      <div class="replace-bar-actions">
        <MenuButton
          label="Add more"
          icon="plus"
          size="sm"
          items={[
            { label: 'Files', icon: 'files', onSelect: () => void add('multiple') },
            { label: 'A folder', icon: 'folder', onSelect: () => void add('folder') },
          ]}
        />
        <Button variant="ghost" size="sm" icon="refresh" onClick={onStartOver}>
          Start over
        </Button>
      </div>
    </div>
  );
}
