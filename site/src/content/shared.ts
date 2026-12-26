/** Words that several pages use unchanged. */
import { planLengths } from './pricing';

/** The promise in its shortest form, for a place that is always in view. */
export const privacyLine = 'Your files stay on this computer. Nothing is uploaded.';

/** How anyone can test the promise, said beside it on every tool page. */
export const offlineCheck = 'To check, switch off your internet once this page has loaded: the tool still works on your own files.';

/** The way to the privacy page, said after the two lines above. */
export const seePrivacy = 'How the tools work without an upload';

/** The way back to the tool from the part of its page that says what is free. */
export const startFree = 'Start with your files';

/** What is sold, said beside the starting price on every tool page. */
export const planFacts = `One plan covers all five tools. It is a single payment for ${planLengths}, and it does not renew.`;

/** The way to the pricing page from every place that says what the paid plan adds. */
export const seePlans = 'See plans and prices';

/** Ends the name of a link that leaves the page as it is, for those who cannot see its icon. */
export const inNewTab = '(opens in a new tab)';

/** Said around the guides: the pages that show how a tool does one job. */
export const guideWords = {
  /** Over their links in the footer. */
  heading: 'Guides',
  /** Over the links that end a guide: to the other guides, then to the other tools. */
  others: 'Other guides and tools',
  /** The button that leads from a guide into its tool. */
  open: (toolName: string): string => `Open ${toolName}`,
} as const;

/** Headings that read the same on every page that has them. */
export const headings = {
  handles: 'What it handles',
  limits: 'What it does not do',
  audience: 'Who it is for',
  questions: 'Questions',
  otherTools: 'Other tools',
  free: 'What is free',
  paid: 'What a paid plan adds',
} as const;
