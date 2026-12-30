import type { Txn } from './normalize';

export type Totals = {
  spend: number;
  income: number;
  /** Part of income that is our own money coming back, not money earned. */
  refunds: number;
  count: number;
  /** Part of spend/income that the bank has not settled and may still change. */
  pending: number;
  /** Rows in the list that the totals leave out because we cannot value them honestly. */
  uncounted: number;
};

export type MonthGroup = { month: string; totals: Totals; txns: Txn[] };

const COUNTED = new Set(['POSTED', 'PENDING']);

export type Treatment = 'counted' | 'own-transfer' | 'no-rupee-value' | 'not-settled';

export function treatmentOf(t: Txn): Treatment {
  if (t.isOwnTransfer) return 'own-transfer';
  if (!COUNTED.has(t.status)) return 'not-settled';
  return t.inrMinor === null ? 'no-rupee-value' : 'counted';
}

export const isRefund = (t: Txn) => t.direction === 'credit' && t.category === 'REFUND';

export function totalsOf(txns: Txn[]): Totals {
  const totals: Totals = { spend: 0, income: 0, refunds: 0, count: txns.length, pending: 0, uncounted: 0 };
  for (const t of txns) {
    const treatment = treatmentOf(t);
    if (treatment === 'own-transfer') continue;
    if (treatment !== 'counted') { totals.uncounted++; continue; }
    if (t.direction === 'debit') totals.spend += t.inrMinor!;
    else {
      totals.income += t.inrMinor!;
      if (isRefund(t)) totals.refunds += t.inrMinor!;
    }
    if (t.status === 'PENDING') totals.pending++;
  }
  return totals;
}

/** Expects newest first and keeps that order. */
export function groupByMonth(txns: Txn[]): MonthGroup[] {
  const groups = new Map<string, Txn[]>();
  for (const t of txns) {
    const list = groups.get(t.month);
    if (list) list.push(t);
    else groups.set(t.month, [t]);
  }
  return [...groups].map(([month, list]) => ({ month, txns: list, totals: totalsOf(list) }));
}
