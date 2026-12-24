import type { MailAddress } from '../model';

/** "Name <address>", or whichever of the two the source has. */
export function mailboxText({ name, address }: MailAddress): string {
  if (name === '') return address;
  return address === '' ? name : `${name} <${address}>`;
}

/** Recipients the way Outlook lists them: with semicolons, because names contain commas. */
export function recipientList(mailboxes: readonly MailAddress[]): string {
  return mailboxes.map(mailboxText).join('; ');
}
