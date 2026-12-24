export interface FilePathProps {
  /** A path with forward slashes: "Contracts/2024/lease.docx". */
  path: string;
}

/**
 * A file's path in three pieces, so that a long path gives way in its folders and not in the name:
 * the folders above go first, then the folder the file sits in. The whole path is in the tooltip.
 */
export function FilePath({ path }: FilePathProps) {
  const name = path.lastIndexOf('/') + 1;
  const folder = path.lastIndexOf('/', name - 2) + 1;
  return (
    <span class="replace-path" title={path}>
      {folder > 0 && <span class="replace-path-above">{path.slice(0, folder)}</span>}
      {name > 0 && <span class="replace-path-folder">{path.slice(folder, name)}</span>}
      <span class="replace-path-name">{path.slice(name)}</span>
    </span>
  );
}
