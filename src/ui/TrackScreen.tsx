import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatMoney } from '../core/money';
import { groupByMonth, totalsOf, type MonthGroup } from '../core/months';
import type { Txn } from '../core/normalize';
import { humanize, searchKey } from '../core/text';
import { dayKey, dayLabel, monthLabel, monthShort, timeLabel } from '../core/time';
import { useTrack, type SyncStatus } from '../data/useTrack';
import { accountName } from './describe';
import { DayRow, MonthHeader, TxnRow, type TotalsState } from './Rows';
import { DetailSheet, ServerSheet } from './Sheets';
import { applyFilter, FilterSheet, filterLabel, NO_FILTER, SpendingSheet, type Filter } from './Spending';
import { useTheme } from './theme';

type Item =
  | { type: 'month'; key: string; group: MonthGroup }
  | { type: 'day'; key: string; label: string }
  | { type: 'txn'; key: string; txn: Txn };

function layOut(groups: MonthGroup[]) {
  const items: Item[] = [];
  const monthAt: number[] = [];
  for (const group of groups) {
    monthAt.push(items.length);
    items.push({ type: 'month', key: group.month, group });
    let day = '';
    for (const txn of group.txns) {
      const key = dayKey(txn.occurredAt);
      if (key !== day) items.push({ type: 'day', key: (day = key), label: dayLabel(txn.occurredAt) });
      items.push({ type: 'txn', key: `t:${txn.id}`, txn });
    }
  }
  return { items, monthAt };
}

const EMPTY: Txn[] = [];

export function TrackScreen({ serverUrl, onServerChange }: {
  serverUrl: string; onServerChange: (url: string) => void;
}) {
  const theme = useTheme();
  const { store, transactions, accounts, unreadable, budgets, status, refresh, saveBudget } = useTrack(serverUrl);
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'server' | 'spending' | 'filter' | null>(null);
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [pulling, setPulling] = useState(false);
  const list = useRef<FlashListRef<Item>>(null);

  const all = transactions ?? EMPTY;
  const complete = status.lastSyncedAt !== null;
  const totalsState: TotalsState = complete ? 'ready' : status.problem ? 'stopped' : 'loading';
  const wanted = searchKey(useDeferredValue(query));
  // Newest first, like the transactions they come from.
  const months = useMemo(() => [...new Set(all.map((t) => t.month))], [all]);
  const filtering = filter.category !== null || filter.period !== null;
  const searching = wanted !== '' || filtering;

  const found = useMemo(() => {
    const base = applyFilter(all, filter, months);
    if (!wanted) return base;
    // A year of history has a few dozen distinct merchants, so remember each answer.
    const seen = new Map<string, boolean>();
    return base.filter((t) => {
      const text = `${t.merchant}\n${humanize(t.category)}`;
      let hit = seen.get(text);
      if (hit === undefined) {
        hit = searchKey(t.merchant).includes(wanted) || searchKey(humanize(t.category)).includes(wanted);
        seen.set(text, hit);
      }
      return hit;
    });
  }, [all, filter, months, wanted]);

  const groups = useMemo(() => groupByMonth(found), [found]);
  const { items, monthAt } = useMemo(() => layOut(groups), [groups]);
  const foundTotals = useMemo(() => totalsOf(found), [found]);
  // Looked up by id, so an open transaction shows a change the moment it syncs.
  const opened = openId === null ? undefined : all.find((t) => t.id === openId);

  const open = useCallback((t: Txn) => setOpenId(t.id), []);
  const pull = useCallback(async () => {
    setPulling(true);
    await refresh();
    setPulling(false);
  }, [refresh]);

  const renderItem = useCallback(({ item }: { item: Item }) => {
    if (item.type === 'month') {
      return <MonthHeader group={item.group} searching={searching} state={totalsState} theme={theme} />;
    }
    if (item.type === 'day') return <DayRow label={item.label} theme={theme} />;
    return <TxnRow txn={item.txn} account={accountName(accounts, item.txn.accountRef)} theme={theme} onOpen={open} />;
  }, [accounts, open, searching, theme, totalsState]);

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]} edges={['top', 'left', 'right']}>
      <View style={styles.bar}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>Track</Text>
        <View style={styles.actions}>
          <Pressable onPress={() => setSheet('spending')} accessibilityRole="button" style={styles.tap}>
            <Text style={[styles.action, { color: theme.accent }]}>Spending</Text>
          </Pressable>
          <Pressable onPress={() => setSheet('server')} accessibilityRole="button" style={styles.tap}>
            <Text style={[styles.action, { color: theme.accent }]}>Server</Text>
          </Pressable>
        </View>
      </View>
      <StatusLine status={status} loaded={all.length} unreadable={unreadable} onRetry={refresh} />
      <View style={[styles.search, { backgroundColor: theme.raised }]}>
        <TextInput
          value={query} onChangeText={setQuery} placeholder="Search merchant or category"
          placeholderTextColor={theme.muted} accessibilityLabel="Search merchant or category"
          autoCorrect={false} autoCapitalize="none" returnKeyType="search"
          style={[styles.searchText, { color: theme.ink }]}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Clear search" style={styles.tap}>
            <Text style={[styles.action, { color: theme.accent }]}>Clear</Text>
          </Pressable>
        ) : (
          <Pressable disabled={!months.length} onPress={() => setSheet('filter')} accessibilityRole="button" style={styles.tap}>
            <Text style={[styles.action, { color: theme.accent }]}>Filter</Text>
          </Pressable>
        )}
      </View>
      {filtering ? (
        <View style={styles.filter}>
          <Pressable onPress={() => setSheet('filter')} accessibilityRole="button"
            accessibilityLabel={`Filter: ${filterLabel(filter, months)}. Change`} style={styles.filterText}>
            <Text style={[styles.chipText, { color: theme.ink }]}>{filterLabel(filter, months)}</Text>
          </Pressable>
          <Pressable onPress={() => setFilter(NO_FILTER)} accessibilityRole="button" style={styles.tap}>
            <Text style={[styles.action, { color: theme.accent }]}>Show all</Text>
          </Pressable>
        </View>
      ) : null}
      {searching ? (
        <Text accessibilityLiveRegion="polite" style={[styles.summary, { color: theme.muted }]}>
          {complete
            ? `${found.length} found · Spent ${formatMoney(foundTotals.spend)} · Earned ${formatMoney(foundTotals.income)}`
            : `${found.length} found so far · Spent ${formatMoney(foundTotals.spend)} · Earned ${formatMoney(foundTotals.income)} · Not complete yet`}
        </Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.months} contentContainerStyle={styles.monthsRow}>
          {groups.map((g, i) => (
            <Pressable key={g.month} accessibilityRole="button" accessibilityLabel={`Go to ${monthLabel(g.month)}`}
              onPress={() => list.current?.scrollToIndex({ index: monthAt[i], animated: false })}
              style={[styles.chip, { borderColor: theme.line }]}>
              <Text style={[styles.chipText, { color: theme.ink }]}>{monthShort(g.month)}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View style={styles.fill}>
        <FlashList
          ref={list}
          data={items}
          renderItem={renderItem}
          keyExtractor={(item) => item.key}
          getItemType={(item) => item.type}
          stickyHeaderIndices={monthAt}
          keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={Keyboard.dismiss}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={pull} />}
          ListEmptyComponent={<Empty loading={transactions === null || (status.phase === 'syncing' && !all.length)}
            searching={searching} complete={complete} query={query} />}
        />
      </View>
      {opened && store
        ? <DetailSheet txn={opened} accounts={accounts} store={store} onClose={() => setOpenId(null)} /> : null}
      {sheet === 'spending' ? (
        <SpendingSheet txns={all} months={months} complete={complete} budgets={budgets} onBudget={saveBudget}
          onOpenCategory={(f) => { setSheet(null); setQuery(''); setFilter(f); }} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'filter' ? (
        <FilterSheet txns={all} months={months} filter={filter} onClose={() => setSheet(null)}
          onApply={(f) => { setSheet(null); setFilter(f); }} />
      ) : null}
      {sheet === 'server' ? (
        <ServerSheet url={serverUrl} onClose={() => setSheet(null)}
          onSave={(url) => { setSheet(null); setQuery(''); onServerChange(url); }} />
      ) : null}
    </SafeAreaView>
  );
}

function statusText(status: SyncStatus, loaded: number): { text: string; bad: boolean } {
  const at = status.lastSyncedAt;
  const when = at === null ? '' : dayKey(at) === dayKey(Date.now())
    ? timeLabel(at) : `${dayLabel(at)}, ${timeLabel(at)}`;
  if (status.problem === 'storage') return { text: 'Your transactions could not be saved on this phone.', bad: true };
  if (status.problem) {
    const what = status.problem === 'offline' ? 'Can’t reach the server.' : 'The server is having trouble.';
    return { bad: true, text: at !== null ? `${what} Showing what we had at ${when}.`
      : loaded ? `${what} Only part of your history is here. We’ll carry on from where we stopped.`
        : `${what} We’ll keep trying.` };
  }
  if (status.phase === 'syncing') {
    return { bad: false, text: at === null
      ? `Getting your history. ${loaded} transactions so far.` : `Checking for changes. Last updated ${when}.` };
  }
  return { bad: false, text: `Up to date at ${when}` };
}

function StatusLine({ status, loaded, unreadable, onRetry }: {
  status: SyncStatus; loaded: number; unreadable: number; onRetry: () => void;
}) {
  const theme = useTheme();
  const { text, bad } = statusText(status, loaded);
  return (
    <View style={[styles.status, bad && { backgroundColor: theme.warningFill }]}>
      <View style={styles.fill}>
        <Text accessibilityLiveRegion={bad ? 'polite' : 'none'}
          style={[styles.statusText, { color: bad ? theme.warning : theme.muted }]}>{text}</Text>
        {unreadable ? (
          <Text style={[styles.statusText, { color: theme.warning }]}>
            {unreadable === 1 ? '1 transaction' : `${unreadable} transactions`} could not be read, so your totals may be off.
          </Text>
        ) : null}
      </View>
      {status.phase === 'syncing' ? <ActivityIndicator size="small" color={theme.accent} />
        : bad ? (
          <Pressable onPress={onRetry} accessibilityRole="button" style={styles.tap}>
            <Text style={[styles.action, { color: theme.accent }]}>Try again</Text>
          </Pressable>
        ) : null}
    </View>
  );
}

function Empty({ loading, searching, complete, query }: {
  loading: boolean; searching: boolean; complete: boolean; query: string;
}) {
  const theme = useTheme();
  const text = searching
    ? `Nothing matches ${query.trim() ? `“${query.trim()}”` : 'this filter'}${complete ? '.' : ' in what has loaded so far.'}`
    : loading ? 'Loading your transactions.' : complete ? 'No transactions yet.' : 'Nothing is saved on this phone yet.';
  return <Text style={[styles.empty, { color: theme.muted }]}>{text}</Text>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, minHeight: 52 },
  title: { fontSize: 26, fontWeight: '700' },
  tap: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  action: { fontSize: 15, fontWeight: '600' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 4, minHeight: 32 },
  statusText: { fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', gap: 12 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  filterText: { flex: 1, minHeight: 48, justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginTop: 4, borderRadius: 10, paddingHorizontal: 12 },
  searchText: { flex: 1, fontSize: 16, minHeight: 48 },
  summary: { fontSize: 13, lineHeight: 18, paddingHorizontal: 16, paddingVertical: 12 },
  months: { flexGrow: 0 },
  monthsRow: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
  chip: { borderWidth: 1, borderRadius: 20, minHeight: 40, paddingHorizontal: 14, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '500' },
  empty: { fontSize: 15, textAlign: 'center', padding: 32 },
});
