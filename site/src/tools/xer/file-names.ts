/** Characters that Windows, macOS or Linux refuse in a file name. */
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f]/g;

/**
 * The name of an exported file: the schedule file's own name with the new ending, and the
 * Project ID as well when the file holds several projects, so that two exports do not collide.
 */
export function exportFileName(sourceName: string, projectId: string, projectCount: number, ending: string): string {
  const dot = sourceName.lastIndexOf('.');
  const base = dot > 0 ? sourceName.slice(0, dot) : sourceName;
  const project = projectCount > 1 ? ` ${projectId.replace(FORBIDDEN, '_')}` : '';
  return `${base}${project}.${ending}`;
}
