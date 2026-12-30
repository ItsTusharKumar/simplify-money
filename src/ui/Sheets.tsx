import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { exponentOf, formatMoney } from '../core/money';
import type { Txn } from '../core/normalize';
import { humanize, merchantName } from '../core/text';
import { dateTimeLabel, parseInstant } from '../core/time';
import { cleanServerUrl } from '../data/settings';
import type { Account, Store } from '../data/store';
import { amountText, countingNote, findAccount, originalAmount } from './describe';
import { useTheme } from './theme';

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const theme = useTheme();
  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.fill, { backgroundColor: theme.background }]}>
        <KeyboardAvoidingView behavior="padding" style={styles.fill}>
          <View style={styles.bar}>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]}>{title}</Text>
            <Pressable onPress={onClose} accessibilityRole="button" hitSlop={8} style={styles.close}>
              <Text style={[styles.action, { color: theme.accent }]}>Close</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  const theme = useTheme();
  if (!value) return null;
  return (
    <View accessible style={[styles.field, { borderColor: theme.line }]}>
      <Text style={[styles.label, { color: theme.muted }]}>{label}</Text>
      <Text selectable style={[styles.value, { color: theme.ink }]}>{value}</Text>
    </View>
  );
}

// Fields shown in their own words above. Anything else the server sends is listed as it came.
const SHOWN = new Set(['id', 'account_id', 'account', 'occurred_at', 'txn_time', 'direction', 'type',
  'amount_minor', 'amount', 'currency', 'merchant', 'merchant_name', 'category', 'status', 'updated_at',
  'fx', 'counterparty', 'linked_account']);

export function DetailSheet({ txn, accounts, store, onClose }: {
  txn: Txn; accounts: Account[]; store: Store; onClose: () => void;
}) {
  const theme = useTheme();
  const [raw, setRaw] = useState<Record<string, any> | null>(null);
  useEffect(() => {
    let closed = false;
    store.rawRecord(txn.id).then((r) => { if (!closed) setRaw(r); }).catch(() => {});
    return () => { closed = true; };
  }, [store, txn]);

  const describe = (ref: string) => {
    const a = findAccount(accounts, ref);
    return a ? `${a.nickname}\n${a.bank} ${humanize(a.type).toLowerCase()} ending ${a.last4}` : ref;
  };
  const updated = parseInstant(raw?.updated_at);
  const otherSide = raw?.counterparty?.account_id ?? raw?.linked_account;
  const rate = txn.currency !== 'INR' && txn.inrMinor !== null && txn.amountMinor > 0
    ? formatMoney(Math.round(txn.inrMinor / (txn.amountMinor / 10 ** exponentOf(txn.currency)))) : null;
  const note = countingNote(txn);

  return (
    <Sheet title={txn.direction === 'debit' ? 'Money out' : 'Money in'} onClose={onClose}>
      <Text style={[styles.big, { color: theme.ink }]}>{amountText(txn)}</Text>
      <Text style={[styles.merchant, { color: theme.ink }]}>{merchantName(txn.merchant)}</Text>
      {txn.status === 'PENDING' ? (
        <Text style={[styles.note, { color: theme.warning, backgroundColor: theme.warningFill }]}>
          Pending. The amount may change, or the payment may disappear, once the bank settles it.
        </Text>
      ) : null}
      {note ? <Text style={[styles.note, { color: theme.ink, backgroundColor: theme.raised }]}>{note}</Text> : null}
      <Field label="When (India time)" value={dateTimeLabel(txn.occurredAt)} />
      <Field label="Account" value={describe(txn.accountRef)} />
      <Field label={txn.direction === 'debit' ? 'Sent to' : 'Received from'}
        value={otherSide ? describe(String(otherSide)) : null} />
      <Field label="Category" value={humanize(txn.category)} />
      <Field label="Status" value={humanize(txn.status)} />
      <Field label={`Charged in ${txn.currency}`} value={originalAmount(txn)} />
      <Field label="Exchange rate" value={rate ? `About ${rate} for 1 ${txn.currency}` : null} />
      <Field label="As written by the bank" value={txn.merchant} />
      {Object.entries(raw ?? {}).filter(([k, v]) => !SHOWN.has(k) && v != null).map(([k, v]) => (
        <Field key={k} label={humanize(k)} value={typeof v === 'object' ? JSON.stringify(v) : String(v)} />
      ))}
      <Field label="Last updated by the bank" value={updated === null ? null : dateTimeLabel(updated)} />
      <Field label="Reference" value={txn.id} />
    </Sheet>
  );
}

export function ServerSheet({ url, onSave, onClose }: {
  url: string; onSave: (url: string) => void; onClose: () => void;
}) {
  const theme = useTheme();
  const [text, setText] = useState(url);
  const cleaned = cleanServerUrl(text);
  return (
    <Sheet title="Server" onClose={onClose}>
      <Text style={[styles.value, { color: theme.ink }]}>
        On an Android emulator use http://10.0.2.2:4010. On a real phone, use the computer’s Wi-Fi address,
        like 192.168.1.20:4010. Each server’s history is kept separately on this phone.
      </Text>
      <TextInput
        value={text} onChangeText={setText} accessibilityLabel="Server address"
        autoCapitalize="none" autoCorrect={false} keyboardType="url"
        style={[styles.input, { color: theme.ink, borderColor: theme.muted }]}
      />
      {cleaned ? null : <Text style={{ color: theme.warning }}>That does not look like a server address.</Text>}
      <Pressable
        disabled={!cleaned} onPress={() => cleaned && onSave(cleaned)} accessibilityRole="button"
        style={[styles.button, { backgroundColor: theme.accent, opacity: cleaned ? 1 : 0.4 }]}
      >
        <Text style={[styles.action, { color: theme.onAccent }]}>Use this server</Text>
      </Pressable>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, minHeight: 56 },
  title: { fontSize: 18, fontWeight: '700' },
  close: { minHeight: 48, justifyContent: 'center' },
  action: { fontSize: 16, fontWeight: '600' },
  body: { padding: 16, gap: 12 },
  big: { fontSize: 34, fontWeight: '700', fontVariant: ['tabular-nums'] },
  merchant: { fontSize: 18, lineHeight: 25 },
  note: { fontSize: 15, lineHeight: 21, padding: 12, borderRadius: 8 },
  field: { paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, gap: 2 },
  label: { fontSize: 13 },
  value: { fontSize: 16, lineHeight: 23 },
  input: { borderWidth: 1, borderRadius: 8, padding: 12, fontSize: 16 },
  button: { borderRadius: 8, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
