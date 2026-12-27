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
  /** The page of somebody else that a fact in the answer rests on, linked under it. */
  source?: Source;
  /** A few rows that show what the answer describes. */
  example?: FactTable;
}

/** Facts side by side: a section of a page, or an example under an answer. */
export interface FactTable {
  /** The heading of the section, or a word such as "Example". */
  caption: string;
  /** The heads of the columns. The first stands over what the rows are named by. */
  columns: readonly string[];
  /** A cell for each column: a phrase, without a closing full stop. */
  rows: readonly (readonly string[])[];
}

export interface Source {
  /** The title of the page, then whose it is. */
  text: string;
  href: string;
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

/** The plans a visitor can buy. A licence key can also be for a lifetime, but that is not on sale. */
export type PlanOnSale = Exclude<LicensePlan, 'lifetime'>;

/** The paid plan in one of the lengths it is sold in. It covers every tool. */
export interface Offer {
  plan: PlanOnSale;
  /** What is bought, as a heading: "One-month plan". */
  name: string;
  /** How long it lasts. Reads after an amount: "$12 for one month". */
  length: string;
  prices: Record<Currency, Price>;
}

/** The line that says which currency the prices are in, and the button beside it. */
export interface CurrencyWords {
  shown: string;
  /** What a press of the button does: it changes to the other currency. */
  change: string;
  /** The same, for a screen too narrow for the line. */
  changeShort: string;
}

/** One side of a tool's pricing: what is free, or what is paid. */
export interface Tier {
  /** A few words, for a price table. */
  summary: string;
  /** A sentence or two, for the tool's own page. */
  text: string;
}

/** What a tool does free and what the paid plan adds to it. What the plan costs is in pricing.ts. */
export interface ToolPricing {
  free: Tier;
  paid: Tier;
}

/** A link to a tool page or to a guide. */
export interface PageLink {
  /** A route in config/tools.ts or config/guides.ts. */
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

/** The copy of a tool page. The headings that are not here are `headings` in shared.ts. */
export interface ToolPageCopy extends ToolPricing {
  meta: PageMeta;
  /** What the tool does, in eight words at most. */
  headline: string;
  /**
   * One sentence with the tool's name as its subject, so that it says what the tool is wherever it is
   * quoted. It stands above the tool, and is short enough to leave the tool on a phone's first screen.
   */
  support: string;
  /** Over the steps, naming the job they do: "How to open an .xer file without P6". */
  stepsHeading: string;
  /** Three or four. */
  steps: readonly Step[];
  /** Phrases, without a closing full stop. */
  handles: readonly string[];
  /** Each a sentence that says what is not done, so that it stays true away from its heading. */
  limits: readonly string[];
  /** What is easier to look up in a table, after what the tool handles and does not do. */
  table?: FactTable;
  /** The situations the tool is for, each a sentence. */
  audience: readonly string[];
  /** Six to nine, one of them "Is it free?". */
  questions: readonly Question[];
  labels: ToolLabels;
  /**
   * Pages for neighbouring jobs, linked near the end of the page, above the other tools: the mail
   * pages point at one another.
   */
  related?: Section<PageLink>;
}

/** The copy of a guide: a page that shows how a tool does one job, and leads into the tool. */
export interface GuidePageCopy {
  meta: PageMeta;
  /** The job, in eight words at most. */
  headline: string;
  /** One sentence with the tool's name as its subject, as short as a tool page's. */
  support: string;
  /** What is free and what needs a plan, said right under the lead: one or two sentences, each of which keeps to a line of its own where one line does not hold both. */
  plan: readonly string[];
  /** Over the steps, naming the job they do. */
  stepsHeading: string;
  /** Three or four. */
  steps: readonly Step[];
  /** What the job leaves the visitor with. Phrases, without a closing full stop. */
  results: Section<string>;
  /** Each a sentence that says what is not done, so that it stays true away from its heading. */
  limits: readonly string[];
  /** Three to six. */
  questions: readonly Question[];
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

/** A part of a paragraph: words, a link among them, or words in bold, which have to stand out. */
export type TextPart = string | { text: string; href: string } | { strong: string };

/** A paragraph of reading text: words alone, or words with links and names among them. */
export type Paragraph = string | readonly TextPart[];

/** The copy of a page that is read from top to bottom: the terms, and the page about the site. */
export interface ReadingCopy {
  meta: PageMeta;
  /** What the link to it in the footer says. */
  navLabel: string;
  headline: string;
  /** One sentence. */
  support: string;
  sections: readonly Section<Paragraph>[];
}

export interface PricingCopy {
  meta: PageMeta;
  navLabel: string;
  headline: string;
  support: string;
  /** Over the list of the tools. */
  toolsHeading: string;
  /** Each tool's free and paid part, as its own page states them. */
  tools: Record<ProductId, ToolPricing>;
  /** How a licence key works, one fact per item. */
  licensing: Section<string>;
  questions: Section<Question>;
}

/** The words of the switch that keeps a browser out of the count. */
export interface CountingChoiceWords {
  label: string;
  /** Under the label while the choice can be made: what it holds for, and from when. */
  reach: string;
  /** Under it where a setting of the browser already keeps the visitor out of the count. */
  browserAsks: string;
  /** Under it where the browser keeps no site data, and so no choice. */
  notKept: string;
  /** Said where the switch would be, to a browser that runs no scripts. */
  noScripts: string;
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
  /** How the site counts its page views, in paragraphs, and the switch under them. Only on a site that is built to count them. */
  counting?: Section<string> & { choice: CountingChoiceWords };
  /** What the host receives and what is counted are used for, and on what ground. */
  use: Section<string>;
  /** Where the host handles it. */
  transfers: Section<string>;
  /** What a visitor can ask for. */
  rights: Section<string>;
  /** Who answers for the site, and the way to reach them. */
  responsible: Section<Paragraph>;
  /** What the site keeps in the visitor's browser, in paragraphs. Over the list in kept.ts. */
  kept: Section<string>;
  questions: Section<Question>;
}
