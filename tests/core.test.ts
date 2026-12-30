import { describe, expect, it } from 'vitest';
import { decimalToMinor, formatMoney } from '../src/core/money';
import { groupByMonth, totalsOf } from '../src/core/months';
import { parseRecord, type Txn } from '../src/core/normalize';
import { humanize, merchantName, searchKey } from '../src/core/text';
import { dayLabel, monthKey, parseInstant, timeLabel } from '../src/core/time';
import { legacy, row } from './helpers';

const txn = (record: unknown): Txn => {
  const parsed = parseRecord(record);
  if (parsed.kind !== 'txn') throw new Error(JSON.stringify(parsed));
  return parsed.txn;
};

describe('money', () => {
  it('reads decimals exactly, including the ones floating point gets wrong', () => {
    for (let paise = 0; paise < 200_000; paise++) {
      const text = `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
      if (decimalToMinor(text) !== paise) throw new Error(text);
    }
    expect(decimalToMinor('90071992547409.91')).toBe(9007199254740991);
    expect(decimalToMinor('516.4')).toBe(51640);
    expect(decimalToMinor('516')).toBe(51600);
  });
  it('refuses to guess', () => {
    for (const bad of ['', 'abc', '1.005', '-5.00', '1e3', 'NaN']) expect(decimalToMinor(bad)).toBeNull();
  });
  it('groups the Indian way', () => {
    expect(formatMoney(123456789)).toBe('₹12,34,567.89');
    expect(formatMoney(100000000000)).toBe('₹1,00,00,00,000.00');
    expect(formatMoney(99999)).toBe('₹999.99');
    expect(formatMoney(5)).toBe('₹0.05');
    expect(formatMoney(-150000)).toBe('−₹1,500.00');
    expect(formatMoney(123456700, 'USD')).toBe('$1,234,567.00');
    expect(formatMoney(1500, 'JPY')).toBe('¥1,500');
  });
});

describe('time', () => {
  it('puts a late-evening UTC salary in the next Indian month', () => {
    const paid = Date.parse('2026-09-30T19:15:00Z');
    expect(monthKey(paid)).toBe('2026-10');
    expect(dayLabel(paid)).toBe('Thu, 1 Oct');
    expect(timeLabel(paid)).toBe('12:45 am');
    expect(monthKey(Date.parse('2026-08-31T18:29:59Z'))).toBe('2026-08');
    expect(monthKey(Date.parse('2026-08-31T18:30:00Z'))).toBe('2026-09');
  });
  it('reads both formats to the same instant', () => {
    expect(parseInstant(1774981380)).toBe(Date.parse('2026-03-31T18:23:00Z'));
    expect(parseInstant('2026-03-31T18:23:00')).toBe(Date.parse('2026-03-31T18:23:00Z'));
    expect(parseInstant('soon')).toBeNull();
  });
});

describe('records', () => {
  it('reads old and new shapes into the same thing', () => {
    expect(txn(legacy('7'))).toMatchObject(
      { id: '7', amountMinor: 51649, inrMinor: 51649, direction: 'debit', currency: 'INR', accountRef: '4821' });
    expect(txn(row('7', { amount_minor: 51649 }))).toMatchObject(
      { id: '7', amountMinor: 51649, inrMinor: 51649, direction: 'debit', currency: 'INR' });
  });
  it('reports what it cannot read instead of inventing a value', () => {
    expect(parseRecord(legacy('1', { amount: 'n/a' }))).toMatchObject({ kind: 'unreadable', reason: 'amount' });
    expect(parseRecord(row('1', { amount_minor: 10.5 }))).toMatchObject({ kind: 'unreadable' });
    expect(parseRecord(row('1', { direction: 'sideways' }))).toMatchObject({ kind: 'unreadable' });
    expect(parseRecord(null)).toMatchObject({ kind: 'unreadable', reason: 'no id' });
  });
});

describe('totals', () => {
  it('leaves out own transfers in both shapes, but counts money sent to other people', () => {
    const totals = totalsOf([
      row('a', { counterparty: { type: 'OWN_ACCOUNT', account_id: 'acc_2' }, category: 'TRANSFER' }),
      legacy('b', { linked_account: '9075', category: 'TRANSFER' }),
      row('c', { category: 'TRANSFERS_OUT', amount_minor: 700 }),
    ].map(txn));
    expect(totals).toMatchObject({ spend: 700, income: 0, count: 3, uncounted: 0 });
  });
  it('values foreign spending in rupees, and says so when it cannot', () => {
    const totals = totalsOf([
      row('a', { currency: 'USD', amount_minor: 2000, fx: { inr_minor: 173570 } }),
      row('b', { currency: 'USD', amount_minor: 2000 }),
    ].map(txn));
    expect(totals).toMatchObject({ spend: 173570, uncounted: 1 });
  });
  it('counts pending but flags it, and leaves out failed payments', () => {
    const totals = totalsOf([
      row('a', { status: 'PENDING' }), row('b', { status: 'FAILED' }), row('c'),
    ].map(txn));
    expect(totals).toMatchObject({ spend: 2000, pending: 1, uncounted: 1 });
  });
  it('keeps refunds in income, as the checkpoint does, and says how much they are', () => {
    const totals = totalsOf([
      row('a', { direction: 'credit', category: 'SALARY', amount_minor: 9000 }),
      row('b', { direction: 'credit', category: 'REFUND', amount_minor: 400 }),
      legacy('c', { type: 'CR', category: 'REFUND', amount: '3.00' }),
      row('d', { direction: 'credit', category: 'REFUND', amount_minor: 50, status: 'FAILED' }),
    ].map(txn));
    expect(totals).toMatchObject({ income: 9700, refunds: 700, uncounted: 1 });
  });
  it('groups by Indian month', () => {
    const groups = groupByMonth([
      row('a', { occurred_at: '2026-08-31T21:00:00Z' }), row('b', { occurred_at: '2026-08-31T18:20:00Z' }),
    ].map(txn));
    expect(groups.map((g) => g.month)).toEqual(['2026-09', '2026-08']);
  });
});

describe('text', () => {
  it('cleans rails off names and copes with unknown categories', () => {
    expect(merchantName('UPI/CHAI POINT')).toBe('CHAI POINT');
    expect(merchantName('IMPS/P2A/MEENA IYER RENT')).toBe('MEENA IYER RENT');
    expect(merchantName('UPI/')).toBe('UPI/');
    expect(humanize('BNPL_EMI')).toBe('Bnpl emi');
    expect(humanize(null)).toBe('Uncategorised');
  });
  it('searches across scripts and punctuation', () => {
    expect(searchKey('राम किराना स्टोर')).toContain(searchKey('किराना'));
    expect(searchKey('H&M INDIA')).toContain(searchKey('h & m'));
    expect(searchKey('☕ Third Wave Coffee')).toContain(searchKey('thirdwave'));
  });
});
