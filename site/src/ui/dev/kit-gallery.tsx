import type { ProductId } from '@odt/license';
import { useEffect, useState } from 'preact/hooks';
import {
  Badge,
  Button,
  Check,
  Chip,
  Dialog,
  Dropzone,
  EmptyState,
  Field,
  FileTypeTag,
  formatCount,
  Icon,
  MenuButton,
  Notice,
  OpeningPanel,
  PageDropTarget,
  Progress,
  Segmented,
  Select,
  Spinner,
  Switch,
  TextArea,
  TextInput,
  ToolStart,
  Waiting,
} from '..';
import type { OfferedFile } from '..';
import { tools } from '../../config/tools';
import { ColourGallery } from './gallery-colours';
import { IconGallery } from './gallery-icons';
import { LicenceGallery } from './gallery-licence';
import { TableGallery } from './gallery-table';
import { WorkspaceGallery } from './gallery-workspace';
import { Section, Specimen } from './specimen';
import './kit-gallery.css';

const OFFICE = ['.docx', '.pptx', '.xlsx'];

function isTool(value: string | null): value is ProductId {
  return tools.some((tool) => tool.id === value);
}

function ButtonGallery() {
  const [busy, setBusy] = useState(false);
  const work = (): void => {
    setBusy(true);
    setTimeout(() => setBusy(false), 1500);
  };

  return (
    <Section title="Buttons">
      <div class="kit-columns">
        <Specimen title="Variants">
          <div class="kit-row">
            <Button variant="primary">Preview changes</Button>
            <Button>Add files</Button>
            <Button variant="ghost">Start over</Button>
            <Button variant="danger">Remove all</Button>
          </div>
          <div class="kit-on-accent kit-row">
            <Button variant="inverse">Choose files</Button>
            <Button variant="inverse" disabled>
              Choose files
            </Button>
          </div>
        </Specimen>
        <Specimen title="Sizes">
          <div class="kit-row">
            <Button variant="primary" size="sm">
              Small
            </Button>
            <Button variant="primary">Medium</Button>
            <Button variant="primary" size="lg">
              Large
            </Button>
            <Button variant="primary" size="xl">
              Extra large
            </Button>
          </div>
        </Specimen>
        <Specimen title="With an icon, and icon only">
          <div class="kit-row">
            <Button variant="primary" icon="download">
              Download ZIP
            </Button>
            <Button icon="plus">Add files</Button>
            <Button variant="ghost" icon="refresh">
              Start over
            </Button>
            <Button size="sm" icon="filter">
              Filter
            </Button>
          </div>
          <div class="kit-row">
            <Button iconOnly icon="trash" aria-label="Remove the file" />
            <Button iconOnly icon="x" variant="ghost" aria-label="Close" />
            <Button iconOnly icon="more" size="sm" aria-label="More actions" />
            <Button iconOnly icon="x" size="sm" variant="ghost" aria-label="Remove Board pack Q3.pptx" />
          </div>
        </Specimen>
        <Specimen title="Disabled">
          <div class="kit-row">
            <Button variant="primary" disabled>
              Preview changes
            </Button>
            <Button disabled>Add files</Button>
            <Button variant="ghost" disabled>
              Start over
            </Button>
            <Button variant="danger" disabled>
              Remove all
            </Button>
          </div>
        </Specimen>
        <Specimen title="Busy" note="The spinner takes the icon's place and a second press does nothing. Press the first one.">
          <div class="kit-row">
            <Button variant="primary" icon="download" busy={busy} onClick={work}>
              Download ZIP
            </Button>
            <Button variant="primary" busy>
              Replacing
            </Button>
            <Button busy>Reading files</Button>
            <Button iconOnly icon="refresh" busy aria-label="Reading again" />
          </div>
        </Specimen>
        <Specimen title="As wide as its container, and as a link">
          <div class="kit-side kit-stack" data-fill>
            <Button variant="primary" size="lg" block icon="download">
              Download ZIP
            </Button>
            <Button block href="/pricing/">
              See plans and prices
              <Icon name="arrow-right" size={16} />
            </Button>
          </div>
        </Specimen>
      </div>
    </Section>
  );
}

function FilesGallery() {
  const [added, setAdded] = useState<{ files: OfferedFile[]; unreadable: string[] } | null>(null);
  const take = (files: OfferedFile[], unreadable: string[]): void => setAdded({ files, unreadable });
  /** Goes up with each sample taken: a tool takes the drop panel off the screen then, and here a new one comes. */
  const [samplesTaken, setSamplesTaken] = useState(0);

  return (
    <Section title="Files in">
      <Specimen
        title="Dropzone, hero, with files and folders"
        note="What a tool page opens with. Choose or drop something: the list underneath shows what onFiles received, with files of other types marked and not dropped."
      >
        <Dropzone
          layout="hero"
          accept={OFFICE}
          multiple
          folders
          prompt="Add Word, PowerPoint and Excel files, or a whole folder."
          onFiles={take}
        />
        {added !== null && (
          <div class="kit-box" aria-live="polite">
            {added.files.map(({ file, path, accepted }) => (
              <p class="kit-file" key={path}>
                <FileTypeTag fileName={file.name} />
                <span class="file-name">{path}</span>
                {accepted ? `${formatCount(file.size)} bytes` : <Badge tone="warning">Not a type this tool takes</Badge>}
              </p>
            ))}
            {added.unreadable.map((path) => (
              <p class="kit-file" key={path}>
                <span class="file-name">{path}</span>
                <Badge tone="danger">Could not be read</Badge>
              </p>
            ))}
          </div>
        )}
      </Specimen>
      <div class="kit-columns">
        <Specimen title="Hero, one file, with a sample to try, in its ToolStart">
          <ToolStart waiting>
            <Dropzone
              key={samplesTaken}
              layout="hero"
              accept={['.accdb', '.mdb']}
              prompt="Add an Access database (.accdb or .mdb)."
              sample={{ label: 'Try a sample database', files: ['Sample database.mdb'] }}
              onFiles={(files, unreadable) => {
                take(files, unreadable);
                setSamplesTaken((taken) => taken + 1);
              }}
            />
          </ToolStart>
        </Specimen>
        <Specimen title="Hero, busy">
          <Dropzone
            layout="hero"
            accept={['.olm']}
            buttonLabel="Choose a mailbox"
            prompt="Add an Outlook for Mac archive (.olm)."
            sample={{ label: 'Try a sample mailbox', files: ['Sample mailbox.olm'] }}
            busy
            onFiles={take}
          />
        </Specimen>
        <Specimen title="OpeningPanel, while a file is read" note="With a bar where the length of the work is known, and a spinner where it is not.">
          <OpeningPanel
            icon="mail"
            name="Ada Osei.mbox"
            size={6_442_450_944}
            step="Finding the messages"
            progress={{ value: 2, max: 6, count: '2 GB of 6 GB' }}
            onCancel={() => {}}
          />
          <OpeningPanel icon="gantt" name="synthetic.xer" size={18_400} step="Reading the schedule" onCancel={() => {}} />
        </Specimen>
        <Specimen title="Hero, while files are held over it">
          <div class="dropzone" data-layout="hero" data-state="over">
            <Icon name="files" size={32} />
            <Button variant="inverse" size="xl">
              Choose files
            </Button>
            <p class="dropzone-hint">or drop files here</p>
            <p class="dropzone-types">Add Word, PowerPoint and Excel files.</p>
          </div>
        </Specimen>
      </div>
      <div class="kit-columns">
        <Specimen title="Compact, for adding more inside a workspace">
          <Dropzone layout="compact" accept={OFFICE} multiple folders prompt="Word, PowerPoint and Excel files." onFiles={take} />
        </Specimen>
        <Specimen title="Compact, busy">
          <Dropzone layout="compact" accept={OFFICE} multiple prompt="Word, PowerPoint and Excel files." busy onFiles={take} />
        </Specimen>
        <Specimen title="Compact, while files are held over it">
          <div class="dropzone" data-layout="compact" data-state="over">
            <Button>Choose files</Button>
            <p class="dropzone-hint">or drop files here</p>
            <p class="dropzone-types">Word, PowerPoint and Excel files.</p>
          </div>
        </Specimen>
      </div>
      <Specimen
        title="PageDropTarget"
        note="Mounted on this page: hold a file anywhere over the window and the veil appears, and a drop lands in the list above. A tool mounts it while its workspace is showing."
      >
        <PageDropTarget accept={OFFICE} label="Drop files to add them" onFiles={take} />
      </Specimen>
      <div class="kit-columns">
        <Specimen title="Every file-type tag">
          <div class="kit-row">
            {['a.docx', 'a.xlsx', 'a.pptx', 'a.pdf', 'a.accdb', 'a.mdb', 'a.olm', 'a.msg', 'a.mbox', 'a.xer', 'a.csv', 'a.zip', 'README'].map(
              (name) => (
                <FileTypeTag key={name} fileName={name} />
              ),
            )}
          </div>
        </Specimen>
        <Specimen title="Found, removed and new text" note="Plain markup from tool.css: mark.hit, del.gone and ins.new.">
          <p>
            This agreement is made with <mark class="hit">Northwind Traders</mark> for <mark class="hit">FY 2025-26</mark>.
          </p>
          <p>
            This agreement is made with <del class="gone">Northwind Traders</del> <ins class="new">Northwind Global</ins>{' '}
            for <del class="gone">FY 2025-26</del> <ins class="new">FY 2026-27</ins>.
          </p>
        </Specimen>
      </div>
    </Section>
  );
}

function ControlGallery() {
  const [find, setFind] = useState('Northwind Traders');
  const [scope, setScope] = useState('all');
  const [matchCase, setMatchCase] = useState(true);
  const [wholeWords, setWholeWords] = useState(false);
  const [headers, setHeaders] = useState(true);
  const [passwords, setPasswords] = useState(true);
  const [view, setView] = useState<'table' | 'gantt'>('table');
  const [confirming, setConfirming] = useState(false);
  const [menuChoice, setMenuChoice] = useState('Nothing chosen yet.');

  return (
    <Section title="Controls">
      <div class="kit-columns">
        <Specimen title="Field with a text input">
          <div class="kit-side kit-stack" data-fill>
            <Field label="Find" hint="Capitals are ignored unless you ask for them.">
              <TextInput value={find} onInput={(event) => setFind(event.currentTarget.value)} />
            </Field>
            <Field label="Replace with">
              <TextInput placeholder="Leave empty to delete the phrase" />
            </Field>
            <Field label="File name pattern" error="A file name cannot contain a slash. Use a hyphen instead.">
              <TextInput value="Payslip {month}/{year}" />
            </Field>
            <Field label="Password for every file">
              <TextInput value="Set by the pattern above" disabled />
            </Field>
            <Field label="Search this table">
              <TextInput type="search" size="sm" placeholder="Name, city or email" />
            </Field>
          </div>
        </Specimen>
        <Specimen title="Select and text area">
          <div class="kit-side kit-stack" data-fill>
            <Field label="Look in">
              <Select value={scope} onChange={(event) => setScope(event.currentTarget.value)}>
                <option value="all">Text, headers, footers and notes</option>
                <option value="body">Text only</option>
                <option value="notes">Comments and notes only</option>
              </Select>
            </Field>
            <Field label="Rows per file">
              <Select size="sm">
                <option>1,000</option>
                <option>10,000</option>
              </Select>
            </Field>
            <Field label="Export format">
              <Select disabled>
                <option>Excel workbook (.xlsx)</option>
              </Select>
            </Field>
            <Field label="Phrases to find" hint="One phrase on each line.">
              <TextArea rows={3} value={'Northwind Traders\nFY 2025-26\n14 Harbour Road'} />
            </Field>
          </div>
        </Specimen>
        <Specimen title="Checkbox, switch and chip">
          <div class="kit-stack">
            <Check checked={headers} onChange={(event) => setHeaders(event.currentTarget.checked)}>
              Include headers and footers
            </Check>
            <Check>Include comments</Check>
            <Check checked disabled>
              Keep the original files
            </Check>
            <Switch checked={passwords} onChange={(event) => setPasswords(event.currentTarget.checked)}>
              Protect each payslip with a password
            </Switch>
            <Switch hint="A sheet that Excel hides is read all the same.">Show hidden sheets</Switch>
            <Switch disabled>Compare with a second schedule</Switch>
            <div class="kit-row">
              <Chip pressed={matchCase} onClick={() => setMatchCase(!matchCase)}>
                Match case
              </Chip>
              <Chip pressed={wholeWords} onClick={() => setWholeWords(!wholeWords)}>
                Whole words
              </Chip>
              <Chip pressed={false} count={31}>
                Northwind
              </Chip>
              <Chip pressed={false} disabled>
                Wildcards
              </Chip>
            </div>
          </div>
        </Specimen>
        <Specimen title="Segmented control">
          <div class="kit-row">
            <Segmented
              label="View"
              value={view}
              options={[
                { value: 'table', label: 'Table' },
                { value: 'gantt', label: 'Gantt chart' },
              ]}
              onChange={setView}
            />
          </div>
          <p class="kit-note">Showing the {view === 'table' ? 'table' : 'Gantt chart'}.</p>
        </Specimen>
        <Specimen title="Menu button" note="A popover: Escape or a click elsewhere closes it, and the arrow keys move through it.">
          <div class="kit-row">
            <MenuButton
              label="Export"
              icon="download"
              items={[
                { label: 'Excel workbook (.xlsx)', icon: 'table', onSelect: () => setMenuChoice('Excel workbook chosen.') },
                { label: 'CSV files in a ZIP', icon: 'archive', onSelect: () => setMenuChoice('CSV files chosen.') },
                { label: 'PDF, one per message', icon: 'file', disabled: true, onSelect: () => {} },
              ]}
            />
            <MenuButton
              label="More actions"
              iconOnly
              variant="ghost"
              items={[
                { label: 'Rename', icon: 'pencil', onSelect: () => setMenuChoice('Rename chosen.') },
                { label: 'Remove from the list', icon: 'trash', onSelect: () => setMenuChoice('Remove chosen.') },
              ]}
            />
          </div>
          <p class="kit-note" aria-live="polite">
            {menuChoice}
          </p>
        </Specimen>
        <Specimen title="Dialog" note="For a short confirmation or the licence key and nothing else. The focus returns to the button that opened it.">
          <div class="kit-row">
            <Button onClick={() => setConfirming(true)}>Start over</Button>
          </div>
          <Dialog
            open={confirming}
            onClose={() => setConfirming(false)}
            title="Start over?"
            footer={
              <>
                <Button onClick={() => setConfirming(false)}>Keep my files</Button>
                <Button variant="primary" onClick={() => setConfirming(false)}>
                  Start over
                </Button>
              </>
            }
          >
            <p>The 97 files and the 6 phrases you added are cleared. Nothing on your computer is changed.</p>
          </Dialog>
        </Specimen>
      </div>
    </Section>
  );
}

function FeedbackGallery() {
  return (
    <Section title="Feedback">
      <div class="kit-columns">
        <Specimen title="Badges">
          <div class="kit-row">
            <Badge>{formatCount(1204)} rows</Badge>
            <Badge tone="accent">{formatCount(412)} matches</Badge>
            <Badge tone="success">Done</Badge>
            <Badge tone="warning">3 left out</Badge>
            <Badge tone="danger">Could not be read</Badge>
          </div>
        </Specimen>
        <Specimen title="Progress and spinner" note="A bar with a count where the length of the work is known; a spinner beside its words where it is not.">
          <div class="kit-side kit-stack" data-fill>
            <Progress label="Reading files" value={12} max={97} count="12 of 97 files" />
            <Progress label="Building the ZIP" value={0.62} />
            <Progress label="Exporting messages" value={18204} max={18204} count="18,204 of 18,204 messages" />
            <Waiting>Building the ZIP</Waiting>
            <p class="kit-row kit-note">
              <Spinner label="Opening the database" />
              Alone, with a label that is read out.
            </p>
          </div>
        </Specimen>
        <Specimen title="Empty state">
          <div class="kit-box">
            <EmptyState icon="search" title="No matches" text="None of the 6 phrases appears in the 97 files. Check the spelling, or switch off Match case.">
              <Button>Edit the phrases</Button>
            </EmptyState>
          </div>
        </Specimen>
      </div>
      <div class="kit-columns">
        <Specimen title="Notices">
          <Notice>Older .doc, .xls and .ppt files are not processed. Save them in the current format first.</Notice>
          <Notice tone="info" title="Your files stay on this computer">
            <p>The work is done in this browser tab. Nothing is uploaded.</p>
          </Notice>
          <Notice tone="success" title="97 files updated">
            <p>412 matches were replaced. The ZIP is in your Downloads folder.</p>
          </Notice>
        </Specimen>
        <Specimen title="Notices that ask for attention">
          <Notice tone="warning" title="3 files were left out">
            <p>They are protected with a password. Remove the password in Word and add them again.</p>
          </Notice>
          <Notice tone="danger" title="This file could not be opened">
            <p>Signed lease.docx is damaged or is not a Word file. The other 96 files went through.</p>
          </Notice>
        </Specimen>
        <Specimen title="Skeleton" note="The .skeleton class from controls.css, for content on its way. Give it a size.">
          <div class="kit-stack" data-fill aria-hidden="true">
            <span class="skeleton">Employment contract - template.docx</span>
            <span class="skeleton">Board pack Q3.pptx</span>
            <span class="skeleton">Price list 2026.xlsx</span>
          </div>
        </Specimen>
      </div>
    </Section>
  );
}

/** Every component of the kit in every state, in the colour of whichever tool is picked at the top. */
export function KitGallery() {
  const [tool, setTool] = useState<ProductId>('replace');
  // "/dev/kit/?tool=mail" opens the page in that tool's colour, for a screenshot of each.
  useEffect(() => {
    const asked = new URLSearchParams(location.search).get('tool');
    if (isTool(asked)) setTool(asked);
  }, []);

  return (
    <div data-tool={tool}>
      <div class="container kit-head" data-width="wide">
        <h1>The kit</h1>
        <p class="lead">
          Every shared component in every state, on content like the tools show. Use the components from
          src/ui; this page is the reference for how they look and what they render.
        </p>
        <div class="kit-row" role="group" aria-label="Tool colour">
          {tools.map(({ id, shortName }) => (
            <Chip key={id} pressed={id === tool} onClick={() => setTool(id)}>
              {shortName}
            </Chip>
          ))}
        </div>
      </div>
      <ButtonGallery />
      <IconGallery />
      <FilesGallery />
      <ControlGallery />
      <FeedbackGallery />
      <TableGallery />
      <WorkspaceGallery />
      <LicenceGallery />
      <ColourGallery />
    </div>
  );
}
