import type { FactTable } from './types';

/** What each kind of export writes, on all three mail pages: they share one tool. */
export const mailFormats: FactTable = {
  caption: 'EML, MBOX or PDF',
  columns: ['Format', 'Files', 'Other scripts and emoji', 'Good for'],
  rows: [
    ['EML', 'One for each message', 'Kept', 'Opening one message in a mail program'],
    ['MBOX', 'One for each folder that receives messages, every message once', 'Kept', 'Moving many messages into another mail program'],
    [
      'PDF',
      'One for each message',
      'Latin, Greek, Cyrillic and Devanagari, with placeholder marks for the rest',
      'Reading, printing and filing, as text',
    ],
  ],
};
