/**
 * The shapes of the site's copy. The words are data, not markup: a page lays them out however its
 * design needs, and takes names and routes from config/tools.ts.
 */
import type { LicensePlan, ProductId } from '@odt/license';

/** What a search result shows for a page. */
export interface PageMeta {
  /** The whole title, with nothing appended. Search results cut it off after about 60 characters. */
  title: string;
  /** Search results cut it off after about 155 characters. */
  description: string;
}

/** A block of a page: its heading and what stands under it. */
export interface Section<Item> {
  heading: string;
  items: readonly Item[];
}

export interface Step {
  /** A few words. */
  title: string;
  /** One sentence. */
  text: string;
}

export interface Question {
  question: string;
  /** One to three sentences. */
  answer: string;
}

export type Currency = 'USD' | 'INR';

export interface Price {
  amount: number;
  currency: Currency;
  /**
   * True while the amount is only what PRODUCT.md intends to charge, so that a page can tell it
   * from a price the owner has confirmed.
   */
  provisional: boolean;
}

/** A licence a visitor can buy for one tool. */
export interface Offer {
  plan: LicensePlan;
  price: Price;
  /** Charged in India in place of `price`, for a tool that has two prices. */
  indiaPrice?: Price;
}

/** How a plan is worded beside its price. The two parts never repeat each other, so they can stand together. */
export interface PlanWords {
  /** What is bought. */
  name: string;
  /** How it is paid for, or how long it lasts. Reads after the name or after the amount: "$19 paid once". */
  term: string;
}

/** One side of a tool's pricing: what is free, or what is paid. */
export interface Tier {
  /** A few words, for a price table. */
  summary: string;
  /** A sentence or two, for the tool's own page. */
  text: string;
}

export interface PaidTier extends Tier {
  /** Taken from pricing.ts, the only place an amount is written. */
  offers: readonly Offer[];
}

export interface ToolPricing {
  free: Tier;
  paid: PaidTier;
}

/** A link from one tool page to another. */
export interface PageLink {
  /** A route in config/tools.ts. */
  path: string;
  text: string;
}

/**
 * The few lines a tool screen shows around its edges. The rest of the screen is interface text
 * and is written with the screen.
 */
export interface ToolLabels {
  /** Stays in view beside the place where files are added. */
  privacy: string;
  /** Names what the tool takes, where files go before any has been added. A phrase, without a closing full stop. */
  emptyState: string;
  /** Shown where the free part ends. */
  unlockPrompt: string;
}

/** The copy of a tool page. Its headings are `headings` in shared.ts. */
export interface ToolPageCopy extends ToolPricing {
  meta: PageMeta;
  /** What the tool does, in eight words at most. */
  headline: string;
  /** One sentence. */
  support: string;
  /** Three or four. */
  steps: readonly Step[];
  /** Phrases, without a closing full stop. */
  handles: readonly string[];
  /** Each a sentence that says what is not done, so that it stays true away from its heading. */
  limits: readonly string[];
  /** The situations the tool is for, each a sentence. */
  audience: readonly string[];
  /** Six to eight. */
  questions: readonly Question[];
  labels: ToolLabels;
  /** Pages for neighbouring jobs. The three mail pages point at one another. */
  related?: Section<PageLink>;
}

export interface HomeCopy {
  meta: PageMeta;
  /** What the site is, in one line. */
  headline: string;
  /** One sentence. */
  support: string;
  /** The job each tool does for the visitor, in one line. */
  jobs: Record<ProductId, string>;
}

export interface PricingCopy {
  meta: PageMeta;
  navLabel: string;
  headline: string;
  support: string;
  /** Each tool's free and paid part, as its own page states them. */
  tools: Record<ProductId, ToolPricing>;
  /** How a licence works, one fact per item. */
  licensing: Section<string>;
  questions: Section<Question>;
}

export interface PrivacyCopy {
  meta: PageMeta;
  navLabel: string;
  headline: string;
  /** One sentence. */
  support: string;
  /** What happens to a file, in paragraphs for a reader who is not technical. */
  explanation: Section<string>;
  /** A test anyone can run without tools. */
  offlineTest: Section<Step>;
  /** Facts a technical reader can verify, one paragraph each. */
  technical: Section<string>;
  /** What the site does receive, in paragraphs. */
  boundary: Section<string>;
  /** What follows for the visitor, one sentence each. */
  consequences: Section<string>;
  questions: Section<Question>;
}
