import { fileType } from './file-type';

export interface FileTypeTagProps {
  fileName: string;
}

/** The kind of a file as a small coloured tag, DOCX or PDF, read from the extension of its name. */
export function FileTypeTag({ fileName }: FileTypeTagProps) {
  const { label, kind } = fileType(fileName);
  return (
    <span class="filetype" data-kind={kind}>
      {label}
    </span>
  );
}
