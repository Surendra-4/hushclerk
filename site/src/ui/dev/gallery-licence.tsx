import { PLAN_DAYS } from '@odt/license';
import type { License } from '@odt/license';
import { useEffect, useState } from 'preact/hooks';
import { UnlockPanel } from '..';
import { LicenceFormView } from '../licence-form';
import type { LicenceFormViewProps } from '../licence-form';
import type { StoredLicence } from '../licence-store';
import { refusalSentence } from '../licence-words';
import { UnlockPanelView } from '../unlock-panel';
import { Section, Specimen } from './specimen';

const DAY = 86_400;

interface Samples {
  lifetime: License;
  otherTool: License;
  month: License;
  lapsedPass: License;
}

/** Sample licences dated around the moment the page is opened, so that they read as current. */
function samplesAt(now: number): Samples {
  const bought = now - 2 * DAY;
  return {
    lifetime: { id: 'K7QD-2MHW-R4TX', products: ['all'], plan: 'lifetime', issuedAt: bought, expiresAt: null },
    otherTool: { id: '8QMA-71TT-C0PX', products: ['access'], plan: 'lifetime', issuedAt: bought, expiresAt: null },
    month: { id: 'W3LP-6YNC-A0HB', products: ['all'], plan: 'month', issuedAt: bought, expiresAt: bought + PLAN_DAYS.month * DAY },
    lapsedPass: {
      id: 'J4XD-9R2W-KK31',
      products: ['all'],
      plan: 'week',
      issuedAt: now - 10 * DAY,
      expiresAt: now - 3 * DAY,
    },
  };
}

const noKey: StoredLicence = { license: null, expired: false, available: true };

const everything = { USD: true, INR: true };
const nothing = { USD: false, INR: false };

const idle: Omit<LicenceFormViewProps, 'stored'> = {
  entry: '',
  checking: false,
  refusal: undefined,
  report: null,
  focusKey: false,
  onEntry: () => {},
  onSubmit: () => {},
  onRemove: () => {},
};

/** Text with the shape of a key. It is not one: the last part spells out that it is a sample. */
const pastedKey = 'ODT1.eyJpZCI6IlNBTVBMRSIsInByIjpbInJlcGxhY2UiXX0.c2FtcGxlLXNpZ25hdHVyZS1ub3QtYS1yZWFsLWtleQ';

/** The licence screens in each of their states, drawn from sample licences and not from the stored key. */
export function LicenceGallery() {
  // The samples depend on the clock and the time zone, which the server does not share with the browser.
  const [samples, setSamples] = useState<Samples | null>(null);
  useEffect(() => setSamples(samplesAt(Math.floor(Date.now() / 1000))), []);

  return (
    <Section title="Licence">
      <Specimen
        title="UnlockPanel, as this page has it"
        note="Connected to the stored key, as a tool uses it. It draws nothing once the key unlocks the product. The price is in rupees where the device is on Indian time and in US dollars elsewhere. The header's licence button opens the same dialog."
      >
        <div class="kit-side">
          <UnlockPanel
            product="replace"
            title="Replace in all 97 files"
            text="The first 3 files are free. A paid plan covers every file in this job."
            action={{ label: 'Download the first 3 files', onSelect: () => {} }}
          />
        </div>
      </Specimen>

      <div class="kit-columns">
        <Specimen title="Without a free action">
          <div data-tool="payslip">
            <UnlockPanelView
              product="payslip"
              title="Put a password on every payslip"
              text="Splitting is free. A paid plan adds a password of its own to each employee's file."
              onSale={everything}
              stored={noKey}
            />
          </div>
        </Specimen>
        <Specimen title="While no plan is on sale" note="The free part leads, and the panel says that there is nothing to buy yet.">
          <UnlockPanelView
            product="replace"
            title="Replace in all 97 files"
            text="The first 3 files are free. A paid plan covers every file in this job."
            action={{ label: 'Download the first 3 files', onSelect: () => {} }}
            onSale={nothing}
            stored={noKey}
          />
        </Specimen>
        <Specimen title="On a page that cannot check keys">
          <div data-tool="mail">
            <UnlockPanelView
              product="mail"
              title="Export the whole mailbox"
              text="Reading the mailbox is free. A paid plan exports every folder at once."
              onSale={everything}
              stored={{ license: null, expired: false, available: false }}
            />
          </div>
        </Specimen>
        {samples !== null && (
          <>
            <Specimen title="When the visitor's key is for another tool">
              <UnlockPanelView
                product="replace"
                title="Replace in all 97 files"
                text="The first 3 files are free. A paid plan covers every file in this job."
                onSale={everything}
                stored={{ license: samples.otherTool, expired: false, available: true }}
              />
            </Specimen>
            <Specimen title="When the visitor's pass has run out">
              <UnlockPanelView
                product="replace"
                title="Replace in all 97 files"
                text="The first 3 files are free. A paid plan covers every file in this job."
                onSale={everything}
                stored={{ license: samples.lapsedPass, expired: true, available: true }}
              />
            </Specimen>
          </>
        )}
      </div>

      <div class="kit-columns">
        <Specimen title="Licence form: no key yet">
          <LicenceFormView {...idle} stored={noKey} />
        </Specimen>
        <Specimen title="Checking a pasted key">
          <LicenceFormView {...idle} stored={noKey} entry={pastedKey} checking />
        </Specimen>
        <Specimen title="A key that is not whole">
          <LicenceFormView
            {...idle}
            stored={noKey}
            entry="ODT1.eyJpZCI6IlNBTVBMRSIs"
            refusal={refusalSentence('malformed', null)}
          />
        </Specimen>
        <Specimen title="A key that does not verify">
          <LicenceFormView
            {...idle}
            stored={noKey}
            entry={pastedKey}
            refusal={refusalSentence('bad-signature', null)}
          />
        </Specimen>
        <Specimen title="A page that cannot check keys">
          <LicenceFormView {...idle} stored={{ license: null, expired: false, available: false }} />
        </Specimen>
        <Specimen title="After a key was removed">
          <LicenceFormView {...idle} stored={noKey} report="removed" />
        </Specimen>
        {samples !== null && (
          <>
            <Specimen title="A pasted key that has run out">
              <LicenceFormView
                {...idle}
                stored={noKey}
                entry={pastedKey}
                refusal={refusalSentence('expired', samples.lapsedPass)}
              />
            </Specimen>
            <Specimen title="Just accepted">
              <LicenceFormView
                {...idle}
                stored={{ license: samples.lifetime, expired: false, available: true }}
                report="accepted"
              />
            </Specimen>
            <Specimen title="An active plan">
              <LicenceFormView {...idle} stored={{ license: samples.month, expired: false, available: true }} />
            </Specimen>
            <Specimen title="A stored key that has run out">
              <LicenceFormView {...idle} stored={{ license: samples.lapsedPass, expired: true, available: true }} />
            </Specimen>
          </>
        )}
      </div>
    </Section>
  );
}
