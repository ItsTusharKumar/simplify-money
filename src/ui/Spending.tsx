import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { decimalToMinor, formatMoney } from '../core/money';
import { totalsOf } from '../core/months';
import type { Txn } from '../core/normalize';
import {
  budgetFor, categoryOf, inRange, rangeOf, spendingByCategory, type BudgetChange, type Period, type Range,
} from '../core/spending';
import { humanize } from '../core/text';
import { addMonths, monthLabel, monthShort } from '../core/time';
import { Sheet } from './Sheets';
import { useTheme } from './theme';

export type Filter = { category: string | null; period: Period | null };
export const NO_FILTER: Filter = { category: null, period: null };

const SPANS = [[1, '1 month'], [3, '3 months'], [6, '6 months'], [0, 'All']] as const;

export const rangeLabel = ({ from, to }: Range) =>
  from === to ? monthLabel(from) : `${monthShort(from)} to ${monthShort(to)}`;

function Chip({ text, selected, onPress }: { text: string; selected: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}
      style={[styles.chip, { borderColor: selected ? theme.accent : theme.line },
        selected && { backgroundColor: theme.accent }]}>
      <Text style={[styles.chipText, { color: selected ? theme.onAccent : theme.ink }]}>{text}</Text>
    </Pressable>
  );
}

function PeriodPicker({ period, months, next, onChange }: {
  period: Period; months: string[]; next?: string; onChange: (p: Period) => void;
}) {
  const ends = next && period.span === 1 ? [next, ...months] : months;
  return (
    <>
      <View style={styles.wrap}>
        {SPANS.map(([span, text]) => (
          <Chip key={span} text={text} selected={period.span === span}
            onPress={() => onChange({ span, end: period.end === next ? months[0] : period.end })} />
        ))}
      </View>
      {period.span ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.line}>
          {ends.map((m) => (
            <Chip key={m} text={m === next ? `${monthShort(m)} · next` : monthShort(m)} selected={m === period.end}
              onPress={() => onChange({ ...period, end: m })} />
          ))}
        </ScrollView>
      ) : null}
    </>
  );
}

type SpendingProps = {
  txns: Txn[]; months: string[]; complete: boolean; budgets: BudgetChange[];
  onBudget: (change: BudgetChange) => Promise<void>; onOpenCategory: (filter: Filter) => void; onClose: () => void;
};

export function SpendingSheet({ txns, months, complete, budgets, onBudget, onOpenCategory, onClose }: SpendingProps) {
  const theme = useTheme();
  const newest = months[0];
  const next = newest && addMonths(newest, 1);
  const [period, setPeriod] = useState<Period>({ end: newest, span: 1 });
  const [editing, setEditing] = useState<string | null>(null);
  const categories = useMemo(() =>
    [...new Set(txns.filter((t) => t.direction === 'debit' && !t.isOwnTransfer).map(categoryOf))], [txns]);

  // The same rule as the month totals: no number until it is the right one.
  if (!complete || !newest) {
    return (
      <Sheet title="Spending" onClose={onClose}>
        <Text style={[styles.text, { color: theme.ink }]}>
          Spending by category will show here once your full history has loaded.
        </Text>
      </Sheet>
    );
  }

  const range = rangeOf(period, months[months.length - 1], newest);
  const month = period.span === 1 ? period.end : null;
  const upcoming = month === next;
  const spent = spendingByCategory(txns, range);
  const before = upcoming ? spendingByCategory(txns, { from: newest, to: newest }) : [];
  const totals = totalsOf(txns.filter((t) => inRange(t, range)));
  const idle = month ? categories.filter((c) => !spent.some((s) => s.category === c))
    .map((category) => ({ category, spend: 0, count: 0 })) : [];
  const lastSpend = (category: string) => before.find((b) => b.category === category)?.spend ?? 0;
  if (upcoming) idle.sort((a, b) => lastSpend(b.category) - lastSpend(a.category));
  const planned = month ? categories.map((c) => budgetFor(budgets, c, month)).filter((b) => b !== null) : [];
  const notes = [
    totals.pending ? `Includes ${totals.pending} pending` : '',
    totals.uncounted ? `${totals.uncounted} not counted` : '',
  ].filter(Boolean).join(' · ');

  return (
    <Sheet title="Spending" onClose={onClose}>
      <PeriodPicker period={period} months={months} next={next}
        onChange={(p) => { setPeriod(p); setEditing(null); }} />
      <View accessible>
        <Text style={[styles.small, { color: theme.muted }]}>{upcoming ? 'Plan for' : 'Spent in'} {rangeLabel(range)}</Text>
        {upcoming ? null : <Text style={[styles.big, { color: theme.ink }]}>{formatMoney(totals.spend)}</Text>}
        {planned.length ? (
          <Text style={[styles.text, { color: theme.ink }]}>
            {formatMoney(planned.reduce((a, b) => a + b, 0))} budgeted in {planned.length} {planned.length === 1 ? 'category' : 'categories'}
          </Text>
        ) : null}
        {notes ? <Text style={[styles.small, { color: theme.warning }]}>{notes}</Text> : null}
      </View>
      {!month && budgets.length
        ? <Text style={[styles.small, { color: theme.muted }]}>Budgets are for one month. Choose 1 month to see them.</Text> : null}
      {upcoming ? (
        <Text style={[styles.small, { color: theme.muted }]}>A budget stays the same every month until you change it.</Text>
      ) : null}
      {[...spent, ...idle].map(({ category, spend, count }) => {
        const budget = month ? budgetFor(budgets, category, month) : null;
        if (!spend && budget === null && month !== null && month < newest) return null;
        return (
          <CategoryRow key={category || '-'} name={humanize(category || null)} spend={spend} count={count}
            total={totals.spend} budget={budget}
            lastMonth={upcoming ? `${formatMoney(lastSpend(category))} spent in ${monthShort(newest)} so far` : null}
            canBudget={month !== null && month >= newest} editing={editing === category}
            onEdit={() => setEditing(category)} onOpen={() => onOpenCategory({ category, period })}
            onSave={async (amount) => {
              await onBudget({ category, from: month!, amount });
              setEditing(null);
            }} />
        );
      })}
      {!spent.length && !idle.length ? <Text style={[styles.text, { color: theme.muted }]}>Nothing spent.</Text> : null}
    </Sheet>
  );
}

function CategoryRow({ name, spend, count, total, budget, lastMonth, canBudget, editing, onEdit, onOpen, onSave }: {
  name: string; spend: number; count: number; total: number; budget: number | null; lastMonth: string | null;
  canBudget: boolean; editing: boolean; onEdit: () => void; onOpen: () => void;
  onSave: (amount: number | null) => Promise<void>;
}) {
  const theme = useTheme();
  const over = budget !== null && spend > budget;
  const part = budget !== null ? (budget ? spend / budget : spend ? 1 : 0) : total ? spend / total : 0;
  const line = lastMonth ?? (budget === null
    ? `${count} ${count === 1 ? 'payment' : 'payments'}${total ? ` · ${share(spend, total)}` : ''}`
    : over ? `${formatMoney(spend - budget)} over your ${formatMoney(budget)} budget`
      : `${formatMoney(budget - spend)} left of ${formatMoney(budget)}`);
  return (
    <View style={[styles.row, { borderColor: theme.line }]}>
      <Pressable onPress={onOpen} disabled={!count} accessibilityRole="button"
        accessibilityLabel={`${name}, ${lastMonth ? '' : `${formatMoney(spend)} spent, `}${line}`}
        accessibilityHint={count ? 'Shows these transactions' : undefined} style={styles.rowMain}>
        <View style={styles.between}>
          <Text style={[styles.name, { color: theme.ink }]}>{name}</Text>
          <Text style={[styles.name, styles.digits, { color: theme.ink }]}>
            {lastMonth ? (budget === null ? 'No budget' : formatMoney(budget)) : formatMoney(spend)}
          </Text>
        </View>
        {lastMonth ? null : (
          <View style={[styles.track, { backgroundColor: theme.line }]}>
            <View style={[styles.bar, { backgroundColor: over ? theme.warning : theme.accent, width: `${Math.min(1, part) * 100}%` }]} />
          </View>
        )}
        <Text style={[styles.small, { color: over && !lastMonth ? theme.warning : theme.muted }]}>{line}</Text>
      </Pressable>
      {!canBudget ? null : editing ? <BudgetEditor name={name} budget={budget} onSave={onSave} /> : (
        <Pressable onPress={onEdit} accessibilityRole="button" style={styles.link}
          accessibilityLabel={`${budget === null ? 'Set' : 'Change'} budget for ${name}`}>
          <Text style={[styles.action, { color: theme.accent }]}>{budget === null ? 'Set budget' : 'Change budget'}</Text>
        </Pressable>
      )}
    </View>
  );
}

const share = (part: number, whole: number) => {
  const percent = Math.round((part / whole) * 100);
  return `${percent || 'under 1'}% of spending`;
};

function BudgetEditor({ name, budget, onSave }: {
  name: string; budget: number | null; onSave: (amount: number | null) => Promise<void>;
}) {
  const theme = useTheme();
  const [text, setText] = useState(budget === null ? '' : String(budget / 100));
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  const saving = state === 'saving';
  const amount = decimalToMinor(text);
  const save = (value: number | null) => {
    setState('saving');
    onSave(value).catch(() => setState('failed'));
  };
  return (
    <View style={styles.editor}>
      <View style={styles.between}>
        <TextInput autoFocus value={text} onChangeText={setText} keyboardType="decimal-pad" placeholder="Amount in ₹"
          placeholderTextColor={theme.muted} accessibilityLabel={`Monthly budget for ${name} in rupees`}
          style={[styles.input, { color: theme.ink, borderColor: theme.muted }]} />
        <Pressable disabled={amount === null || saving} onPress={() => save(amount)} accessibilityRole="button"
          style={[styles.save, { backgroundColor: theme.accent, opacity: amount === null || saving ? 0.4 : 1 }]}>
          <Text style={[styles.action, { color: theme.onAccent }]}>{saving ? 'Saving' : 'Save'}</Text>
        </Pressable>
      </View>
      {budget === null ? null : (
        <Pressable disabled={saving} onPress={() => save(null)} accessibilityRole="button" style={styles.link}>
          <Text style={[styles.action, { color: theme.accent }]}>Remove budget</Text>
        </Pressable>
      )}
      {state === 'failed' ? <Text style={{ color: theme.warning }}>That could not be saved. Try again.</Text> : null}
    </View>
  );
}

export function FilterSheet({ txns, months, filter, onApply, onClose }: {
  txns: Txn[]; months: string[]; filter: Filter; onApply: (f: Filter) => void; onClose: () => void;
}) {
  const theme = useTheme();
  const [draft, setDraft] = useState(filter);
  const categories = useMemo(() => [...new Set(txns.map(categoryOf))]
    .sort((a, b) => humanize(a || null).localeCompare(humanize(b || null))), [txns]);
  const count = useMemo(() => applyFilter(txns, draft, months).length, [txns, draft, months]);
  return (
    <Sheet title="Filter" onClose={onClose}>
      <Text accessibilityRole="header" style={[styles.name, { color: theme.ink }]}>When</Text>
      <View style={styles.wrap}>
        <Chip text="Any time" selected={!draft.period} onPress={() => setDraft({ ...draft, period: null })} />
        <Chip text="Choose months" selected={!!draft.period}
          onPress={() => setDraft({ ...draft, period: draft.period ?? { end: months[0], span: 1 } })} />
      </View>
      {draft.period
        ? <PeriodPicker period={draft.period} months={months} onChange={(period) => setDraft({ ...draft, period })} /> : null}
      <Text accessibilityRole="header" style={[styles.name, { color: theme.ink }]}>Category</Text>
      <View style={styles.wrap}>
        <Chip text="All" selected={draft.category === null} onPress={() => setDraft({ ...draft, category: null })} />
        {categories.map((c) => (
          <Chip key={c || '-'} text={humanize(c || null)} selected={draft.category === c}
            onPress={() => setDraft({ ...draft, category: c })} />
        ))}
      </View>
      <Pressable onPress={() => onApply(draft)} accessibilityRole="button" style={[styles.save, { backgroundColor: theme.accent }]}>
        <Text style={[styles.action, { color: theme.onAccent }]}>Show {count} {count === 1 ? 'transaction' : 'transactions'}</Text>
      </Pressable>
    </Sheet>
  );
}

/** Months are newest first. */
export function applyFilter(txns: Txn[], { category, period }: Filter, months: string[]): Txn[] {
  if (category === null && !period) return txns;
  const range = period && rangeOf(period, months[months.length - 1], months[0]);
  return txns.filter((t) => (category === null || categoryOf(t) === category) && (!range || inRange(t, range)));
}

export function filterLabel({ category, period }: Filter, months: string[]): string {
  return [
    category === null ? '' : humanize(category || null),
    period ? rangeLabel(rangeOf(period, months[months.length - 1], months[0])) : '',
  ].filter(Boolean).join(' · ');
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  line: { gap: 8 },
  chip: { borderWidth: 1, borderRadius: 24, minHeight: 48, paddingHorizontal: 14, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '500' },
  small: { fontSize: 13, lineHeight: 18 },
  text: { fontSize: 16, lineHeight: 23 },
  big: { fontSize: 32, fontWeight: '700', fontVariant: ['tabular-nums'] },
  digits: { fontVariant: ['tabular-nums'] },
  name: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  row: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 4 },
  rowMain: { gap: 6, paddingVertical: 8, minHeight: 48 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3 },
  link: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  action: { fontSize: 15, fontWeight: '600' },
  editor: { paddingBottom: 8 },
  input: { flex: 1, borderWidth: 1, borderRadius: 8, padding: 12, fontSize: 16, minHeight: 48 },
  save: { borderRadius: 8, minHeight: 48, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
});
