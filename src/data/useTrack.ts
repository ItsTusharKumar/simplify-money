import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { Txn } from '../core/normalize';
import type { BudgetChange } from '../core/spending';
import { createApi, HttpError, NetworkError } from './api';
import { openPhoneDb } from './expoDb';
import { databaseNameFor } from './settings';
import { Store, Superseded, type Account } from './store';
import { createSync } from './sync';

export type SyncStatus = {
  phase: 'idle' | 'syncing' | 'failed';
  /** Null until the whole history has been fetched once. */
  lastSyncedAt: number | null;
  problem: 'offline' | 'server' | 'storage' | null;
};

const REDRAW_MS = 400;
const RETRY_MS = [3_000, 6_000, 12_000];

/** Everything on screen is read from the phone's database. The network only ever writes to it. */
export function useTrack(serverUrl: string) {
  const [store, setStore] = useState<Store | null>(null);
  const [transactions, setTransactions] = useState<Txn[] | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [unreadable, setUnreadable] = useState(0);
  const [budgets, setBudgets] = useState<BudgetChange[]>([]);
  const [status, setStatus] = useState<SyncStatus>({ phase: 'syncing', lastSyncedAt: null, problem: null });
  const refreshRef = useRef<(byHand: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    let closed = false;
    let redraw: ReturnType<typeof setTimeout> | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;

    async function start() {
      const opened = await Store.open(await openPhoneDb(databaseNameFor(serverUrl)));
      const sync = createSync(createApi(serverUrl), opened);

      const draw = async () => {
        const [rows, names, bad, state] = await Promise.all([
          opened.transactions(), opened.accounts(), opened.unreadableCount(), opened.syncState()]);
        if (closed) return;
        setTransactions(rows);
        setAccounts(names);
        setUnreadable(bad);
        setStatus((s) => ({ ...s, lastSyncedAt: state.lastSyncedAt }));
      };
      // The first page shows at once; after that, not more often than the eye needs.
      let drawn = 0;
      const drawSoon = () => {
        redraw ??= setTimeout(() => { redraw = null; drawn = Date.now(); void draw(); },
          Math.max(0, drawn + REDRAW_MS - Date.now()));
      };

      const refresh = async (byHand: boolean) => {
        if (closed) return;
        if (retry) { clearTimeout(retry); retry = null; }
        setStatus((s) => ({ ...s, phase: 'syncing' }));
        try {
          await sync({
            verify: byHand,
            onPage: () => {
              // A page arrived, so whatever was wrong is over, even if more is still to come.
              setStatus((s) => (s.problem ? { ...s, problem: null } : s));
              drawSoon();
            },
          });
          failures = 0;
          await draw();
          if (!closed) setStatus((s) => ({ ...s, phase: 'idle', problem: null }));
        } catch (error) {
          await draw().catch(() => {});
          if (closed) return;
          if (error instanceof Superseded) { setStatus((s) => ({ ...s, phase: 'idle' })); return; }
          setStatus((s) => ({
            ...s, phase: 'failed',
            problem: error instanceof HttpError ? 'server'
              : error instanceof NetworkError ? 'offline' : 'storage' }));
          // Keep trying while the app is open, so coming back online needs no tap.
          retry = setTimeout(() => {
            if (AppState.currentState === 'active') void refresh(false);
          }, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]);
        }
      };

      const saved = await opened.budgets();
      await draw();
      if (closed) return;
      setBudgets(saved);
      setStore(opened);
      refreshRef.current = refresh;
      await refresh(false);
    }

    setStore(null);
    setTransactions(null);
    start().catch(() => {
      if (!closed) setStatus((s) => ({ ...s, phase: 'failed', problem: 'storage' }));
    });
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refreshRef.current(false);
    });
    return () => {
      closed = true;
      refreshRef.current = async () => {};
      appState.remove();
      if (redraw) clearTimeout(redraw);
      if (retry) clearTimeout(retry);
    };
  }, [serverUrl]);

  const refresh = useCallback(() => refreshRef.current(true), []);
  const saveBudget = useCallback(async (change: BudgetChange) => {
    if (store) setBudgets(await store.saveBudget(change));
  }, [store]);
  return { store, transactions, accounts, unreadable, budgets, status, refresh, saveBudget };
}
