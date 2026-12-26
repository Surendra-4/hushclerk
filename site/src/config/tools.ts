import type { ProductId } from '@odt/license';
import type { IconName } from '../ui/icons';

/** The family a file belongs to, which decides the colour of its tag. */
export type FileKind = 'word' | 'excel' | 'powerpoint' | 'pdf' | 'access' | 'mail' | 'schedule';

export interface FileFormat {
  /** The extension in capitals, as it is shown on a tag. */
  readonly label: string;
  readonly kind: FileKind;
}

/** A page that runs a tool. */
export interface ToolPage {
  /** Route, with leading and trailing slash. */
  readonly path: string;
  readonly name: string;
  /** What a link to the page says where nothing beside it explains the name. */
  readonly linkText: string;
  /** The files the page takes in. */
  readonly formats: readonly FileFormat[];
}

/** One of the site's tools: its main page, and what the rest of the site calls it. */
export interface Tool extends ToolPage {
  /** The product a license key names to unlock this tool. */
  readonly id: ProductId;
  /** Position in every list of tools, counted from 1. */
  readonly number: number;
  /** For navigation and other tight spaces. */
  readonly shortName: string;
  /** The glyph on the tool's coloured tile. */
  readonly icon: IconName;
  /** Pages that offer the same tool for a neighbouring job. */
  readonly companions: readonly ToolPage[];
}

/** Every tool, in the order the site lists them. */
export const tools: readonly Tool[] = [
  {
    id: 'replace',
    number: 1,
    name: 'Batch Replace',
    linkText: 'Find and replace in many files',
    shortName: 'Replace',
    icon: 'replace',
    path: '/batch-replace/',
    formats: [
      { label: 'DOCX', kind: 'word' },
      { label: 'PPTX', kind: 'powerpoint' },
      { label: 'XLSX', kind: 'excel' },
    ],
    companions: [],
  },
  {
    id: 'access',
    number: 2,
    name: 'Access to Excel',
    linkText: 'Open an Access database',
    shortName: 'Access',
    icon: 'database',
    path: '/access-to-excel/',
    formats: [
      { label: 'ACCDB', kind: 'access' },
      { label: 'MDB', kind: 'access' },
    ],
    companions: [],
  },
  {
    id: 'mail',
    number: 3,
    name: 'Mailbox Converter',
    linkText: 'OLM viewer and converter',
    shortName: 'Mail',
    icon: 'mail',
    path: '/olm-converter/',
    formats: [{ label: 'OLM', kind: 'mail' }],
    companions: [
      {
        path: '/mbox-viewer/',
        name: 'MBOX Viewer',
        linkText: 'MBOX viewer',
        formats: [{ label: 'MBOX', kind: 'mail' }],
      },
      {
        path: '/mbox-to-pdf/',
        name: 'MBOX to PDF',
        linkText: 'Convert MBOX to PDF',
        formats: [{ label: 'MBOX', kind: 'mail' }],
      },
      {
        path: '/msg-to-pdf/',
        name: 'MSG to PDF',
        linkText: 'MSG and EML to PDF',
        formats: [
          { label: 'MSG', kind: 'mail' },
          { label: 'EML', kind: 'mail' },
        ],
      },
    ],
  },
  {
    id: 'xer',
    number: 4,
    name: 'Schedule Viewer',
    linkText: 'XER viewer for P6 schedules',
    shortName: 'Schedules',
    icon: 'gantt',
    path: '/xer-viewer/',
    formats: [{ label: 'XER', kind: 'schedule' }],
    companions: [],
  },
  {
    id: 'payslip',
    number: 5,
    name: 'PayslipSplit',
    linkText: 'Split a payroll PDF',
    shortName: 'Payslips',
    icon: 'payslip',
    path: '/payslip-splitter/',
    formats: [{ label: 'PDF', kind: 'pdf' }],
    companions: [],
  },
];

/** Every page that runs a tool: each tool's main page, then its companions. */
export const toolPages: readonly ToolPage[] = tools.flatMap((tool) => [tool, ...tool.companions]);

/** The tool a license key names as `id`. */
export function toolById(id: ProductId): Tool {
  const tool = tools.find((candidate) => candidate.id === id);
  if (tool === undefined) throw new Error(`No tool is configured for ${id}`);
  return tool;
}

/** The tool page, main or companion, served at `path`. */
export function toolPageAt(path: string): ToolPage {
  const page = toolPages.find((candidate) => candidate.path === path);
  if (page === undefined) throw new Error(`No tool page is configured at ${path}`);
  return page;
}
