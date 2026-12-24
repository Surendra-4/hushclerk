import { useState } from 'preact/hooks';
import {
  Badge,
  Button,
  Chip,
  DataGrid,
  Dropzone,
  Field,
  FileTypeTag,
  formatCount,
  Progress,
  Switch,
  TextInput,
  UnlockPanel,
} from '..';
import type { GridColumn } from '..';
import { Section, Specimen } from './specimen';

interface Match {
  file: string;
  place: string;
  before: string;
  found: string;
  after: string;
  becomes: string;
}

const matchFiles = ['Employment contract - template.docx', 'Board pack Q3.pptx', 'Price list 2026.xlsx', 'Staff handbook.docx'];
const places = ['Page 1, heading', 'Slide 4, title', 'Sheet Prices, cell B2', 'Page 12, footer', 'Slide 9, notes', 'Page 3, table'];
const phrases = [
  { before: 'This agreement is made with ', found: 'Northwind Traders', after: ' of 14 Harbour Road.', becomes: 'Northwind Global' },
  { before: 'Budget for ', found: 'FY 2025-26', after: ', approved by the board.', becomes: 'FY 2026-27' },
  { before: 'Write to us at ', found: '14 Harbour Road', after: ', Leeds.', becomes: '2 Station Square' },
];

const matches: readonly Match[] = Array.from({ length: 412 }, (_, index) => ({
  file: matchFiles[(index * 3 + Math.floor(index / 9)) % matchFiles.length] ?? '',
  place: places[(index * 5 + 2) % places.length] ?? '',
  ...(phrases[index % phrases.length] ?? { before: '', found: '', after: '', becomes: '' }),
}));

const matchColumns: readonly GridColumn<Match>[] = [
  {
    key: 'file',
    header: 'File',
    width: { min: 15 },
    cell: (match) => (
      <>
        <FileTypeTag fileName={match.file} /> {match.file}
      </>
    ),
  },
  { key: 'place', header: 'Where', width: 11 },
  {
    key: 'found',
    header: 'Found',
    width: { min: 18, grow: 2 },
    cell: (match) => (
      <>
        {match.before}
        <mark class="hit">{match.found}</mark>
        {match.after}
      </>
    ),
  },
  { key: 'becomes', header: 'Becomes', width: 11, cell: (match) => <ins class="new">{match.becomes}</ins> },
];

/** A whole tool screen put together from the kit, as the tools are asked to build theirs. */
export function WorkspaceGallery() {
  const [matchCase, setMatchCase] = useState(true);
  const [wholeWords, setWholeWords] = useState(false);
  const [footers, setFooters] = useState(true);

  return (
    <Section title="A workspace">
      <Specimen
        title="The kit in place"
        note="The layout classes from tool.css with the kit's components inside: the bar and the table in the main area, the settings and the one primary action in the side panel. Below 62rem the side panel drops under the table and the action sticks to the bottom of the screen."
      >
        <div class="workspace">
          <div class="workspace-main">
            <div class="workspace-bar">
              <h2>Preview</h2>
              <Badge tone="accent">{formatCount(matches.length)} matches in 97 files</Badge>
              <span class="toolbar-spacer" />
              <Button size="sm" icon="plus">
                Add files
              </Button>
              <Button size="sm" variant="ghost" icon="refresh">
                Start over
              </Button>
            </div>
            <div class="kit-table">
              <DataGrid label="Matches" columns={matchColumns} rows={matches} />
            </div>
          </div>
          <aside class="workspace-side" aria-label="Settings">
            <div class="side-scroll">
              <div class="side-section">
                <h3>Find and replace</h3>
                <Field label="Find">
                  <TextInput value="Northwind Traders" />
                </Field>
                <Field label="Replace with">
                  <TextInput value="Northwind Global" />
                </Field>
                <div class="toolbar">
                  <Chip pressed={matchCase} onClick={() => setMatchCase(!matchCase)}>
                    Match case
                  </Chip>
                  <Chip pressed={wholeWords} onClick={() => setWholeWords(!wholeWords)}>
                    Whole words
                  </Chip>
                </div>
              </div>
              <div class="side-section">
                <h3>Where to look</h3>
                <Switch checked={footers} onChange={(event) => setFooters(event.currentTarget.checked)}>
                  Headers and footers
                </Switch>
                <Switch>Comments and notes</Switch>
              </div>
              <div class="side-section">
                <h3>More files</h3>
                <Dropzone layout="compact" accept={['.docx', '.pptx', '.xlsx']} multiple prompt="Word, PowerPoint and Excel files." onFiles={() => {}} />
              </div>
              <UnlockPanel
                product="replace"
                title="Replace in all 97 files"
                text="The first 3 files are free. A licence covers every file in this job and in every later one."
                action={{ label: 'Download the first 3 files', onSelect: () => {} }}
              />
            </div>
            <div class="side-actions">
              <Progress label="Replacing" value={61} max={97} count="61 of 97 files" />
              <Button variant="primary" size="lg" block icon="download">
                Download ZIP
              </Button>
              <p class="side-note">412 matches in 97 files will be replaced. The originals are not changed.</p>
            </div>
          </aside>
        </div>
      </Specimen>
    </Section>
  );
}
