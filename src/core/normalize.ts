import { decimalToMinor, exponentOf } from './money';
import { monthKey, parseInstant } from './time';

export type Txn = {
  id: string;
  occurredAt: number;
  month: string;
  direction: 'debit' | 'credit';
  amountMinor: number;
  currency: string;
  /** What this was worth in paise. Null when it is foreign and the API gave no rupee value. */
  inrMinor: number | null;
  merchant: string;
  category: string | null;
  status: string;
  /** Newer records give an account id, older ones only the last four digits. */
  accountRef: string;
  isOwnTransfer: boolean;
};

export type Parsed =
  | { kind: 'txn'; id: string; updatedAt: number | null; txn: Txn; raw: string }
  | { kind: 'deleted'; id: string; updatedAt: number | null }
  | { kind: 'unreadable'; id: string; reason: string; raw: string };

const DIRECTIONS: Record<string, Txn['direction']> = {
  debit: 'debit', dr: 'debit', credit: 'credit', cr: 'credit',
};

/**
 * The API serves two record shapes. From 1 April 2026: account_id, ISO times,
 * amount_minor. Before that: account (last four), epoch seconds, a decimal string.
 * Only the first is documented.
 */
export function parseRecord(record: any): Parsed {
  const raw = JSON.stringify(record) ?? 'null';
  const id = record?.id == null ? '' : String(record.id);
  const unreadable = (reason: string): Parsed =>
    ({ kind: 'unreadable', id: id || `no-id:${raw}`, reason, raw });
  if (!id) return unreadable('no id');

  const updatedAt = parseInstant(record.updated_at);
  if (record.deleted === true) return { kind: 'deleted', id, updatedAt };

  const occurredAt = parseInstant(record.occurred_at ?? record.txn_time);
  if (occurredAt === null) return unreadable('time');

  const direction = DIRECTIONS[String(record.direction ?? record.type).toLowerCase()];
  if (!direction) return unreadable('direction');

  const currency = String(record.currency ?? 'INR').toUpperCase();
  const amountMinor = record.amount_minor !== undefined
    ? wholeNumber(record.amount_minor)
    : decimalToMinor(String(record.amount), exponentOf(currency));
  if (amountMinor === null) return unreadable('amount');

  return {
    kind: 'txn', id, updatedAt, raw,
    txn: {
      id, occurredAt, direction, amountMinor, currency,
      month: monthKey(occurredAt),
      inrMinor: currency === 'INR' ? amountMinor : wholeNumber(record.fx?.inr_minor),
      merchant: String(record.merchant ?? record.merchant_name ?? '').trim() || 'Unknown merchant',
      category: record.category ?? null,
      status: String(record.status ?? 'POSTED').toUpperCase(),
      accountRef: String(record.account_id ?? record.account ?? ''),
      // Only an explicit link counts. A TRANSFER category alone is a guess, and
      // TRANSFERS_OUT is money to other people, which is spending.
      isOwnTransfer: record.counterparty?.type === 'OWN_ACCOUNT' || Boolean(record.linked_account),
    },
  };
}

function wholeNumber(value: unknown): number | null {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
}
