import { formatMoney } from '../core/money';
import { isRefund, treatmentOf } from '../core/months';
import type { Txn } from '../core/normalize';
import { humanize, merchantName } from '../core/text';
import { dayLabel, timeLabel } from '../core/time';
import type { Account } from '../data/store';

/** New records name the account by id, old ones by its last four digits. */
export const findAccount = (accounts: Account[], ref: string) =>
  accounts.find((a) => a.id === ref) ?? accounts.find((a) => a.last4 === ref);

export const accountName = (accounts: Account[], ref: string) =>
  findAccount(accounts, ref)?.nickname ?? (ref ? `Account ${ref.replace(/^acc_/, '')}` : 'Unknown account');

/** The rupee value when there is one, since that is what the totals add up. */
export function amountText(t: Txn): string {
  const sign = t.direction === 'credit' ? '+' : '';
  return sign + (t.inrMinor === null ? formatMoney(t.amountMinor, t.currency) : formatMoney(t.inrMinor));
}

export const originalAmount = (t: Txn) =>
  t.currency === 'INR' ? null : formatMoney(t.amountMinor, t.currency);

export function countingNote(t: Txn): string | null {
  switch (treatmentOf(t)) {
    case 'counted': return isRefund(t)
      ? 'A refund is your own money coming back. It is inside the Earned total, and that total says how much is refunds.'
      : null;
    case 'own-transfer': return 'Moved between your own accounts, so it is not counted as spent or earned.';
    case 'no-rupee-value': return `Not in your totals: we do not have a rupee value for this ${t.currency} payment.`;
    case 'not-settled': return `Not in your totals: the bank marked this ${humanize(t.status).toLowerCase()}.`;
  }
}

/** One sentence for a screen reader, instead of five fragments. */
export function spokenRow(t: Txn, account: string): string {
  const verb = t.isOwnTransfer ? 'own transfer' : t.direction === 'debit' ? 'spent' : 'received';
  return [
    merchantName(t.merchant), `${verb} ${amountText(t).replace('+', '')}`, humanize(t.category), account,
    `${dayLabel(t.occurredAt)}, ${timeLabel(t.occurredAt)}`,
    t.status === 'POSTED' ? '' : humanize(t.status),
  ].filter(Boolean).join(', ');
}
