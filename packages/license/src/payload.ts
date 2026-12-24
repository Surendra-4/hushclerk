import type { License, LicensePlan } from './api';
import { malformed } from './license-error';

type Product = License['products'][number];

const PRODUCTS: Record<Product, true> = {
  replace: true,
  access: true,
  mail: true,
  xer: true,
  payslip: true,
  all: true,
};

const PLANS: Record<LicensePlan, true> = { lifetime: true, year: true, month: true, week: true };

/**
 * 9999-12-31T23:59:59Z. Later dates cannot be written with a four-digit year, and a timestamp
 * given in milliseconds by mistake lands far beyond it instead of minting a key that outlives us.
 */
const LAST_SECOND = 253_402_300_799;

const TIMESTAMP = 'whole seconds since the Unix epoch, no later than the year 9999';

export function isProduct(value: unknown): value is Product {
  return typeof value === 'string' && Object.hasOwn(PRODUCTS, value);
}

export function isPlan(value: unknown): value is LicensePlan {
  return typeof value === 'string' && Object.hasOwn(PLANS, value);
}

/**
 * The payload of a key: the license as compact JSON under two-letter names, which keeps a key
 * short enough to paste. id, pr = products, pl = plan, ia = issuedAt, ex = expiresAt.
 * Throws LicenseError 'malformed' for a license that `decodePayload` would turn down.
 */
export function encodePayload(license: License): string {
  const { id, products, plan, issuedAt, expiresAt } = checkLicense(license);
  return JSON.stringify({ id, pr: products, pl: plan, ia: issuedAt, ex: expiresAt });
}

/** Reads a payload back into a license. Throws LicenseError 'malformed' unless all is in order. */
export function decodePayload(json: string): License {
  let payload: unknown;
  try {
    payload = JSON.parse(json);
  } catch {
    throw malformed('The payload is not JSON');
  }
  if (!isRecord(payload)) throw malformed('The payload is not a JSON object');
  const { id, pr, pl, ia, ex, ...others } = payload;
  const [unknownField] = Object.keys(others);
  if (unknownField !== undefined) throw malformed(`Unknown field ${JSON.stringify(unknownField)}`);
  return checkLicense({ id, products: pr, plan: pl, issuedAt: ia, expiresAt: ex });
}

function checkLicense(candidate: Record<keyof License, unknown>): License {
  const { id, plan, issuedAt, expiresAt } = candidate;
  if (typeof id !== 'string' || id === '') throw malformed('The id must be a non-empty string');

  if (!Array.isArray(candidate.products) || candidate.products.length === 0) {
    throw malformed('The products must be a list of at least one product');
  }
  const listed: unknown[] = candidate.products;
  const products: Product[] = [];
  for (const product of listed) {
    if (!isProduct(product)) throw malformed(`Unknown product ${JSON.stringify(product)}`);
    products.push(product);
  }

  if (!isPlan(plan)) throw malformed(`Unknown plan ${JSON.stringify(plan)}`);
  if (!isTimestamp(issuedAt)) throw malformed(`issuedAt must be ${TIMESTAMP}`);
  if (expiresAt !== null && !isTimestamp(expiresAt)) {
    throw malformed(`expiresAt must be null or ${TIMESTAMP}`);
  }
  // The plan is what the buyer is shown and the expiry is what is enforced: they may not disagree.
  if (plan === 'lifetime' && expiresAt !== null) {
    throw malformed('A lifetime license cannot have an expiry');
  }
  if (plan !== 'lifetime' && expiresAt === null) {
    throw malformed(`A ${plan} license needs an expiry`);
  }

  return { id, products, plan, issuedAt, expiresAt };
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= LAST_SECOND;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
