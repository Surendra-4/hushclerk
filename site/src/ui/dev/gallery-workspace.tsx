import { useState } from 'preact/hooks';
import {
  Button,
  Chip,
  DataGrid,
  DownloadedNotice,
  Dropzone,
  Field,
  FileTypeTag,
  formatCount,
  LockBadge,
  MainAction,
  Outcome,
  ProblemNotice,
  RunningAction,
  SegmentedField,
  Switch,
  TextInput,
  UnlockPanel,
  WorkspaceBar,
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
  const [format, setFormat] = useState<'zip' | 'folder'>('zip');
  const [state, setState] = useState<'running' | 'done'>('done');

  return (
    <Section title="A workspace">
      <Specimen
        title="The kit in place"
        note="The layout classes from tool.css with the kit's components inside: the bar, a note and the table in the main area; in the side panel the settings, at their end how the last job ended, and pinned under them the one filled button. Press it to see a job run. Below 62rem the side panel drops under the table and the button rides at the foot of the window."
      >
        <div class="workspace">
          <div class="workspace-main">
            <WorkspaceBar title="97 files" facts={`${formatCount(matches.length)} matches`}>
              <Button size="sm" icon="plus">
                Add files
              </Button>
              <Button size="sm" variant="ghost" icon="refresh">
                Start over
              </Button>
            </WorkspaceBar>
            <div class="workspace-note">
              <ProblemNotice
                tone="warning"
                problem={{ message: 'Signed lease.docx was left out.', advice: 'It has a password. Remove it in Word and add the file again.' }}
              />
            </div>
            <div class="workspace-table kit-table">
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
                <div class="side-head">
                  <h3>Where to look</h3>
                  <LockBadge />
                </div>
                <Switch checked={footers} onChange={(event) => setFooters(event.currentTarget.checked)}>
                  Headers and footers
                </Switch>
                <Switch hint="Speaker notes in PowerPoint, comments in Word and Excel.">Comments and notes</Switch>
                <SegmentedField
                  caption="Save as"
                  label="How the files are saved"
                  value={format}
                  options={[
                    { value: 'zip', label: 'One ZIP' },
                    { value: 'folder', label: 'A folder' },
                  ]}
                  hint={format === 'zip' ? 'One file with every document in its folder.' : 'The documents one by one.'}
                  onChange={setFormat}
                />
                <Button size="sm" icon="plus">
                  Add a place
                </Button>
              </div>
              <div class="side-section">
                <h3>More files</h3>
                <Dropzone layout="compact" accept={['.docx', '.pptx', '.xlsx']} multiple prompt="Word, PowerPoint and Excel files." onFiles={() => {}} />
              </div>
              <UnlockPanel
                product="replace"
                title="Replace in all 97 files"
                text="The first 3 files are free. A paid plan covers every file in this job."
                action={{ label: 'Download the first 3 files', onSelect: () => {} }}
              />
              {state === 'done' && (
                <Outcome>
                  <DownloadedNotice
                    fileName="updated-files.zip"
                    text="It holds 412 replacements in 97 files, and changes.csv, which lists each one."
                    onAgain={() => {}}
                  />
                </Outcome>
              )}
            </div>
            <div class="side-actions">
              {state === 'running' ? (
                <RunningAction label="Replacing" value={61} max={97} count="61 of 97 files" onCancel={() => setState('done')} />
              ) : (
                <MainAction
                  icon="download"
                  label="Replace and download"
                  note="97 files will change. The originals stay as they are."
                  onPress={() => setState('running')}
                />
              )}
            </div>
          </aside>
        </div>
      </Specimen>
      <Specimen
        title="The bar with more to say"
        note="Facts too long for one line come in two parts. Beside the title they take two lines; where the bar is short of room they go under it, on a line of their own."
      >
        <div class="workspace-main">
          <WorkspaceBar
            fileName="School records.accdb"
            title="School records.accdb"
            facts="Access 2019 or later (.accdb),"
            moreFacts="5 tables and 1 linked table"
          >
            <Button size="sm" icon="folder">
              Open another file
            </Button>
          </WorkspaceBar>
        </div>
      </Specimen>
    </Section>
  );
}
