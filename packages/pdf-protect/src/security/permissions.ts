import type { ProtectOptions } from '../api';

// Bit n of ISO 32000-1 table 22 has the value 1 << (n - 1).
const PRINT = 1 << 2;
const MODIFY = 1 << 3;
const COPY = 1 << 4;
const ANNOTATE = 1 << 5;
const FILL_FORMS = 1 << 8;
const ASSEMBLE = 1 << 10;
const PRINT_FAITHFULLY = 1 << 11;

/**
 * The /P value for the three switches of the contract. Everything is allowed to start with: the
 * two low bits are always zero and the unassigned ones always one, which makes -4. Bit 10
 * (extraction for accessibility) stays set even without copying, as PDF 2.0 requires, so that
 * screen readers keep working.
 */
export function permissionBits(allow: ProtectOptions['allow'] = {}): number {
  let bits = -4;
  if (allow.printing === false) bits &= ~(PRINT | PRINT_FAITHFULLY);
  if (allow.copying === false) bits &= ~COPY;
  if (allow.modifying === false) bits &= ~(MODIFY | ANNOTATE | FILL_FORMS | ASSEMBLE);
  return bits;
}
