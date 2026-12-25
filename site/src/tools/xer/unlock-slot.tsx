import { useLicence } from '../../ui/licence-store';
import { UnlockPanel } from '../../ui/unlock-panel';
import { unlockAsked } from './store';
import type { PaidControl } from './store';

/** What a plan adds, named for the control the visitor reached for. */
const TITLES: Readonly<Record<PaidControl, string>> = {
  'mark-critical': 'See the critical path',
  'critical-only': 'See the critical path',
  'driving-chain': 'See the critical path',
  compare: 'Compare two versions',
  export: 'Export the schedule',
};

export interface UnlockSlotProps {
  /** The control the slot belongs to. */
  control: PaidControl;
  /** What is free and what a plan covers. */
  text: string;
}

/** The place under a control that needs a plan, where the unlock panel appears once the control was used without one. */
export function UnlockSlot({ control, text }: UnlockSlotProps) {
  const { unlocked } = useLicence('xer');
  if (unlocked || unlockAsked.value !== control) return null;
  return <UnlockPanel product="xer" title={TITLES[control]} text={text} arrival="focus" />;
}
