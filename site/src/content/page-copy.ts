import { about } from './about';
import { accessToExcel } from './access-to-excel';
import { batchReplace } from './batch-replace';
import { changeCompanyName } from './change-company-name';
import { compareXerFiles } from './compare-xer-files';
import { home } from './home';
import { mboxToPdf } from './mbox-to-pdf';
import { mboxViewer } from './mbox-viewer';
import { msgToPdf } from './msg-to-pdf';
import { olmConverter } from './olm-converter';
import { payslipSplitter } from './payslip-splitter';
import { pricingPage } from './pricing-page';
import { privacy } from './privacy';
import { replaceFromExcelList } from './replace-from-excel-list';
import { tallyPayslipPassword } from './tally-payslip-password';
import { terms } from './terms';
import type { GuidePageCopy, PageMeta } from './types';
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
  '/mbox-to-pdf/': mboxToPdf,
  '/msg-to-pdf/': msgToPdf,
  '/xer-viewer/': xerViewer,
  '/payslip-splitter/': payslipSplitter,
  '/compare-xer-files/': compareXerFiles,
  '/replace-from-excel-list/': replaceFromExcelList,
  '/change-company-name/': changeCompanyName,
  '/tally-payslip-password/': tallyPayslipPassword,
  '/pricing/': pricingPage,
  '/privacy/': privacy,
  '/about/': about,
  '/terms/': terms,
};

/** The copy of the guide at `path`. Throws if there is none, so that no guide in config/guides.ts goes without. */
export function guideCopy(path: string): GuidePageCopy {
  const copy = pageCopy[path];
  if (copy === undefined || !('plan' in copy)) throw new Error(`No guide has its copy at ${path}`);
  return copy as GuidePageCopy;
}
