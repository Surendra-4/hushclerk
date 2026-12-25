import { accessToExcel } from './access-to-excel';
import { batchReplace } from './batch-replace';
import { home } from './home';
import { mboxViewer } from './mbox-viewer';
import { msgToPdf } from './msg-to-pdf';
import { olmConverter } from './olm-converter';
import { payslipSplitter } from './payslip-splitter';
import { pricingPage } from './pricing-page';
import { privacy } from './privacy';
import type { PageMeta } from './types';
import { xerViewer } from './xer-viewer';

/** What the copy of every page has, whatever else is in it. */
interface AnyPageCopy {
  meta: PageMeta;
  /** The page's H1. */
  headline: string;
}

/** The copy of every page, by its route. The page for an unknown address has no route, and is not here. */
export const pageCopy: Readonly<Partial<Record<string, AnyPageCopy>>> = {
  '/': home,
  '/batch-replace/': batchReplace,
  '/access-to-excel/': accessToExcel,
  '/olm-converter/': olmConverter,
  '/mbox-viewer/': mboxViewer,
  '/msg-to-pdf/': msgToPdf,
  '/xer-viewer/': xerViewer,
  '/payslip-splitter/': payslipSplitter,
  '/pricing/': pricingPage,
  '/privacy/': privacy,
};
