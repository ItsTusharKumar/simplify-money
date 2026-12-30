import { treatmentOf } from './months';
import type { Txn } from './normalize';
import { addMonths } from './time';

/** The bank leaves some rows without a category. They still have to add up, so they get a group. */
export const categoryOf = (t: Txn) => t.category ?? '';

export type Range = { from: string; to: string };
/** `span` months ending with `end`. Zero means the whole history. */
export type Period = { end: string; span: number };

/** Never starts before the history does, so the label does not promise months we do not have. */
export function rangeOf(period: Period, oldest: string, newest: string): Range {
  if (!period.span) return { from: oldest, to: newest };
  const from = addMonths(period.end, 1 - period.span);
  return { from: from < oldest ? oldest : from, to: period.end };
}

export const inRange = (t: Txn, range: Range) => t.month >= range.from && t.month <= range.to;

export type CategorySpend = { category: string; spend: number; count: number };

/** Counts exactly what the month totals count, so the categories always add up to Spent. */
export function spendingByCategory(txns: Txn[], range: Range): CategorySpend[] {
  const found = new Map<string, CategorySpend>();
  for (const t of txns) {
    if (!inRange(t, range) || t.direction !== 'debit' || treatmentOf(t) !== 'counted') continue;
    const category = categoryOf(t);
    const entry = found.get(category) ?? { category, spend: 0, count: 0 };
    entry.spend += t.inrMinor!;
    entry.count++;
    found.set(category, entry);
  }
  return [...found.values()].sort((a, b) => b.spend - a.spend || (a.category < b.category ? -1 : 1));
}

/** A budget starts in a month and holds until it is changed. Null means it was removed. */
export type BudgetChange = { category: string; from: string; amount: number | null };

export function budgetFor(changes: BudgetChange[], category: string, month: string): number | null {
  let latest: BudgetChange | null = null;
  for (const c of changes) {
    if (c.category === category && c.from <= month && (!latest || c.from > latest.from)) latest = c;
  }
  return latest?.amount ?? null;
}

export const withBudget = (changes: BudgetChange[], change: BudgetChange): BudgetChange[] =>
  [...changes.filter((c) => c.category !== change.category || c.from !== change.from), change];
