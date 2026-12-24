import { useEffect, useRef } from 'preact/hooks';
import { useLicence } from '../../ui/licence-store';
import { UnlockPanel } from '../../ui/unlock-panel';
import { CompareSection } from './compare-section';
import { CriticalSection } from './critical-section';
import { ExportActions, ExportSection } from './export-actions';
import { FindSection } from './find-section';
import { unlockAsked } from './store';
import type { PaidFeature } from './store';

/** What a licence adds, named for the control the visitor reached for. */
const UNLOCK_TITLES: Readonly<Record<PaidFeature, string>> = {
  critical: 'See the critical path',
  compare: 'Compare two versions',
  export: 'Export the schedule',
};

/**
 * Where the unlock panel appears once the visitor has reached for something a licence adds. It is
 * brought into view and given the focus, since the control that asked for it may be far from it.
 */
function UnlockSlot({ text }: { text: string }) {
  const asked = unlockAsked.value;
  const { unlocked } = useLicence('xer');
  const slot = useRef<HTMLDivElement>(null);
  const showing = asked !== null && !unlocked;

  useEffect(() => {
    if (!showing) return;
    slot.current?.scrollIntoView({ block: 'nearest' });
    slot.current?.focus({ preventScroll: true });
  }, [showing, asked]);

  if (!showing) return null;
  return (
    <div ref={slot} tabIndex={-1}>
      <UnlockPanel product="xer" title={UNLOCK_TITLES[asked]} text={text} />
    </div>
  );
}

export interface SidePanelProps {
  /** Said in the unlock panel: what is free and what a licence covers. */
  unlockPrompt: string;
}

/** Beside the schedule: finding activities, the critical path, the comparison, and the export pinned underneath. */
export function SidePanel({ unlockPrompt }: SidePanelProps) {
  return (
    <aside class="workspace-side" aria-label="Find, critical path, compare and export">
      <div class="side-scroll">
        <UnlockSlot text={unlockPrompt} />
        <FindSection />
        <CriticalSection />
        <CompareSection />
        <ExportSection />
      </div>
      <ExportActions />
    </aside>
  );
}
