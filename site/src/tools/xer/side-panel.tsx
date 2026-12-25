import { CompareSection } from './compare-section';
import { CriticalSection } from './critical-section';
import { ExportActions, ExportOutcome, ExportSection } from './export-actions';
import { FindSection } from './find-section';

export interface SidePanelProps {
  /** Said in the unlock panel: what is free and what a plan covers. */
  unlockPrompt: string;
}

/** Beside the schedule: finding activities, the critical path, the comparison, and the export pinned underneath. */
export function SidePanel({ unlockPrompt }: SidePanelProps) {
  return (
    <aside class="workspace-side" aria-label="Find, critical path, compare and export">
      <div class="side-scroll">
        <FindSection />
        <CriticalSection unlockPrompt={unlockPrompt} />
        <CompareSection unlockPrompt={unlockPrompt} />
        <ExportSection />
        <ExportOutcome />
      </div>
      <ExportActions unlockPrompt={unlockPrompt} />
    </aside>
  );
}
