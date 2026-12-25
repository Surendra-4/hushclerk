import type { License, LicenseErrorCode, LicensePlan } from '@odt/license';
import { tools } from '../config/tools';

/** What a key was bought as, in the pricing page's own words. A lifetime key is not on sale: the seller hands it out. */
const planNames: Record<LicensePlan, string> = {
  lifetime: 'lifetime licence',
  year: 'one-year plan',
  month: 'one-month plan',
  week: '7-day pass',
};

/** Said where the free part of a tool ends, for as long as no plan can be bought in the visitor's currency. */
export const plansNotOnSale = 'Plans are not on sale yet.';

/** Said wherever a key could be entered on a page that cannot check one. */
export const licencesUnavailable = 'Paid unlocks are not available here: this page cannot check licence keys.';

/** A key is good through its last second, as @odt/license counts it. */
export function hasExpired(license: License, now: Date): boolean {
  return license.expiresAt !== null && !(now.getTime() <= license.expiresAt * 1000);
}

/** The tools a key names: "Batch Replace", "Batch Replace and Access to Excel", or "every tool". */
function toolNames(products: License['products']): string {
  if (products.includes('all')) return 'every tool';
  const names = tools.filter((tool) => products.includes(tool.id)).map((tool) => tool.name);
  return new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(names);
}

/** A moment as the visitor's own clock shows it: "14:30 on 31 December 2026". */
function clockTime(seconds: number): string {
  const moment = new Date(seconds * 1000);
  const time = moment.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const day = moment.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return `${time} on ${day}`;
}

/** What was bought: "7-day pass for every tool". */
function purchase(license: License): string {
  return `${planNames[license.plan]} for ${toolNames(license.products)}`;
}

/** What the stored key gives and until when, or since when it gives nothing. */
export function licenceSentence(license: License, now: Date): string {
  if (license.expiresAt === null) return `Your ${purchase(license)} is active. It has no end date.`;
  return hasExpired(license, now)
    ? `Your ${purchase(license)} expired at ${clockTime(license.expiresAt)}.`
    : `Your ${purchase(license)} is active until ${clockTime(license.expiresAt)}.`;
}

/** Said in a tool that the visitor's key, good as it is, was not bought for. */
export function otherToolSentence(license: License): string {
  return `Your ${purchase(license)} does not cover this tool.`;
}

/**
 * Why a pasted key was turned down and what to do about it. `license` is what an expired key was
 * for, when that could be read.
 */
export function refusalSentence(reason: LicenseErrorCode, license: License | null): string {
  switch (reason) {
    case 'malformed':
      return 'This is not a whole licence key. A key starts with “ODT1.” and runs on as one long line of letters and digits. Copy all of it and paste it again.';
    case 'bad-signature':
      return 'This key was not issued for this site, or part of it has changed on the way. Copy it again from the message it came in.';
    case 'expired':
      return license === null || license.expiresAt === null
        ? 'This key has run out.'
        : `This key has run out: the ${purchase(license)} expired at ${clockTime(license.expiresAt)}.`;
  }
}
