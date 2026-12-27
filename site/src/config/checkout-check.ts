import { createPrivateKey, createPublicKey } from 'node:crypto';
import type { Offer } from '../content/types';
import { checkoutSetting, testRefundsSetting } from './checkout';

/**
 * An address on another site, whole and encrypted: `https://`, the name of a host, and plain
 * characters. A browser reads more than that as an address, and not always as the reader would: in
 * `https://pay.example@other.example` the host is the second name.
 */
function isCheckoutAddress(value: string): boolean {
  return /^https:\/\/[a-z0-9][a-z0-9.-]*(?::\d+)?(?:[/?#][\x21-\x7e]*)?$/i.test(value) && URL.canParse(value);
}

/** Text in quotation marks, with what does not show, or shows as something else, written as an escape. */
const quoted = (text: string): string =>
  JSON.stringify(text).replace(/[^\x20-\x7e]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`);

const isSet = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** A host that ends in ".example" is kept for examples: a checkout address on one takes nobody's money. */
const isExample = (address: string): boolean => URL.canParse(address) && new URL(address).hostname.endsWith('.example');

/** The bytes of a key, read as the site reads them, or undefined where the text is not base64. */
function keyBytes(value: string): Buffer | undefined {
  try {
    return Buffer.from(atob(value), 'latin1');
  } catch {
    return undefined;
  }
}

/** Whether the site can check licence keys with `value`: the public half of a key pair, as keygen prints it. */
function isPublicKey(value: string): boolean {
  const key = keyBytes(value);
  if (key === undefined) return false;
  try {
    const read = createPublicKey({ key, format: 'der', type: 'spki' });
    // Node passes over what follows a key, and a browser does not. So the key has to be all there is.
    return read.asymmetricKeyDetails?.namedCurve === 'prime256v1' && read.export({ format: 'der', type: 'spki' }).equals(key);
  } catch {
    return false;
  }
}

function isPrivateKey(value: string): boolean {
  if (value.includes('PRIVATE KEY')) return true;
  const key = keyBytes(value);
  if (key === undefined) return false;
  try {
    createPrivateKey({ key, format: 'der', type: 'pkcs8' });
    return true;
  } catch {
    return false;
  }
}

/** What is wrong with the public key. The value is never repeated, since a build's log is no place for a private one. */
function publicKeyFault(value: unknown, selling: boolean): string | undefined {
  if (!isSet(value)) {
    return selling ? 'PUBLIC_LICENSE_PUBLIC_KEY is not set, so the site could not check the keys that it sells.' : undefined;
  }
  if (isPublicKey(value)) return undefined;
  const remedy = 'Set it to what "license.ts public --key <private-key-file>" prints.';
  if (isPrivateKey(value)) {
    return (
      'PUBLIC_LICENSE_PUBLIC_KEY holds a private key. It would be published with the site, and whoever has it can make ' +
      `licence keys. ${remedy}`
    );
  }
  return `PUBLIC_LICENSE_PUBLIC_KEY is not a public key, so the site could not check any licence key. ${remedy}`;
}

/**
 * Stops the build when its settings would sell something the site cannot stand behind: a buy button
 * that leads nowhere or to another plan, a key the site cannot check, a price that nobody has
 * confirmed, or a sale whose terms say nothing of refunds. It stops one that would publish the seller's private key, too, whether or not anything
 * is on sale. `settings` are the build's environment variables by name. An empty one counts as not
 * set, because a build system passes a variable nobody set that way. Vercel sets VERCEL in its builds.
 */
export function checkCheckout(
  settings: Readonly<Record<string, unknown>>,
  offers: readonly Pick<Offer, 'plan' | 'name' | 'prices'>[],
  refunds: readonly string[],
): void {
  const faults: string[] = [];
  let selling = false;
  /** Whether any address could be one that takes money. */
  let real = false;
  /** The setting that each address was found under first. */
  const settingOf = new Map<string, string>();
  for (const { plan, name, prices } of offers) {
    for (const { currency, provisional } of Object.values(prices)) {
      const setting = checkoutSetting(plan, currency);
      const address = settings[setting];
      if (!isSet(address)) continue;
      selling = true;
      if (!isExample(address)) real = true;
      if (isCheckoutAddress(address)) {
        const { href } = new URL(address);
        const first = settingOf.get(href);
        if (first === undefined) settingOf.set(href, setting);
        else faults.push(`${first} and ${setting} hold the same address, so one of the two buttons would lead to the wrong checkout.`);
      } else {
        faults.push(
          `${setting} is ${quoted(address)}. It has to be a whole address that starts with https://, ` +
            'with no user name, space or unusual character in it.',
        );
      }
      if (provisional && settings.ALLOW_PROVISIONAL_PRICES_ON_SALE !== '1') {
        faults.push(
          `${setting} puts the ${name.toLowerCase()} on sale at a price that is still provisional. ` +
            `Confirm the price first: set "provisional" to false for it in site/src/content/pricing.ts.`,
        );
      }
    }
  }
  const keyFault = publicKeyFault(settings.PUBLIC_LICENSE_PUBLIC_KEY, selling);
  if (keyFault !== undefined) faults.push(keyFault);
  const standIn = isSet(settings[testRefundsSetting]);
  // Never in what a host builds, and never beside an address that could take money.
  if (standIn && (real || isSet(settings.VERCEL))) {
    faults.push(
      `${testRefundsSetting} is for the browser tests: it is refused on Vercel and beside a checkout address that does not end in .example. ` +
        'Take it out of the settings.',
    );
  }
  if (selling && !(standIn && !real) && refunds.every((paragraph) => paragraph.trim() === '')) {
    faults.push(
      'There is a checkout address and no refund statement, which the terms have to print. ' +
        'Write it in "refunds" in site/src/content/pricing.ts.',
    );
  }
  if (faults.length > 0) throw new Error(`The site cannot be built with these settings.\n- ${faults.join('\n- ')}`);
}
