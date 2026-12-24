/**
 * Made-up content for the gallery, shaped like what the tools show. No person, company or file
 * here is real.
 */

export interface Customer {
  id: number;
  name: string;
  city: string;
  /** Null where the database holds no address. */
  email: string | null;
  orders: number;
  balance: number;
  joined: string;
}

const givenNames = ['Aarav', 'Emma', 'Liam', 'Priya', 'Noah', 'Ananya', 'Olivia', 'Rohan', 'Sofia', 'Kabir', 'Mia'];
const familyNames = ['Sharma', 'Smith', 'Patel', 'Johnson', 'Iyer', 'Brown', 'Khan', 'Garcia', 'Reddy', 'Rossi', 'Nair'];
const cities = ['Pune', 'Leeds', 'Chennai', 'Toronto', 'Jaipur', 'Lyon', 'Kochi', 'Austin', 'Indore', 'Porto'];

const pick = (items: readonly string[], index: number): string => items[index % items.length] ?? '';

const twoDigits = (value: number): string => String(value).padStart(2, '0');

function customer(index: number): Customer {
  const given = pick(givenNames, index * 7 + 3);
  const family = pick(familyNames, index * 5 + Math.floor(index / 11));
  return {
    id: 10_001 + index,
    name: `${given} ${family}`,
    city: pick(cities, index * 3 + 1),
    email: index % 9 === 4 ? null : `${given}.${family}@example.com`.toLowerCase(),
    orders: (index * 37) % 64,
    balance: ((index * 7919) % 250_000) / 100,
    joined: `${2019 + (index % 8)}-${twoDigits(1 + ((index * 5) % 12))}-${twoDigits(1 + ((index * 11) % 28))}`,
  };
}

/** A table of the size the Access tool meets every day. */
export const customers: readonly Customer[] = Array.from({ length: 1204 }, (_, index) => customer(index));

export interface LogLine {
  line: number;
  time: string;
  file: string;
  change: string;
}

const logFiles = [
  'Employment contract.docx',
  'Board pack Q3.pptx',
  'Price list 2026.xlsx',
  'Supplier agreement.docx',
  'Staff handbook.docx',
  'Sales deck - north.pptx',
];
const logChanges = [
  'Northwind Traders became Northwind Global',
  'FY 2025-26 became FY 2026-27',
  '14 Harbour Road became 2 Station Square',
  '020 7946 0321 became 020 7946 0988',
];

/** One line of a table too long to hold whole: a million of these stand in for a lazy source. */
export function logLine(index: number): LogLine {
  const second = index % 86_400;
  return {
    line: index + 1,
    time: `${twoDigits(Math.floor(second / 3600))}:${twoDigits(Math.floor(second / 60) % 60)}:${twoDigits(second % 60)}`,
    file: pick(logFiles, index * 5 + Math.floor(index / 7)),
    change: pick(logChanges, index * 3 + Math.floor(index / 5)),
  };
}

export interface SampleFile {
  name: string;
  size: string;
  /** How many matches the tool found, for a file it could read. */
  matches?: number;
  /** Why the tool left the file out. */
  reason?: string;
}

export const sampleFiles: readonly SampleFile[] = [
  { name: 'Employment contract - template.docx', size: '48 KB', matches: 14 },
  { name: 'Board pack Q3.pptx', size: '3.1 MB', matches: 9 },
  { name: 'Price list 2026.xlsx', size: '212 KB', matches: 37 },
  { name: 'Staff handbook.docx', size: '1.4 MB', matches: 0 },
  { name: 'Old letterhead.doc', size: '64 KB', reason: 'Older .doc format' },
  { name: 'Signed lease.pdf', size: '880 KB', reason: 'Not an Office file' },
];
