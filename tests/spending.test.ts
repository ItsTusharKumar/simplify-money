import { describe, expect, it } from 'vitest';
import { groupByMonth } from '../src/core/months';
import { parseRecord, type Txn } from '../src/core/normalize';
import { budgetFor, rangeOf, spendingByCategory, withBudget, type BudgetChange } from '../src/core/spending';
import { addMonths } from '../src/core/time';
import { syncOnce } from '../src/data/sync';
import { databaseFile, FakeServer, legacy, row } from './helpers';

const txn = (record: unknown): Txn => {
  const parsed = parseRecord(record);
  if (parsed.kind !== 'txn') throw new Error(JSON.stringify(parsed));
  return parsed.txn;
};
const at = (month: string) => ({ occurred_at: `${month}-15T06:00:00Z` });

describe('spending by category', () => {
  const txns = [
    row('a', { ...at('2026-09'), category: 'SHOPPING', amount_minor: 500 }),
    row('b', { ...at('2026-08'), category: 'SHOPPING', amount_minor: 300 }),
    row('c', { ...at('2026-09'), category: 'FOOD', amount_minor: 700, status: 'PENDING' }),
    row('d', { ...at('2026-09'), category: null, amount_minor: 20 }),
    row('own', { ...at('2026-09'), category: 'TRANSFER', counterparty: { type: 'OWN_ACCOUNT' } }),
    row('failed', { ...at('2026-09'), category: 'FOOD', status: 'FAILED' }),
    row('refund', { ...at('2026-09'), category: 'REFUND', direction: 'credit' }),
    row('usd', { ...at('2026-09'), category: 'SHOPPING', currency: 'USD', amount_minor: 9, fx: { inr_minor: 800 } }),
    row('usd?', { ...at('2026-09'), category: 'SHOPPING', currency: 'USD', amount_minor: 9 }),
  ].map(txn);

  it('adds up to exactly what the month says was spent', () => {
    const september = spendingByCategory(txns, { from: '2026-09', to: '2026-09' });
    expect(september).toEqual([
      { category: 'SHOPPING', spend: 1300, count: 2 },
      { category: 'FOOD', spend: 700, count: 1 },
      { category: '', spend: 20, count: 1 },
    ]);
    const month = groupByMonth(txns).find((g) => g.month === '2026-09')!;
    expect(september.reduce((sum, c) => sum + c.spend, 0)).toBe(month.totals.spend);
  });
  it('covers several months together, both ends included', () => {
    const range = rangeOf({ end: '2026-09', span: 3 }, '2026-08', '2026-10');
    expect(range).toEqual({ from: '2026-08', to: '2026-09' });
    expect(spendingByCategory(txns, range)[0]).toEqual({ category: 'SHOPPING', spend: 1600, count: 3 });
    expect(rangeOf({ end: '2026-09', span: 0 }, '2025-10', '2026-10')).toEqual({ from: '2025-10', to: '2026-10' });
  });
  it('steps across the end of a year', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-02', -5)).toBe('2025-09');
  });
});

describe('budgets', () => {
  it('start in their month, carry on, and leave earlier months alone', () => {
    let budgets: BudgetChange[] = [];
    const set = (from: string, amount: number | null) => {
      budgets = withBudget(budgets, { category: 'FOOD', from, amount });
    };
    set('2026-11', 5000);
    set('2027-01', 9000);
    set('2026-11', 6000);
    set('2027-03', null);
    const seen = ['2026-10', '2026-11', '2026-12', '2027-02', '2027-03'].map((m) => budgetFor(budgets, 'FOOD', m));
    expect(seen).toEqual([null, 6000, 6000, 9000, null]);
    expect(budgetFor(budgets, 'SHOPPING', '2026-12')).toBeNull();
  });
  it('survive a restart, and a server that makes us fetch everything again', async () => {
    const file = await databaseFile();
    const store = await file.connect();
    const server = new FakeServer([row('a'), row('b'), legacy('10'), legacy('11')]);
    await syncOnce(server.api(), store);
    await store.saveBudget({ category: 'FOOD', from: '2026-11', amount: 6000 });
    server.epoch++;
    const again = await file.connect();
    await syncOnce(server.api(), again);
    expect(server.requests.filter((r) => r.startsWith('/v1/transactions?')).length).toBeGreaterThan(2);
    expect(await again.budgets()).toEqual([{ category: 'FOOD', from: '2026-11', amount: 6000 }]);
  });
});
