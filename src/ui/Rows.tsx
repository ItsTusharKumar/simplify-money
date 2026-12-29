import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { formatMoney } from '../core/money';
import type { MonthGroup } from '../core/months';
import type { Txn } from '../core/normalize';
import { humanize, merchantName } from '../core/text';
import { monthLabel, timeLabel } from '../core/time';
import { amountText, originalAmount, spokenRow } from './describe';
import type { Theme } from './theme';

type RowProps = { txn: Txn; account: string; theme: Theme; onOpen: (t: Txn) => void };

export const TxnRow = memo(function TxnRow({ txn, account, theme, onOpen }: RowProps) {
  const original = originalAmount(txn);
  const quiet = txn.isOwnTransfer;
  const tag = quiet ? 'Own transfer' : txn.status === 'POSTED' ? null : humanize(txn.status);
  return (
    <Pressable
      onPress={() => onOpen(txn)}
      accessibilityRole="button"
      accessibilityLabel={spokenRow(txn, account)}
      android_ripple={{ color: theme.line }}
      style={styles.row}
    >
      <View style={styles.left}>
        <Text numberOfLines={1} style={[styles.merchant, { color: theme.ink }]}>{merchantName(txn.merchant)}</Text>
        <Text numberOfLines={1} style={[styles.small, { color: theme.muted }]}>
          {tag ? <Text style={{ color: quiet ? theme.muted : theme.warning, fontWeight: '600' }}>{tag} · </Text> : null}
          {quiet ? '' : `${humanize(txn.category)} · `}{account} · {timeLabel(txn.occurredAt)}
        </Text>
      </View>
      <View style={styles.right}>
        <Text style={[styles.amount, {
          color: quiet ? theme.muted : txn.direction === 'credit' ? theme.income : theme.ink,
        }]}>{amountText(txn)}</Text>
        {original && txn.inrMinor !== null
          ? <Text style={[styles.small, { color: theme.muted }]}>{original}</Text> : null}
      </View>
    </Pressable>
  );
});

export const DayRow = memo(function DayRow({ label, theme }: { label: string; theme: Theme }) {
  return <Text style={[styles.day, { color: theme.muted }]}>{label}</Text>;
});

type HeaderProps = { group: MonthGroup; searching: boolean; partial: boolean; theme: Theme };

export const MonthHeader = memo(function MonthHeader({ group, searching, partial, theme }: HeaderProps) {
  const { totals } = group;
  const notes = [
    partial && !searching ? 'So far. Still loading' : '',
    totals.pending ? `Includes ${totals.pending} pending` : '',
    totals.uncounted ? `${totals.uncounted} not counted` : '',
  ].filter(Boolean).join(' · ');
  return (
    <View accessible accessibilityRole="header"
      style={[styles.month, { backgroundColor: theme.raised, borderColor: theme.line }]}>
      <View style={styles.monthTop}>
        <Text style={[styles.monthName, { color: theme.ink }]}>{monthLabel(group.month)}</Text>
        <Text style={[styles.small, { color: theme.muted }]}>
          {totals.count} {searching ? 'found' : totals.count === 1 ? 'transaction' : 'transactions'}
        </Text>
      </View>
      <View style={styles.totals}>
        <Total label="Spent" value={formatMoney(totals.spend)} color={theme.ink} theme={theme} />
        <Total label="Earned" value={formatMoney(totals.income)} color={theme.income} theme={theme} />
      </View>
      {notes ? <Text style={[styles.small, { color: theme.warning }]}>{notes}</Text> : null}
    </View>
  );
});

function Total({ label, value, color, theme }: { label: string; value: string; color: string; theme: Theme }) {
  return (
    <View style={styles.total}>
      <Text style={[styles.small, { color: theme.muted }]}>{label}</Text>
      <Text style={[styles.totalValue, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, minHeight: 60, gap: 12 },
  left: { flex: 1, gap: 2 },
  right: { alignItems: 'flex-end', gap: 2 },
  merchant: { fontSize: 16, fontWeight: '500' },
  small: { fontSize: 13, lineHeight: 18 },
  amount: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  day: { fontSize: 13, fontWeight: '600', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 2 },
  month: { paddingHorizontal: 16, paddingVertical: 10, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  monthTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  monthName: { fontSize: 17, fontWeight: '700' },
  totals: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24 },
  total: { flexGrow: 1, flexBasis: 130 },
  totalValue: { fontSize: 18, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
