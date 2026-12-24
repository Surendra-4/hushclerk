import { formatBytes } from '@odt/app-kit';
import { Badge } from '../../ui/badge';
import { DataGrid } from '../../ui/data-grid';
import type { GridColumn } from '../../ui/data-grid';
import { FileTypeTag } from '../../ui/file-type-tag';
import { FilePath } from './file-path';
import type { JobFile } from './files';
import { files } from './store';

const columns: readonly GridColumn<JobFile>[] = [
  {
    key: 'type',
    header: 'Type',
    width: 4.25,
    cell: (file) => (
      <span class="replace-type">
        <FileTypeTag fileName={file.file.name} />
      </span>
    ),
  },
  {
    key: 'file',
    header: 'File',
    width: { min: 12 },
    cell: (file) => (
      <span class="replace-listed" data-skipped={file.kind === null ? '' : undefined}>
        <FilePath path={file.path} />
        {file.kind === null && <Badge tone="warning">Skipped</Badge>}
      </span>
    ),
  },
  { key: 'size', header: 'Size', width: 6, align: 'end', cell: (file) => formatBytes(file.file.size) },
];

/** The files as they were added, before any preview: what each is, where it sat, and how large it is. */
export function FileList() {
  const listed = files.value;
  return (
    <>
      <div class="replace-summary">
        <p class="replace-lead">Nothing has been changed. List your changes, then preview every match.</p>
      </div>
      <div class="replace-grid" style={{ '--rows': String(listed.length) }}>
        <DataGrid label="Files" columns={columns} rows={listed} />
      </div>
    </>
  );
}
